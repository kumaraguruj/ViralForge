import { createHash } from "node:crypto";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { interrupt } from "@langchain/langgraph";
import { channels, drafts as draftsTable, draftVersions, renderJobs, runs, trendCandidates, type ChannelRow, type Db } from "@viralforge/db";
import { and, eq, max } from "drizzle-orm";
import { generateDrafts, type CreatorEvent } from "../agents/creator";
import { synthesize, VoiceoverTooLongError, type BlobStore } from "../agents/producer";
import { publish } from "../agents/publisher";
import { runScout } from "../agents/scout";
import type { ComposioPort, RunToolDeps } from "../composio";
import type { LlmPort } from "../llm";
import { ContentDraft, GateADecision, GateBDecision, PickDecision, type Beat, type RewriteEntry, type RunStatus } from "../schemas";
import type { WordTiming } from "../text";
import { meteredLlm } from "./agents";
import type { Emit } from "./events";
import type { PipelineUpdate, PipelineValues } from "./state";

/** Video props the producer hands to the renderer (structurally equal to @viralforge/video's ShortProps). */
export type RenderProps = {
  audioSrc: string;
  words: WordTiming[];
  beats: Beat[];
  durationSec: number;
  captionStyle: "bold-pop" | "clean";
  punchlineTimesSec: number[];
};

export type GraphDeps = {
  db: Db;
  composio: ComposioPort;
  llm: LlmPort;
  blob: BlobStore;
  render: {
    hash: (props: RenderProps) => Promise<string>;
    short: (props: RenderProps, outPath: string, onProgress?: (p: number) => void) => Promise<{ path: string; renderHash: string }>;
    thumbnail: (text: string, outPath: string) => Promise<string>;
  };
  emit: Emit;
  now: () => Date;
  userId: string;
  dataDir: string;
  elevenLabsAccountId: string;
  defaultVoiceId: string;
  /** Read-only YouTube calls before a channel has its own connected account. */
  youtubeReadAccountId?: string;
  toolDeps?: RunToolDeps;
};

export const TRIM_TARGET_SEC = 55;
const TAIL_SEC = 0.6;

async function setStatus(deps: GraphDeps, runId: string, status: RunStatus, extra: Partial<typeof runs.$inferInsert> = {}): Promise<void> {
  await deps.db.update(runs).set({ status, ...extra }).where(eq(runs.id, runId));
}

/**
 * The step before a gate opens it (status + one activity event). Gate nodes never touch status themselves:
 * LangGraph re-runs a gate node on resume, and by then the web app has already claimed the gate.
 */
async function openGate(deps: GraphDeps, runId: string, status: "awaiting_pick" | "awaiting_gate_a" | "awaiting_gate_b", node: string, message: string): Promise<void> {
  await setStatus(deps, runId, status);
  const gate = status === "awaiting_pick" ? "pick" : status === "awaiting_gate_a" ? "A" : "B";
  await deps.emit({ runId, node, agent: "you", kind: "gate", message, detail: { gate } });
}

/** A decision that can't be applied re-opens its gate (one error event) instead of failing the run. */
class StaleDecision extends Error {}

async function reopenGate(
  deps: GraphDeps,
  runId: string,
  status: "awaiting_pick" | "awaiting_gate_a" | "awaiting_gate_b",
  node: string,
  reason: string,
): Promise<void> {
  await setStatus(deps, runId, status);
  await deps.emit({ runId, node, agent: "you", kind: "error", message: `${reason} Choose again.` });
}

async function loadChannel(db: Db, id: string): Promise<ChannelRow> {
  const [row] = await db.select().from(channels).where(eq(channels.id, id));
  if (!row) throw new Error(`channel ${id} not found`);
  return row;
}

const exists = (p: string) => access(p).then(() => true, () => false);
const runDir = (deps: GraphDeps, runId: string) => join(deps.dataDir, "runs", runId);

function entry(draftId: string | null, feedback: string, source: RewriteEntry["source"], now: Date): RewriteEntry {
  return { draftId, feedback, source, at: now.toISOString() };
}

async function nextVersion(db: Db, draftId: string): Promise<number> {
  const [row] = await db.select({ v: max(draftVersions.version) }).from(draftVersions).where(eq(draftVersions.draftId, draftId));
  return (row?.v ?? 0) + 1;
}

async function saveDraftVersion(db: Db, runId: string, draft: ContentDraft, reason: "generated" | "edit" | "rewrite" | "regenerate", feedback: string | null) {
  const version = await nextVersion(db, draft.id);
  await db
    .insert(draftsTable)
    .values({ id: draft.id, runId, angle: draft.angle, currentVersion: version, content: draft })
    .onConflictDoUpdate({ target: draftsTable.id, set: { angle: draft.angle, currentVersion: version, content: draft } });
  await db.insert(draftVersions).values({ draftId: draft.id, version, reason, feedback, content: draft });
}

export function makeNodes(deps: GraphDeps) {
  /** The LLM, reporting every call (tokens, cost, latency) into the run's thought stream. */
  const llmFor = (runId: string, node: string) =>
    meteredLlm(deps.llm, (c) =>
      deps.emit({
        runId,
        node,
        agent: c.agent,
        kind: "tool",
        message: `Claude · ${c.toolName}`,
        latencyMs: c.latencyMs,
        costUsd: c.costUsd,
        detail: { tool: c.toolName, inputTokens: c.inputTokens, outputTokens: c.outputTokens, costUsd: c.costUsd },
      }),
    );

  return {
    async scout(s: PipelineValues): Promise<PipelineUpdate> {
      if (s.candidates.length > 0) return {};
      await setStatus(deps, s.runId, "scouting");
      const channel = await loadChannel(deps.db, s.channelId);
      const connectedAccountId = channel.composioConnectedAccountId ?? deps.youtubeReadAccountId;
      if (!connectedAccountId) throw new Error("No YouTube account for trending reads: set the channel's account or YOUTUBE_READ_CONNECTED_ACCOUNT_ID");
      await deps.emit({ runId: s.runId, node: "scout", agent: "scout", kind: "start", message: `Scanning YouTube trending for ${channel.regionCode}` });
      const candidates = await runScout(
        {
          composio: deps.composio,
          llm: llmFor(s.runId, "scout"),
          now: deps.now,
          ...(deps.toolDeps ? { toolDeps: deps.toolDeps } : {}),
          onProgress: (p) =>
            p.kind === "fetched"
              ? deps.emit({ runId: s.runId, node: "scout", agent: "scout", kind: "progress", message: `Fetched ${p.total} trending videos`, detail: { done: 0, total: p.total } })
              : deps.emit({
                  runId: s.runId,
                  node: "scout",
                  agent: "scout",
                  kind: "progress",
                  message: `${p.verdict === "safe" ? "Kept" : "Dropped"} “${p.title}”`,
                  detail: { done: p.done, total: p.total, safe: p.safe, verdict: p.verdict },
                }),
        },
        { channel, ctx: { userId: deps.userId, connectedAccountId, runId: s.runId } },
      );
      if (candidates.length > 0) {
        await deps.db
          .insert(trendCandidates)
          .values(candidates.map((c) => ({ ...c, runId: s.runId, publishedAt: new Date(c.publishedAt) })))
          .onConflictDoNothing();
      }
      await deps.emit({ runId: s.runId, node: "scout", agent: "scout", kind: "end", message: `${candidates.length} safe topics ranked by viral score`, detail: { safe: candidates.length } });
      if (!s.selectedCandidateId) await openGate(deps, s.runId, "awaiting_pick", "pick", "Waiting for a topic pick");
      return { candidates, status: "awaiting_pick" };
    },

    async pick(s: PipelineValues): Promise<PipelineUpdate> {
      if (s.selectedCandidateId) return {};
      const parsed = PickDecision.safeParse(interrupt({ gate: "pick" }));
      if (!parsed.success || !s.candidates.some((c) => c.id === parsed.data.candidateId)) {
        await reopenGate(deps, s.runId, "awaiting_pick", "pick", "That topic isn't part of this run.");
        return { route: "pick" };
      }
      await setStatus(deps, s.runId, "drafting", { selectedCandidateId: parsed.data.candidateId });
      return { selectedCandidateId: parsed.data.candidateId, route: "creator" };
    },

    async creator(s: PipelineValues): Promise<PipelineUpdate> {
      await setStatus(deps, s.runId, "drafting");
      const candidate = s.candidates.find((c) => c.id === s.selectedCandidateId);
      if (!candidate) throw new Error("no selected candidate");
      const channel = await loadChannel(deps.db, s.channelId);
      const feedback = s.pendingFeedback ?? undefined;
      await deps.emit({
        runId: s.runId,
        node: "creator",
        agent: "writer",
        kind: "start",
        message: s.rewriteTarget ? `Rewriting one draft${feedback ? `: “${feedback}”` : ""}` : `Writing three comedic angles on “${candidate.title}”`,
      });
      const creatorDeps = {
        llm: llmFor(s.runId, "creator"),
        onEvent: (e: CreatorEvent) =>
          e.type === "critique"
            ? deps.emit({
                runId: s.runId,
                node: "creator",
                agent: "critic",
                kind: "end",
                message: `Draft ${e.index + 1}: hook ${e.scores.hook} · jokes ${e.scores.jokeDensity} · clarity ${e.scores.clarity} · originality ${e.scores.originality} · risk ${e.scores.policyRisk}`,
                detail: { index: e.index, scores: e.scores },
              })
            : deps.emit({
                runId: s.runId,
                node: "creator",
                agent: "critic",
                kind: "progress",
                message: `Draft ${e.index + 1} is below the bar (${e.reasons.join(", ")}); sending it back to the writer`,
                detail: { index: e.index, reasons: e.reasons },
              }),
      };

      let drafts: ContentDraft[];
      if (s.rewriteTarget) {
        const previous = s.drafts.find((d) => d.id === s.rewriteTarget);
        if (!previous) throw new Error(`draft ${s.rewriteTarget} not found`);
        const [next] = await generateDrafts(creatorDeps, { candidate, channel, ...(feedback ? { feedback } : {}), only: { draftId: previous.id, previous } });
        drafts = s.drafts.map((d) => (d.id === previous.id ? next! : d));
        await saveDraftVersion(deps.db, s.runId, next!, "rewrite", feedback ?? null);
      } else {
        drafts = await generateDrafts(creatorDeps, { candidate, channel, ...(feedback ? { feedback } : {}) });
        if (s.drafts.length > 0) await deps.db.delete(draftsTable).where(eq(draftsTable.runId, s.runId));
        for (const d of drafts) await saveDraftVersion(deps.db, s.runId, d, s.drafts.length > 0 ? "regenerate" : "generated", feedback ?? null);
      }
      await deps.emit({ runId: s.runId, node: "creator", agent: "writer", kind: "end", message: s.rewriteTarget ? "Rewrite ready" : `${drafts.length} drafts ready`, detail: { drafts: drafts.length } });
      await openGate(deps, s.runId, "awaiting_gate_a", "gateA", "Scripts waiting for approval");
      return { drafts, rewriteTarget: null, pendingFeedback: null, approvedDraftId: null };
    },

    async gateA(s: PipelineValues): Promise<PipelineUpdate> {
      const now = deps.now();
      let decision: GateADecision;
      let edited: ContentDraft | null = null;
      try {
        const parsed = GateADecision.safeParse(interrupt({ gate: "A" }));
        if (!parsed.success) throw new StaleDecision("That decision was malformed.");
        decision = parsed.data;
        if (decision.type === "approve" || decision.type === "rewrite") {
          const draftId = decision.draftId;
          const target = s.drafts.find((d) => d.id === draftId);
          if (!target) throw new StaleDecision("That draft was replaced (the page was out of date).");
          if (decision.type === "approve") {
            const merged = ContentDraft.safeParse({ ...target, ...decision.edits });
            if (!merged.success) throw new StaleDecision(`Those edits aren't valid: ${merged.error.issues[0]?.message ?? "invalid"}.`);
            edited = decision.edits && Object.keys(decision.edits).length > 0 ? merged.data : target;
          }
        }
      } catch (err) {
        if (!(err instanceof StaleDecision)) throw err;
        await reopenGate(deps, s.runId, "awaiting_gate_a", "gateA", err.message);
        return { route: "gateA" };
      }
      switch (decision.type) {
        case "approve": {
          const draftId = decision.draftId;
          const target = s.drafts.find((d) => d.id === draftId)!;
          const final = edited ?? target;
          if (final !== target) await saveDraftVersion(deps.db, s.runId, final, "edit", null);
          await setStatus(deps, s.runId, "producing", { approvedDraftId: final.id });
          return { approvedDraftId: final.id, drafts: s.drafts.map((d) => (d.id === final.id ? final : d)), route: "producer" };
        }
        case "rewrite":
          return {
            rewriteTarget: decision.draftId,
            pendingFeedback: decision.feedback,
            rewriteHistory: [...s.rewriteHistory, entry(decision.draftId, decision.feedback, "gateA", now)],
            route: "creator",
          };
        case "regenerateAll":
          return {
            rewriteTarget: null,
            pendingFeedback: decision.feedback ?? null,
            rewriteHistory: [...s.rewriteHistory, entry(null, decision.feedback ?? "regenerate all", "gateA", now)],
            route: "creator",
          };
        case "reject":
          await setStatus(deps, s.runId, "rejected", { error: decision.reason ?? null });
          return { status: "rejected", route: "end" };
      }
    },

    async producer(s: PipelineValues): Promise<PipelineUpdate> {
      await setStatus(deps, s.runId, "producing");
      const draft = s.drafts.find((d) => d.id === s.approvedDraftId);
      if (!draft) throw new Error("no approved draft");
      const channel = await loadChannel(deps.db, s.channelId);
      const voiceId = channel.voiceId || deps.defaultVoiceId;
      if (!voiceId) throw new Error(`No ElevenLabs voice id: set one for ${channel.handle} on the Channels page or ELEVENLABS_DEFAULT_VOICE_ID`);
      const dir = runDir(deps, s.runId);
      await mkdir(dir, { recursive: true });

      // Voiceover is cached by content + voice so a retried run reproduces the same audio and renderHash.
      const text = [draft.hook, ...draft.script.map((b) => b.voiceLine)].join("\n");
      const voKey = createHash("sha256").update(`${voiceId}\n${text}`).digest("hex").slice(0, 16);
      const audioPath = join(dir, `vo-${voKey}.mp3`);
      const wordsPath = join(dir, `vo-${voKey}.json`);
      let words: WordTiming[];
      let durationSec: number;
      await deps.emit({ runId: s.runId, node: "producer", agent: "voice", kind: "start", message: `Recording the ${draft.language === "ta" ? "Tamil" : "English"} voiceover (${text.split(/\s+/u).length} words)` });
      if ((await exists(audioPath)) && (await exists(wordsPath))) {
        ({ words, durationSec } = JSON.parse(await readFile(wordsPath, "utf8")) as { words: WordTiming[]; durationSec: number });
        await deps.emit({ runId: s.runId, node: "producer", agent: "voice", kind: "end", message: `Reused the recorded voiceover (${durationSec.toFixed(1)} s)`, detail: { durationSec, words: words.length, cached: true } });
      } else {
        try {
          const vo = await synthesize(
            { composio: deps.composio, ...(deps.toolDeps ? { toolDeps: deps.toolDeps } : {}) },
            { text, voiceId, ctx: { userId: deps.userId, connectedAccountId: deps.elevenLabsAccountId, runId: s.runId }, outPath: audioPath },
          );
          words = vo.words;
          durationSec = vo.durationSec;
          await writeFile(wordsPath, JSON.stringify({ words, durationSec }));
          await deps.emit({ runId: s.runId, node: "producer", agent: "voice", kind: "end", message: `Voiceover recorded: ${durationSec.toFixed(1)} s, ${words.length} timed words`, detail: { durationSec, words: words.length } });
        } catch (err) {
          if (!(err instanceof VoiceoverTooLongError)) throw err;
          const feedback = `Voiceover was ${err.durationSec.toFixed(1)}s; trim to ≤ ${TRIM_TARGET_SEC} s.`;
          await deps.emit({ runId: s.runId, node: "producer", agent: "voice", kind: "error", message: feedback, detail: { durationSec: err.durationSec } });
          return {
            rewriteTarget: draft.id,
            pendingFeedback: feedback,
            approvedDraftId: null,
            rewriteHistory: [...s.rewriteHistory, entry(draft.id, feedback, "producer", deps.now())],
            route: "creator",
          };
        }
      }

      const props: RenderProps = {
        audioSrc: audioPath,
        words,
        beats: draft.script,
        durationSec: Math.min(60, durationSec + TAIL_SEC),
        captionStyle: "bold-pop",
        punchlineTimesSec: punchlineTimes(draft, words),
      };
      const renderHash = await deps.render.hash(props);
      await deps.emit({ runId: s.runId, node: "producer", agent: "render", kind: "start", message: `Rendering 1080×1920 with ${props.punchlineTimesSec.length} punchline pops`, detail: { progress: 0 } });
      const videoPath = join(dir, `short-${renderHash.slice(0, 12)}.mp4`);
      const thumbnailPath = join(dir, `thumb-${renderHash.slice(0, 12)}.png`);

      const [job] = await deps.db
        .insert(renderJobs)
        .values({ runId: s.runId, renderHash, status: "rendering" })
        .onConflictDoUpdate({ target: renderJobs.renderHash, set: { runId: s.runId } })
        .returning();
      if (!(job?.videoPath && (await exists(job.videoPath)))) {
        let lastStep = -1;
        await deps.render.short(props, videoPath, (p) => {
          // Report in 25 % steps so the activity feed stays readable.
          const step = Math.floor(p * 4);
          if (step === lastStep || step >= 4) return;
          lastStep = step;
          void deps.db.update(renderJobs).set({ progress: p }).where(eq(renderJobs.renderHash, renderHash));
          void deps.emit({ runId: s.runId, node: "producer", agent: "render", kind: "progress", message: `Rendering frames ${Math.round(p * 100)}%`, detail: { progress: p } });
        });
        await deps.db.update(renderJobs).set({ videoPath, progress: 1 }).where(eq(renderJobs.renderHash, renderHash));
      }
      if (!(job?.thumbnailPath && (await exists(job.thumbnailPath)))) {
        await deps.render.thumbnail(draft.thumbnailText, thumbnailPath);
      }
      const finalVideo = job?.videoPath && (await exists(job.videoPath)) ? job.videoPath : videoPath;
      await deps.db
        .update(renderJobs)
        .set({ status: "done", thumbnailPath, videoPath: finalVideo })
        .where(and(eq(renderJobs.renderHash, renderHash)));
      await deps.emit({ runId: s.runId, node: "producer", agent: "render", kind: "end", message: `Rendered a ${props.durationSec.toFixed(1)} s Short and its thumbnail`, detail: { durationSec: props.durationSec, progress: 1 } });
      await openGate(deps, s.runId, "awaiting_gate_b", "gateB", "Video waiting for final approval");
      return {
        renderHash,
        renderJob: { renderHash, status: "done", progress: 1 },
        videoAsset: { videoPath: finalVideo, thumbnailPath, audioPath, durationSec },
        route: "gateB",
      };
    },

    async gateB(s: PipelineValues): Promise<PipelineUpdate> {
      // The web enforced the 15-minute lead when the user clicked; here only "not already past" is re-checked,
      // so time spent waiting in the queue can't strand a valid decision.
      const parsed = GateBDecision.safeParse(interrupt({ gate: "B" }));
      const past = parsed.success && parsed.data.type === "schedule" && Date.parse(parsed.data.publishAtUtc) <= deps.now().getTime();
      if (!parsed.success || past) {
        await reopenGate(deps, s.runId, "awaiting_gate_b", "gateB", past ? "That schedule time has already passed." : "That decision was malformed.");
        return { route: "gateB" };
      }
      const decision = parsed.data;
      if (decision.type === "sendBack") {
        return {
          rewriteTarget: s.approvedDraftId,
          pendingFeedback: decision.feedback,
          approvedDraftId: null,
          rewriteHistory: [...s.rewriteHistory, entry(s.approvedDraftId, decision.feedback, "gateB", deps.now())],
          route: "creator",
        };
      }
      return { publishDecision: decision, route: "publisher" };
    },

    async publisher(s: PipelineValues): Promise<PipelineUpdate> {
      await setStatus(deps, s.runId, "publishing");
      const draft = s.drafts.find((d) => d.id === s.approvedDraftId);
      if (!draft || !s.videoAsset || !s.renderHash || !s.publishDecision) throw new Error("publisher is missing its inputs");
      const channel = await loadChannel(deps.db, s.channelId);
      const uploadResult = await publish(
        {
          composio: deps.composio,
          db: deps.db,
          blob: deps.blob,
          userId: deps.userId,
          now: deps.now,
          ...(deps.toolDeps ? { toolDeps: deps.toolDeps } : {}),
          onStep: (step, message, ok) =>
            deps.emit({ runId: s.runId, node: "publisher", agent: "publisher", kind: ok ? "progress" : "error", message, detail: { step } }),
        },
        {
          runId: s.runId,
          channel,
          draft,
          videoPath: s.videoAsset.videoPath,
          thumbnailPath: s.videoAsset.thumbnailPath,
          renderHash: s.renderHash,
          decision: s.publishDecision,
        },
      );
      if (uploadResult.pendingPublic) {
        const message = `Uploaded as private. YouTube didn't accept the AI-content label through the API: tick "Altered or synthetic content" in YouTube Studio, then confirm here to finish.`;
        await setStatus(deps, s.runId, "blocked", { error: message });
        await deps.emit({ runId: s.runId, node: "publisher", agent: "you", kind: "gate", message, detail: { gate: "disclosure" } });
        return { uploadResult, status: "blocked" };
      }
      await setStatus(deps, s.runId, "done");
      await deps.emit({ runId: s.runId, node: "publisher", agent: "publisher", kind: "end", message: `Done: ${uploadResult.privacyStatus} on YouTube`, detail: { url: uploadResult.url, privacyStatus: uploadResult.privacyStatus } });
      return { uploadResult, status: "done" };
    },
  };
}

/** Punchlines land at the end of their beat: the end time of that beat's last spoken word (after the hook). */
export function punchlineTimes(draft: Pick<ContentDraft, "hook" | "script">, words: WordTiming[]): number[] {
  const count = (s: string) => s.trim().split(/\s+/u).filter(Boolean).length;
  let index = count(draft.hook);
  const times: number[] = [];
  for (const beat of draft.script) {
    index += count(beat.voiceLine);
    const w = words[Math.min(index, words.length) - 1];
    if (beat.punchline && w) times.push(w.endSec);
  }
  return times;
}
