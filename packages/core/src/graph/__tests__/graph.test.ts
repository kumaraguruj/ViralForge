import { createHash } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemorySaver } from "@langchain/langgraph";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { channels, drafts as draftsTable, draftVersions, renderJobs, runs } from "@viralforge/db";
import { eq } from "drizzle-orm";
import { __resetGuardCache, createFakePort, type FakeProxyHandler } from "../../composio";
import { createFakeLlm } from "../../llm";
import { createFsBlobStore } from "../../agents/producer";
import { resetDb, seedChannelAndRun, testDb, TEST_DATABASE_URL } from "../../__tests__/support/db";
import { buildGraph, createPostgresCheckpointer, resumeRun, retryRun, runSnapshot, startRun, type GraphDeps } from "../index";

const { db, close } = testDb();
afterAll(close);

/** ElevenLabs stand-in: tiny fake mp3 bytes and per-character timings so the total lasts `totalSec`. */
function tts(totalSec: () => number): FakeProxyHandler {
  return async (req) => {
    if (!req.endpoint.includes("/with-timestamps")) return undefined;
    const chars = Array.from((req.body as { text: string }).text);
    const per = totalSec() / chars.length;
    return {
      ok: true,
      data: {
        audio_base64: Buffer.from("ID3-fake").toString("base64"),
        alignment: { characters: chars, character_start_times_seconds: chars.map((_, i) => i * per), character_end_times_seconds: chars.map((_, i) => (i + 1) * per) },
      },
    };
  };
}

async function makeDeps(opts: { ttsSec?: () => number } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), "graph-"));
  const hash = (props: unknown) => createHash("sha256").update(JSON.stringify(props)).digest("hex");
  const render = {
    hash: vi.fn(async (props: unknown) => hash(props)),
    short: vi.fn(async (props: unknown, out: string) => {
      await writeFile(out, "mp4");
      return { path: out, renderHash: hash(props) };
    }),
    thumbnail: vi.fn(async (_text: string, out: string) => {
      await writeFile(out, "png");
      return out;
    }),
  };
  const emit = vi.fn(async () => {});
  const deps: GraphDeps = {
    db,
    composio: createFakePort({ proxyHandlers: [tts(opts.ttsSec ?? (() => 3))] }),
    llm: createFakeLlm(),
    blob: createFsBlobStore(join(dataDir, "blobs"), "http://localhost:3000/api/media"),
    render,
    emit,
    now: () => new Date("2026-12-03T10:00:00Z"),
    userId: "u1",
    dataDir,
    elevenLabsAccountId: "fake-eleven",
    defaultVoiceId: "voice-ta",
    youtubeReadAccountId: "fake-read",
    toolDeps: { sleep: async () => {} },
  };
  return { deps, render, emit };
}

async function newRun() {
  const { channel, runId } = await seedChannelAndRun(db);
  await db.update(runs).set({ status: "scouting" }).where(eq(runs.id, runId));
  return { channel, runId };
}

const meta = { title: "Final title", description: "Final description.", tags: ["comedy"] };

beforeEach(async () => {
  __resetGuardCache();
  await resetDb(db);
});

async function toGateA(graph: ReturnType<typeof buildGraph>, runId: string, channelId: string) {
  await startRun(graph, { runId, channelId });
  const snap = await runSnapshot(graph, runId);
  await resumeRun(graph, runId, { type: "pickCandidate", candidateId: snap.values.candidates[0]!.id });
}

describe("pipeline graph", () => {
  it("pauses for a pick, then stops at gate A with 3 drafts", async () => {
    const { deps } = await makeDeps();
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await startRun(graph, { runId, channelId: channel.id });
    expect((await runSnapshot(graph, runId)).gate).toBe("pick");
    expect((await db.select().from(runs).where(eq(runs.id, runId)))[0]!.status).toBe("awaiting_pick");

    const snap0 = await runSnapshot(graph, runId);
    await resumeRun(graph, runId, { type: "pickCandidate", candidateId: snap0.values.candidates[0]!.id });
    const snap = await runSnapshot(graph, runId);
    expect(snap.gate).toBe("A");
    expect(snap.values.drafts).toHaveLength(3);
    expect(await db.select().from(draftsTable).where(eq(draftsTable.runId, runId))).toHaveLength(3);
    expect((await db.select().from(runs).where(eq(runs.id, runId)))[0]!.status).toBe("awaiting_gate_a");
  });

  it("announces each gate once, not again when the gate resumes", async () => {
    const { deps, emit } = await makeDeps();
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await startRun(graph, { runId, channelId: channel.id });
    // The web app claims the gate (moves status on) before the worker resumes it.
    await db.update(runs).set({ status: "drafting" }).where(eq(runs.id, runId));
    const snap = await runSnapshot(graph, runId);
    await resumeRun(graph, runId, { type: "pickCandidate", candidateId: snap.values.candidates[0]!.id });
    const gates = (emit.mock.calls as unknown as [{ node: string; kind: string }][]).map((c) => c[0]).filter((e) => e.kind === "gate").map((e) => e.node);
    expect(gates).toEqual(["pick", "gateA"]);
  });

  it("rewrite regenerates only the targeted draft and appends rewriteHistory", async () => {
    const { deps } = await makeDeps();
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await toGateA(graph, runId, channel.id);
    const before = (await runSnapshot(graph, runId)).values.drafts;
    await resumeRun(graph, runId, { type: "rewrite", draftId: before[1]!.id, feedback: "sharper ending" });
    const after = await runSnapshot(graph, runId);
    expect(after.gate).toBe("A");
    expect(after.values.drafts[0]).toEqual(before[0]);
    expect(after.values.drafts[2]).toEqual(before[2]);
    expect(after.values.drafts[1]!.id).toBe(before[1]!.id);
    expect(after.values.rewriteHistory).toEqual([expect.objectContaining({ draftId: before[1]!.id, feedback: "sharper ending", source: "gateA" })]);
    const versions = await db.select().from(draftVersions).where(eq(draftVersions.draftId, before[1]!.id));
    expect(versions.map((v) => v.reason)).toEqual(["generated", "rewrite"]);
  });

  it("approve with edits flows to gate B with the edited title", async () => {
    const { deps, render } = await makeDeps();
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await toGateA(graph, runId, channel.id);
    const d = (await runSnapshot(graph, runId)).values.drafts[1]!;
    await resumeRun(graph, runId, { type: "approve", draftId: d.id, edits: { title: "புது தலைப்பு" } });
    const snap = await runSnapshot(graph, runId);
    expect(snap.gate).toBe("B");
    expect(snap.values.approvedDraftId).toBe(d.id);
    expect(snap.values.drafts.find((x) => x.id === d.id)!.title).toBe("புது தலைப்பு");
    expect(snap.values.videoAsset).toMatchObject({ durationSec: 3 });
    expect(render.short).toHaveBeenCalledTimes(1);
    const [job] = await db.select().from(renderJobs).where(eq(renderJobs.runId, runId));
    expect(job).toMatchObject({ status: "done" });
  });

  it("the Director sends a voiceover over 60 s back to the Writer with trim feedback, never to Render", async () => {
    let sec = 61.2;
    const { deps, render } = await makeDeps({ ttsSec: () => sec });
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await toGateA(graph, runId, channel.id);
    const d = (await runSnapshot(graph, runId)).values.drafts[0]!;
    await resumeRun(graph, runId, { type: "approve", draftId: d.id });
    const snap = await runSnapshot(graph, runId);
    expect(snap.gate).toBe("A");
    expect(render.short).not.toHaveBeenCalled();
    expect(snap.values.rewriteHistory.at(-1)).toMatchObject({ draftId: d.id, source: "producer", feedback: "Voiceover was 61.2s; trim to ≤ 55 s." });
    sec = 3;
  });

  it("fails clearly when neither the channel nor the env sets a voice", async () => {
    const { deps } = await makeDeps();
    const graph = buildGraph({ ...deps, defaultVoiceId: "" }, new MemorySaver());
    const { runId, channel } = await newRun();
    await toGateA(graph, runId, channel.id);
    const d = (await runSnapshot(graph, runId)).values.drafts[0]!;
    await expect(resumeRun(graph, runId, { type: "approve", draftId: d.id })).rejects.toThrow(/voice id/i);
  });

  it("re-opens gate A instead of failing when the decision names a draft that no longer exists", async () => {
    const { deps, emit } = await makeDeps();
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await toGateA(graph, runId, channel.id);
    await resumeRun(graph, runId, { type: "approve", draftId: "stale-draft-id" });
    expect((await runSnapshot(graph, runId)).gate).toBe("A");
    expect((await db.select().from(runs).where(eq(runs.id, runId)))[0]!.status).toBe("awaiting_gate_a");
    expect((emit.mock.calls as unknown as [{ kind: string; message: string }][]).some(([e]) => e.kind === "error" && /choose again/i.test(e.message))).toBe(true);
    const d = (await runSnapshot(graph, runId)).values.drafts[0]!;
    await resumeRun(graph, runId, { type: "approve", draftId: d.id });
    expect((await runSnapshot(graph, runId)).gate).toBe("B");
  });

  it("gate B accepts a schedule that became < 15 min away while queued, but re-opens for one already in the past", async () => {
    const { deps } = await makeDeps();
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await toGateA(graph, runId, channel.id);
    const d = (await runSnapshot(graph, runId)).values.drafts[0]!;
    await resumeRun(graph, runId, { type: "approve", draftId: d.id });
    await resumeRun(graph, runId, { type: "schedule", publishAtUtc: "2026-12-03T09:00:00.000Z", meta }); // before deps.now()
    expect((await runSnapshot(graph, runId)).gate).toBe("B");
    await resumeRun(graph, runId, { type: "schedule", publishAtUtc: "2026-12-03T10:10:00.000Z", meta }); // 10 min after deps.now()
    expect((await runSnapshot(graph, runId)).values.uploadResult).toMatchObject({ publishAt: "2026-12-03T10:10:00.000Z" });
  });

  it("reject ends the run with status rejected", async () => {
    const { deps } = await makeDeps();
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await toGateA(graph, runId, channel.id);
    await resumeRun(graph, runId, { type: "reject", reason: "not funny" });
    expect((await runSnapshot(graph, runId)).gate).toBeNull();
    expect((await db.select().from(runs).where(eq(runs.id, runId)))[0]!.status).toBe("rejected");
  });

  it("publishes privately from gate B and finishes the run", async () => {
    const { deps } = await makeDeps();
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await toGateA(graph, runId, channel.id);
    const d = (await runSnapshot(graph, runId)).values.drafts[0]!;
    await resumeRun(graph, runId, { type: "approve", draftId: d.id });
    await resumeRun(graph, runId, { type: "private", meta });
    const snap = await runSnapshot(graph, runId);
    expect(snap.gate).toBeNull();
    expect(snap.values.uploadResult).toMatchObject({ privacyStatus: "private", syntheticFlagSet: true });
    expect((await db.select().from(runs).where(eq(runs.id, runId)))[0]!.status).toBe("done");
  });

  it("blocks the run (video kept private) when the AI-content label can't be set", async () => {
    const { deps } = await makeDeps();
    const base = deps.composio;
    deps.composio = { ...base, proxy: async (req, ctx) => (req.method === "PUT" ? { ok: false, status: 400, message: "unknown field" } : base.proxy(req, ctx)) };
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await toGateA(graph, runId, channel.id);
    const d = (await runSnapshot(graph, runId)).values.drafts[0]!;
    await resumeRun(graph, runId, { type: "approve", draftId: d.id });
    await resumeRun(graph, runId, { type: "publishNow", meta });
    const [run] = await db.select().from(runs).where(eq(runs.id, runId));
    expect(run).toMatchObject({ status: "blocked", error: expect.stringMatching(/Altered or synthetic content/) });
    expect((await runSnapshot(graph, runId)).values.uploadResult).toMatchObject({ privacyStatus: "private", pendingPublic: { type: "publishNow" } });
  });

  it("marks the run blocked, not failed, when the channel account doesn't match", async () => {
    const { deps } = await makeDeps();
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await db.update(channels).set({ youtubeChannelId: "UCsomeoneElse" }).where(eq(channels.id, channel.id));
    await toGateA(graph, runId, channel.id);
    const d = (await runSnapshot(graph, runId)).values.drafts[0]!;
    await resumeRun(graph, runId, { type: "approve", draftId: d.id });
    await expect(resumeRun(graph, runId, { type: "private", meta })).rejects.toThrow(/Refusing to write/);
    expect((await db.select().from(runs).where(eq(runs.id, runId)))[0]!.status).toBe("blocked");
  });

  it("narrates each agent with progress details through a full run", async () => {
    const { deps, emit } = await makeDeps();
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await toGateA(graph, runId, channel.id);
    const d = (await runSnapshot(graph, runId)).values.drafts[0]!;
    await resumeRun(graph, runId, { type: "approve", draftId: d.id });
    await resumeRun(graph, runId, { type: "private", meta });
    type E = { agent?: string; kind: string; message: string; detail?: Record<string, unknown> };
    const events = (emit.mock.calls as unknown as [E][]).map((c) => c[0]);
    const agents = [...new Set(events.map((e) => e.agent))];
    expect(agents).toEqual(["director", "scout", "you", "writer", "critic", "voice", "render", "publisher"]);
    expect(events.find((e) => e.agent === "scout" && e.detail?.done === 1)).toMatchObject({ detail: { done: 1, total: 12 } });
    expect(events.filter((e) => e.agent === "critic" && e.kind === "end")).toHaveLength(3);
    expect(events.find((e) => e.agent === "voice" && e.kind === "end")).toMatchObject({ detail: { durationSec: 3 } });
    expect(events.find((e) => e.agent === "render" && e.kind === "end")).toMatchObject({ detail: { durationSec: expect.any(Number) } });
    expect(events.filter((e) => e.agent === "publisher").map((e) => e.detail?.step)).toEqual(expect.arrayContaining(["identity", "uploaded", "label", "thumbnail", "verified"]));
    expect(events.filter((e) => e.agent === "you").map((e) => e.detail?.gate)).toEqual(["pick", "A", "B"]);
    expect(events.some((e) => e.kind === "tool" && e.agent === "writer" && typeof e.detail?.costUsd === "number")).toBe(true);
  });

  it("sendBack from gate B returns to gate A with the feedback recorded", async () => {
    const { deps } = await makeDeps();
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await toGateA(graph, runId, channel.id);
    const d = (await runSnapshot(graph, runId)).values.drafts[2]!;
    await resumeRun(graph, runId, { type: "approve", draftId: d.id });
    await resumeRun(graph, runId, { type: "sendBack", feedback: "too slow" });
    const snap = await runSnapshot(graph, runId);
    expect(snap.gate).toBe("A");
    expect(snap.values.rewriteHistory.at(-1)).toMatchObject({ draftId: d.id, source: "gateB", feedback: "too slow" });
  });

  it("resumes after a process restart from the Postgres checkpointer", async () => {
    const { runId, channel } = await newRun();
    const a = await makeDeps();
    const saver1 = await createPostgresCheckpointer(TEST_DATABASE_URL);
    await toGateA(buildGraph(a.deps, saver1), runId, channel.id);
    await saver1.end();

    const b = await makeDeps();
    const saver2 = await createPostgresCheckpointer(TEST_DATABASE_URL);
    const graph2 = buildGraph(b.deps, saver2);
    const d = (await runSnapshot(graph2, runId)).values.drafts[0]!;
    await resumeRun(graph2, runId, { type: "approve", draftId: d.id });
    expect((await runSnapshot(graph2, runId)).gate).toBe("B");
    await saver2.end();
  });

  it("after two crashes in Render the run stops; Resume does not re-render an existing renderHash", async () => {
    const { deps, render } = await makeDeps();
    render.thumbnail.mockRejectedValueOnce(new Error("chrome crashed")).mockRejectedValueOnce(new Error("chrome crashed again"));
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await toGateA(graph, runId, channel.id);
    const d = (await runSnapshot(graph, runId)).values.drafts[0]!;
    await expect(resumeRun(graph, runId, { type: "approve", draftId: d.id })).rejects.toThrow(/chrome crashed again/);
    expect((await db.select().from(runs).where(eq(runs.id, runId)))[0]!.status).toBe("failed");
    await retryRun(graph, runId);
    expect((await runSnapshot(graph, runId)).gate).toBe("B");
    expect(render.short).toHaveBeenCalledTimes(1);
  });

  it("the Director retries a one-off render failure by itself", async () => {
    const { deps, render, emit } = await makeDeps();
    render.thumbnail.mockRejectedValueOnce(new Error("chrome hiccup"));
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await toGateA(graph, runId, channel.id);
    const d = (await runSnapshot(graph, runId)).values.drafts[0]!;
    await resumeRun(graph, runId, { type: "approve", draftId: d.id });
    expect((await runSnapshot(graph, runId)).gate).toBe("B");
    const decisions = (emit.mock.calls as unknown as [{ agent?: string; detail?: Record<string, unknown> }][]).map((c) => c[0]).filter((e) => e.agent === "director");
    expect(decisions.some((e) => e.detail?.action === "retry" && e.detail?.next === "render")).toBe(true);
  });

  it("the Director asks for a fresh set of drafts once when every draft is below the bar", async () => {
    const { deps } = await makeDeps();
    const inner = deps.llm;
    let writes = 0;
    deps.llm = {
      async structured(args) {
        if (args.toolName === "write_drafts") writes += 1;
        if (args.toolName === "critique_draft") return { value: args.schema.parse({ hook: 3, jokeDensity: 7, clarity: 8, originality: 8, policyRisk: 1 }), inputTokens: 0, outputTokens: 0, costUsd: 0 };
        return inner.structured(args);
      },
    };
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await toGateA(graph, runId, channel.id);
    expect(writes).toBe(2);
    expect((await runSnapshot(graph, runId)).gate).toBe("A");
  });

  it("the Director rescans once when no safe topics come back, then stops the run", async () => {
    const { deps } = await makeDeps();
    const base = deps.composio;
    let scans = 0;
    deps.composio = { ...base, execute: async (slug, args, ctx) => (slug === "YOUTUBE_LIST_MOST_POPULAR_VIDEOS" ? (scans++, { ok: true, data: { items: [] } }) : base.execute(slug, args, ctx)) };
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await startRun(graph, { runId, channelId: channel.id });
    expect(scans).toBe(2);
    const [run] = await db.select().from(runs).where(eq(runs.id, runId));
    expect(run).toMatchObject({ status: "failed", error: expect.stringMatching(/no safe trending topics/i) });
  });

  it("is a hub and spoke: the Director starts the run and every agent and gate connects only to the Director", () => {
    const graph = buildGraph({} as GraphDeps, new MemorySaver());
    const edges = graph.getGraph().edges.map((e) => [e.source, e.target]);
    const agents = ["scout", "pick", "writer", "critic", "gateA", "voice", "render", "gateB", "publisher"];
    expect(edges).toContainEqual(["__start__", "director"]);
    for (const [from, to] of edges) {
      if (agents.includes(from!)) expect(to).toBe("director");
      if (from === "__start__") expect(to).toBe("director");
    }
    expect(edges.filter(([from]) => from === "director").map(([, to]) => to).sort()).toEqual([...agents, "__end__"].sort());
  });

  it("every agent is dispatched by the Director with a brief, and reports straight back", async () => {
    const { deps, emit } = await makeDeps();
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await toGateA(graph, runId, channel.id);
    const d = (await runSnapshot(graph, runId)).values.drafts[0]!;
    await resumeRun(graph, runId, { type: "approve", draftId: d.id });
    await resumeRun(graph, runId, { type: "private", meta });
    type E = { agent?: string; kind: string; detail?: Record<string, unknown> };
    const events = (emit.mock.calls as unknown as [E][]).map((c) => c[0]).filter((e) => e.kind !== "tool");
    // Each agent's first event comes right after a Director decision that named it.
    for (const agent of ["scout", "writer", "critic", "voice", "render", "publisher"]) {
      const i = events.findIndex((e) => e.agent === agent);
      const prev = events.slice(0, i).filter((e) => e.agent === "director").at(-1);
      expect(prev?.detail).toMatchObject({ next: agent, to: agent, brief: expect.any(String) });
    }
    expect(events[0]).toMatchObject({ agent: "director", detail: { from: "start", next: "scout" } });
  });

  it("the Critic reports a weak draft; the Director, not the Critic, sends it back to the Writer once", async () => {
    const { deps, emit } = await makeDeps();
    const inner = deps.llm;
    let critiques = 0;
    let rewrites = 0;
    deps.llm = {
      async structured(args) {
        if (args.toolName === "write_draft") rewrites += 1;
        if (args.toolName === "critique_draft" && ++critiques === 1) return { value: args.schema.parse({ hook: 3, jokeDensity: 7, clarity: 8, originality: 8, policyRisk: 1 }), inputTokens: 0, outputTokens: 0, costUsd: 0 };
        return inner.structured(args);
      },
    };
    const graph = buildGraph(deps, new MemorySaver());
    const { runId, channel } = await newRun();
    await toGateA(graph, runId, channel.id);
    expect(rewrites).toBe(1);
    expect(critiques).toBe(4);
    const snap = await runSnapshot(graph, runId);
    expect(snap.gate).toBe("A");
    expect(snap.values.drafts).toHaveLength(3);
    expect(snap.values.drafts[0]!.riskNotes.some((n) => n.startsWith("Below threshold"))).toBe(false);
    type E = { agent?: string; kind: string; message: string; detail?: Record<string, unknown> };
    const events = (emit.mock.calls as unknown as [E][]).map((c) => c[0]);
    expect(events.some((e) => e.agent === "director" && e.detail?.action === "redo" && e.detail?.next === "writer")).toBe(true);
    expect(events.filter((e) => e.agent === "critic").every((e) => !/writer/i.test(e.message))).toBe(true);
  });
});
