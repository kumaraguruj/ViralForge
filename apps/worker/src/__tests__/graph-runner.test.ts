import { createHash } from "node:crypto";
import pg from "pg";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemorySaver } from "@langchain/langgraph";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { activity, channels, createDb, runs, seed } from "@viralforge/db";
import { eq, sql } from "drizzle-orm";
import { __resetGuardCache, createFakeLlm, createFakePort, createFsBlobStore, type GraphDeps } from "@viralforge/core";
import { enqueueGraphJob, closeQueues } from "@viralforge/core/queues";
import { makeEmit } from "../emit";
import { startGraphWorker, type RunningWorker } from "../graph-runner";

const DB_URL = process.env.TEST_DATABASE_URL ?? "postgres://viralforge:viralforge@localhost:5432/viralforge_test";
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";
const { db, close } = createDb(DB_URL);
let worker: RunningWorker | null = null;

afterAll(async () => {
  await closeQueues();
  await close();
});
afterEach(async () => {
  await worker?.close();
  worker = null;
});
beforeEach(async () => {
  __resetGuardCache();
  await db.execute(sql`TRUNCATE channels, runs, uploads, quota_usage, tool_calls, activity RESTART IDENTITY CASCADE`);
});

async function waitForStatus(runId: string, status: string, timeoutMs = 15_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const [r] = await db.select().from(runs).where(eq(runs.id, runId));
    if (r?.status === status) return;
    if (r?.status === "failed") throw new Error(`run failed: ${r.error}`);
    await new Promise((res) => setTimeout(res, 100));
  }
  const [r] = await db.select().from(runs).where(eq(runs.id, runId));
  throw new Error(`timed out waiting for ${status}; run is ${r?.status}`);
}

async function deps(): Promise<GraphDeps> {
  const dataDir = await mkdtemp(join(tmpdir(), "worker-"));
  const hash = (p: unknown) => createHash("sha256").update(JSON.stringify(p)).digest("hex");
  return {
    db,
    composio: createFakePort({
      proxyHandlers: [
        async (req) =>
          req.endpoint.includes("with-timestamps")
            ? { ok: true, data: { audio_base64: "SUQz", alignment: { characters: ["a"], character_start_times_seconds: [0], character_end_times_seconds: [2] } } }
            : undefined,
      ],
    }),
    llm: createFakeLlm(),
    blob: createFsBlobStore(join(dataDir, "blobs"), "http://localhost:3000/api/media"),
    render: {
      hash: async (p) => hash(p),
      short: async (p, out) => (await writeFile(out, "mp4"), { path: out, renderHash: hash(p) }),
      thumbnail: async (_t, out) => (await writeFile(out, "png"), out),
    },
    emit: async () => {},
    now: () => new Date(),
    userId: "u1",
    dataDir,
    elevenLabsAccountId: "fake-eleven",
    defaultVoiceId: "voice",
    youtubeReadAccountId: "fake-read",
    toolDeps: { sleep: async () => {} },
  };
}

async function newRun() {
  await seed(db);
  const [ch] = await db.select().from(channels);
  const [run] = await db.insert(runs).values({ channelId: ch!.id, status: "scouting" }).returning();
  return { runId: run!.id, channelId: ch!.id };
}

describe("graph worker", () => {
  it("drives a run through the pick and gate A to gate B via queued jobs", async () => {
    worker = await startGraphWorker({ deps: await deps(), checkpointer: new MemorySaver(), redisUrl: REDIS_URL, queuePrefix: `test-${Date.now()}` });
    const { runId, channelId } = await newRun();
    await enqueueGraphJob({ kind: "start", runId, channelId }, { redisUrl: REDIS_URL, prefix: worker.prefix });
    await waitForStatus(runId, "awaiting_pick");
    await enqueueGraphJob({ kind: "resume", runId, resume: { type: "pickCandidate", candidateId: "youtube:fakevid000" } }, { redisUrl: REDIS_URL, prefix: worker.prefix });
    await waitForStatus(runId, "awaiting_gate_a");
    const draftId = (await worker.snapshot(runId)).values.drafts[0]!.id;
    await enqueueGraphJob({ kind: "resume", runId, resume: { type: "approve", draftId } }, { redisUrl: REDIS_URL, prefix: worker.prefix });
    await waitForStatus(runId, "awaiting_gate_b");
  }, 30_000);

  it("emits activity rows and NOTIFY payloads", async () => {
    const d = { ...(await deps()), emit: makeEmit(db) };
    const listener = new pg.Client({ connectionString: DB_URL });
    await listener.connect();
    const notified: string[] = [];
    listener.on("notification", (m) => notified.push(m.payload ?? ""));
    await listener.query("LISTEN activity");
    worker = await startGraphWorker({ deps: d, checkpointer: new MemorySaver(), redisUrl: REDIS_URL, queuePrefix: `test-${Date.now()}` });
    const { runId, channelId } = await newRun();
    await enqueueGraphJob({ kind: "start", runId, channelId }, { redisUrl: REDIS_URL, prefix: worker.prefix });
    await waitForStatus(runId, "awaiting_pick");
    const rows = await db.select().from(activity).where(eq(activity.runId, runId));
    expect(rows.map((r) => r.node)).toEqual(expect.arrayContaining(["scout", "pick"]));
    expect(notified.map((p) => (JSON.parse(p) as { runId: string }).runId)).toContain(runId);
    await listener.end();
  }, 30_000);

  it("refuses a second holder of a run's lock", async () => {
    worker = await startGraphWorker({ deps: await deps(), checkpointer: new MemorySaver(), redisUrl: REDIS_URL, queuePrefix: `test-${Date.now()}` });
    const { runId } = await newRun();
    expect(await worker.lockRun(runId, "a")).toBe(true);
    expect(await worker.lockRun(runId, "b")).toBe(false);
    await worker.unlockRun(runId, "b"); // not the holder: no effect
    expect(await worker.lockRun(runId, "b")).toBe(false);
    await worker.unlockRun(runId, "a");
    expect(await worker.lockRun(runId, "b")).toBe(true);
  }, 30_000);

  it("retries a job that found its run locked, and completes once the lock is free", async () => {
    worker = await startGraphWorker({ deps: await deps(), checkpointer: new MemorySaver(), redisUrl: REDIS_URL, queuePrefix: `test-${Date.now()}`, retryDelayMs: 200 });
    const { runId, channelId } = await newRun();
    await worker.lockRun(runId, "crashed-worker");
    await enqueueGraphJob({ kind: "start", runId, channelId }, { redisUrl: REDIS_URL, prefix: worker.prefix });
    await new Promise((r) => setTimeout(r, 700));
    expect((await db.select().from(runs).where(eq(runs.id, runId)))[0]!.status).toBe("scouting");
    await worker.unlockRun(runId, "crashed-worker");
    await waitForStatus(runId, "awaiting_pick");
  }, 30_000);

  it("keeps renewing the lock while a long job runs", async () => {
    const d = await deps();
    const slowScout = d.composio.execute;
    d.composio = { ...d.composio, execute: async (slug, args, ctx) => (await new Promise((r) => setTimeout(r, slug === "YOUTUBE_LIST_MOST_POPULAR_VIDEOS" ? 1200 : 0)), slowScout(slug, args, ctx)) };
    worker = await startGraphWorker({ deps: d, checkpointer: new MemorySaver(), redisUrl: REDIS_URL, queuePrefix: `test-${Date.now()}`, lockTtlMs: 300, heartbeatMs: 100 });
    const { runId, channelId } = await newRun();
    await enqueueGraphJob({ kind: "start", runId, channelId }, { redisUrl: REDIS_URL, prefix: worker.prefix });
    await new Promise((r) => setTimeout(r, 800)); // well past the 300 ms TTL
    expect(await worker.lockRun(runId, "intruder")).toBe(false);
    await waitForStatus(runId, "awaiting_pick");
  }, 30_000);
});
