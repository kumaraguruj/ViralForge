import { createHash } from "node:crypto";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { interrupt } from "@langchain/langgraph";
import { channels, drafts as draftsTable, draftVersions, renderJobs, runs, trendCandidates, type ChannelRow, type Db } from "@viralforge/db";
import { and, eq, max } from "drizzle-orm";
import { rewriteDraft, scoreDraft, writeDrafts } from "../agents/creator";
import { synthesize, VoiceoverTooLongError, type BlobStore } from "../agents/producer";
import { publish } from "../agents/publisher";
import { runScout } from "../agents/scout";
import type { ComposioPort, RunToolDeps } from "../composio";
import type { LlmPort } from "../llm";
import { ContentDraft, GateADecision, GateBDecision, PickDecision, type Beat, type RewriteEntry, type RunStatus } from "../schemas";
import type { WordTiming } from "../text";
import { meteredLlm } from "./agents";
import { assertBrief, TRIM_TARGET_SEC } from "./director";
import type { Emit } from "./events";
import type { PipelineUpdate, PipelineValues } from "./state";

/** Video props Render hands to the renderer (structurally equal to @viralforge/video's ShortProps). */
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

export { TRIM_TARGET_SEC };
const TAIL_SEC = 0.6;

export async function setStatus(deps: GraphDeps, runId: string, status: RunStatus, extra: Partial<typeof runs.$inferInsert> = {}): Promise<void> {
  await deps.db.update(runs).set({ status, ...extra }).where(eq(runs.id, runId));
}

/**
 * The Director opens a gate (status + one activity event) before routing into it. Gate nodes never touch
 * status themselves: LangGraph re-runs a gate node on resume, and by then the web app has already claimed it.
 */
export async function openGate(deps: GraphDeps, runId: string, status: "awaiting_pick" | "awaiting_gate_a" | "awaiting_gate_b", node: string, message: string): Promise<void> {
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

export function entry(draftId: string | null, feedback: string, source: RewriteEntry["source"], now: Date): RewriteEntry {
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
      assertBrief("scout", s.brief);
      if (s.candidates.length > 0) return {};
      const channel = await loadChannel(deps.db, s.channelId);
      const connectedAccountId = channel.composioConnectedAccountId ?? deps.youtubeReadAccountId;
      if (!connectedAccountId) throw new Error("No YouTube account for trending reads: set the channel's account or YOUTUBE_READ_CONNECTED_ACCOUNT_ID");
      await deps.emit({ runId: s.runId, node: "scout", agent: "scout", kind: "start", message: `Scanning YouTube trending for ${channel.regionCode}${channel.nicheKeywords.length ? `, ${channel.topicsOnly ? "only" : "preferring"} ${channel.nicheKeywords.join(", ")}` : ""}` });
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
      return { candidates };
    },

    async pick(s: PipelineValues): Promise<PipelineUpdate> {
      if (s.selectedCandidateId) return {};
      const parsed = PickDecision.safeParse(interrupt({ gate: "pick" }));
      if (!parsed.success || !s.candidates.some((c) => c.id === parsed.data.candidateId)) {
        await reopenGate(deps, s.runId, "awaiting_pick", "pick", "That topic isn't part of this run.");
        return { route: "pick" };
      }
      await deps.db.update(runs).set({ selectedCandidateId: parsed.data.candidateId }).where(eq(runs.id, s.runId));
      return { selectedCandidateId: parsed.data.candidateId, route: "writer" };
    },

    /** The Writer: writes what the Director's brief asks for and hands it back unscored. */
    async writer(s: PipelineValues): Promise<PipelineUpdate> {
      const { writer: task } = assertBrief("writer", s.brief);
      if (!task) throw new Error("the Writer's brief has no task");
      const candidate = s.candidates.find((c) => c.id === s.selectedCandidateId);
      if (!candidate) throw new Error("no selected candidate");
      const channel = await loadChannel(deps.db, s.channelId);
      const llm = llmFor(s.runId, "writer");
      if (task.mode === "fresh") {
        await deps.emit({ runId: s.runId, node: "writer", agent: "writer", kind: "start", message: `Writing three comedic angles on “${candidate.title}”${task.feedback ? ` with feedback: “${task.feedback}”` : ""}` });
        const drafts = await writeDrafts({ llm }, { candidate, channel, feedback: task.feedback });
        const reason = s.drafts.length > 0 ? "regenerate" : "generated";
        await deps.emit({ runId: s.runId, node: "writer", agent: "writer", kind: "end", message: `${drafts.length} drafts written`, detail: { drafts: drafts.length } });
        return { written: drafts.map((draft) => ({ draft, reason, feedback: task.feedback })) };
      }
      const label = (id: string) => `draft ${s.drafts.findIndex((d) => d.id === id) + 1}`;
      await deps.emit({ runId: s.runId, node: "writer", agent: "writer", kind: "start", message: `Rewriting ${task.items.map((i) => label(i.draftId)).join(", ")}${task.items.length === 1 && task.items[0]!.feedback ? `: “${task.items[0]!.feedback}”` : ""}` });
      const written: PipelineValues["written"] = [];
      for (const item of task.items) {
        const previous = s.drafts.find((d) => d.id === item.draftId);
        if (!previous) throw new Error(`draft ${item.draftId} not found`);
        written.push({ draft: await rewriteDraft({ llm }, { candidate, channel, previous, instruction: item.instruction }), reason: item.reason, feedback: item.feedback });
      }
      await deps.emit({ runId: s.runId, node: "writer", agent: "writer", kind: "end", message: written.length === 1 ? "Rewrite ready" : `${written.length} rewrites ready`, detail: { drafts: written.length } });
      return { written };
    },

    /** The Critic: scores what the Writer handed in and reports what missed the bar. It never sends work back itself. */
    async critic(s: PipelineValues): Promise<PipelineUpdate> {
      assertBrief("critic", s.brief);
      if (s.written.length === 0) throw new Error("the Critic has no drafts to score");
      const candidate = s.candidates.find((c) => c.id === s.selectedCandidateId);
      if (!candidate) throw new Error("no selected candidate");
      const llm = llmFor(s.runId, "critic");
      // A fresh set replaces the drafts; rewrites replace their own draft in place.
      const freshSet = !s.written.some((w) => s.drafts.some((d) => d.id === w.draft.id));
      let drafts = freshSet ? s.written.map(() => null as ContentDraft | null) : [...s.drafts];
      await deps.emit({ runId: s.runId, node: "critic", agent: "critic", kind: "start", message: `Scoring ${s.written.length} ${s.written.length === 1 ? "draft" : "drafts"}` });
      if (freshSet && s.drafts.length > 0) await deps.db.delete(draftsTable).where(eq(draftsTable.runId, s.runId));
      const critique: PipelineValues["critique"] = [];
      for (const [i, w] of s.written.entries()) {
        const { draft, fails } = await scoreDraft(llm, w.draft, candidate);
        const index = freshSet ? i : drafts.findIndex((d) => d?.id === draft.id);
        drafts[index] = draft;
        const sc = draft.scores;
        await deps.emit({
          runId: s.runId,
          node: "critic",
          agent: "critic",
          kind: "end",
          message: `Draft ${index + 1}: hook ${sc.hook} · jokes ${sc.jokeDensity} · clarity ${sc.clarity} · originality ${sc.originality} · risk ${sc.policyRisk}`,
          detail: { index, scores: sc },
        });
        if (fails.length > 0) {
          await deps.emit({ runId: s.runId, node: "critic", agent: "critic", kind: "progress", message: `Draft ${index + 1} is below the bar (${fails.join(", ")})`, detail: { index, reasons: fails } });
        }
        critique.push({ draftId: draft.id, fails });
        await saveDraftVersion(deps.db, s.runId, draft, w.reason, w.feedback);
      }
      drafts = drafts.filter(Boolean);
      return { drafts: drafts as ContentDraft[], written: [], critique };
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
          await deps.db.update(runs).set({ approvedDraftId: final.id }).where(eq(runs.id, s.runId));
          return { approvedDraftId: final.id, drafts: s.drafts.map((d) => (d.id === final.id ? final : d)), route: "voice" };
        }
        case "rewrite":
          return {
            rewriteTarget: decision.draftId,
            pendingFeedback: decision.feedback,
            rewriteHistory: [...s.rewriteHistory, entry(decision.draftId, decision.feedback, "gateA", now)],
            route: "writer",
          };
        case "regenerateAll":
          return {
            rewriteTarget: null,
            pendingFeedback: decision.feedback ?? null,
            rewriteHistory: [...s.rewriteHistory, entry(null, decision.feedback ?? "regenerate all", "gateA", now)],
            route: "writer",
          };
        case "reject":
          await setStatus(deps, s.runId, "rejected", { error: decision.reason ?? null });
          return { status: "rejected", route: "end" };
      }
    },

    /** Voice: records the approved script. A take that runs long is reported, not sent anywhere. */
    async voice(s: PipelineValues): Promise<PipelineUpdate> {
      const b = assertBrief("voice", s.brief);
      const draft = s.drafts.find((d) => d.id === (b.draftId ?? s.approvedDraftId));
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
      await deps.emit({ runId: s.runId, node: "voice", agent: "voice", kind: "start", message: `Recording the ${draft.language === "ta" ? "Tamil" : "English"} voiceover (${text.split(/\s+/u).length} words)` });
      if ((await exists(audioPath)) && (await exists(wordsPath))) {
        ({ words, durationSec } = JSON.parse(await readFile(wordsPath, "utf8")) as { words: WordTiming[]; durationSec: number });
        await deps.emit({ runId: s.runId, node: "voice", agent: "voice", kind: "end", message: `Reused the recorded voiceover (${durationSec.toFixed(1)} s)`, detail: { durationSec, words: words.length, cached: true } });
      } else {
        try {
          const vo = await synthesize(
            { composio: deps.composio, ...(deps.toolDeps ? { toolDeps: deps.toolDeps } : {}) },
            { text, voiceId, ctx: { userId: deps.userId, connectedAccountId: deps.elevenLabsAccountId, runId: s.runId }, outPath: audioPath },
          );
          words = vo.words;
          durationSec = vo.durationSec;
          await writeFile(wordsPath, JSON.stringify({ words, durationSec }));
          await deps.emit({ runId: s.runId, node: "voice", agent: "voice", kind: "end", message: `Voiceover recorded: ${durationSec.toFixed(1)} s, ${words.length} timed words`, detail: { durationSec, words: words.length } });
        } catch (err) {
          if (!(err instanceof VoiceoverTooLongError)) throw err;
          await deps.emit({ runId: s.runId, node: "voice", agent: "voice", kind: "end", message: `The voiceover ran ${err.durationSec.toFixed(1)} s, over the ${TRIM_TARGET_SEC} s target`, detail: { durationSec: err.durationSec, tooLong: true } });
          return { voiceover: null, voiceTooLong: { draftId: draft.id, durationSec: err.durationSec } };
        }
      }

      return { voiceover: { audioPath, words, durationSec }, voiceTooLong: null };
    },

    /** Render: builds the Short and its thumbnail from the Voice agent's recording. */
    async render(s: PipelineValues): Promise<PipelineUpdate> {
      assertBrief("render", s.brief);
      const draft = s.drafts.find((d) => d.id === s.approvedDraftId);
      if (!draft) throw new Error("no approved draft");
      if (!s.voiceover) throw new Error("Render has no voiceover to work from");
      const { audioPath, words, durationSec } = s.voiceover;
      const dir = runDir(deps, s.runId);
      await mkdir(dir, { recursive: true });
      const props: RenderProps = {
        audioSrc: audioPath,
        words,
        beats: draft.script,
        durationSec: Math.min(60, durationSec + TAIL_SEC),
        captionStyle: "bold-pop",
        punchlineTimesSec: punchlineTimes(draft, words),
      };
      const renderHash = await deps.render.hash(props);
      await deps.emit({ runId: s.runId, node: "render", agent: "render", kind: "start", message: `Rendering 1080×1920 with ${props.punchlineTimesSec.length} punchline pops`, detail: { progress: 0 } });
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
          void deps.emit({ runId: s.runId, node: "render", agent: "render", kind: "progress", message: `Rendering frames ${Math.round(p * 100)}%`, detail: { progress: p } });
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
      await deps.emit({ runId: s.runId, node: "render", agent: "render", kind: "end", message: `Rendered a ${props.durationSec.toFixed(1)} s Short and its thumbnail`, detail: { durationSec: props.durationSec, progress: 1 } });
      return {
        renderHash,
        renderJob: { renderHash, status: "done", progress: 1 },
        videoAsset: { videoPath: finalVideo, thumbnailPath, audioPath, durationSec },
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
          route: "writer",
        };
      }
      return { publishDecision: decision, route: "publisher" };
    },

    async publisher(s: PipelineValues): Promise<PipelineUpdate> {
      assertBrief("publisher", s.brief);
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
      if (!uploadResult.pendingPublic) {
        await deps.emit({ runId: s.runId, node: "publisher", agent: "publisher", kind: "end", message: `Done: ${uploadResult.privacyStatus} on YouTube`, detail: { url: uploadResult.url, privacyStatus: uploadResult.privacyStatus } });
      }
      return { uploadResult };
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
