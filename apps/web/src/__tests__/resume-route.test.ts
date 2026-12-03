import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { approvals, channels, createDb, drafts, runs, seed, trendCandidates } from "@viralforge/db";
import { eq, sql } from "drizzle-orm";
import { handleResume } from "../lib/resume";
import { resolveMediaPath } from "../lib/media";

const DB_URL = process.env.TEST_DATABASE_URL ?? "postgres://viralforge:viralforge@localhost:5432/viralforge_test";
const { db, close } = createDb(DB_URL);
afterAll(close);

const now = new Date("2026-12-03T10:00:00Z");
const meta = { title: "t", description: "d", tags: [] };

async function runAt(status: "awaiting_pick" | "awaiting_gate_a" | "awaiting_gate_b") {
  await seed(db);
  const [ch] = await db.select().from(channels);
  const [run] = await db.insert(runs).values({ channelId: ch!.id, status }).returning();
  return run!.id;
}

beforeEach(async () => {
  await db.execute(sql`TRUNCATE channels, runs RESTART IDENTITY CASCADE`);
});

function deps() {
  const enqueue = vi.fn(async () => "job-1");
  return { d: { db, enqueue, now: () => now }, enqueue };
}

describe("handleResume", () => {
  it("returns 409 for a gate B decision while the run is at gate A", async () => {
    const runId = await runAt("awaiting_gate_a");
    const { d, enqueue } = deps();
    const res = await handleResume(d, runId, { type: "private", meta });
    expect(res.status).toBe(409);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("returns 400 with a field error for a schedule under 15 minutes", async () => {
    const runId = await runAt("awaiting_gate_b");
    const { d } = deps();
    const res = await handleResume(d, runId, { type: "schedule", publishAtUtc: "2026-12-03T10:05:00Z", meta });
    expect(res).toMatchObject({ status: 400, body: { error: expect.stringMatching(/15 minutes/) } });
  });

  it("accepts an approve once: 202, one job, approval recorded, status moves on", async () => {
    const runId = await runAt("awaiting_gate_a");
    await db.insert(drafts).values({ id: "d1", runId, angle: "a", content: {} });
    const { d, enqueue } = deps();
    const first = await handleResume(d, runId, { type: "approve", draftId: "d1" });
    const second = await handleResume(d, runId, { type: "approve", draftId: "d1" });
    expect(first.status).toBe(202);
    expect(second.status).toBe(409);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith({ kind: "resume", runId, resume: { type: "approve", draftId: "d1" } });
    expect(await db.select().from(approvals).where(eq(approvals.runId, runId))).toHaveLength(1);
    expect((await db.select().from(runs).where(eq(runs.id, runId)))[0]!.status).toBe("producing");
  });

  it("rejects an approve for a draft that isn't in the run (stale tab)", async () => {
    const runId = await runAt("awaiting_gate_a");
    const { d, enqueue } = deps();
    expect((await handleResume(d, runId, { type: "approve", draftId: "gone" })).status).toBe(400);
    expect(enqueue).not.toHaveBeenCalled();
    expect((await db.select().from(runs).where(eq(runs.id, runId)))[0]!.status).toBe("awaiting_gate_a");
  });

  it("puts the gate back when the job can't be queued", async () => {
    const runId = await runAt("awaiting_gate_a");
    await db.insert(drafts).values({ id: "d1", runId, angle: "a", content: {} });
    const enqueue = vi.fn(async () => {
      throw new Error("redis down");
    });
    await expect(handleResume({ db, enqueue, now: () => now }, runId, { type: "approve", draftId: "d1" })).rejects.toThrow(/redis down/);
    expect((await db.select().from(runs).where(eq(runs.id, runId)))[0]!.status).toBe("awaiting_gate_a");
    expect(await db.select().from(approvals).where(eq(approvals.runId, runId))).toHaveLength(0);
  });

  it("rejects an edit that breaks the 8-word hook rule", async () => {
    const runId = await runAt("awaiting_gate_a");
    await db.insert(drafts).values({ id: "d1", runId, angle: "a", content: {} });
    const res = await handleResume(deps().d, runId, { type: "approve", draftId: "d1", edits: { hook: "one two three four five six seven eight nine" } });
    expect(res.status).toBe(400);
  });

  it("rejects a pick of a candidate that isn't in the run", async () => {
    const runId = await runAt("awaiting_pick");
    expect((await handleResume(deps().d, runId, { type: "pickCandidate", candidateId: "nope" })).status).toBe(400);
    await db.insert(trendCandidates).values({
      id: "youtube:x", runId, source: "youtube", sourceUrl: "https://www.youtube.com/watch?v=x", title: "t", summary: "",
      publishedAt: now, metrics: {}, velocity: 1, engagementRate: 0, crossSourceCount: 1, viralScore: 1, safetyFlags: [], factCheck: {},
    });
    expect((await handleResume(deps().d, runId, { type: "pickCandidate", candidateId: "youtube:x" })).status).toBe(202);
  });

  it("returns 404 for an unknown run", async () => {
    expect((await handleResume(deps().d, "00000000-0000-0000-0000-000000000000", { type: "reject" })).status).toBe(404);
  });
});

describe("resolveMediaPath", () => {
  it("resolves inside DATA_DIR and refuses traversal", () => {
    expect(resolveMediaPath("/data", ["runs", "r1", "short.mp4"])).toBe("/data/runs/r1/short.mp4");
    expect(resolveMediaPath("/data", ["..", "etc", "passwd"])).toBeNull();
    expect(resolveMediaPath("/data", ["runs", "..%2F..", "x"])).toBeNull();
  });
});
