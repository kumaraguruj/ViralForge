import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { runs, uploads } from "@viralforge/db";
import { eq } from "drizzle-orm";
import { __resetGuardCache, createFakePort } from "../../../composio";
import { resetDb, seedChannelAndRun, testDb } from "../../../__tests__/support/db";
import { completeDisclosure } from "../disclosure";

const { db, close } = testDb();
afterAll(close);
beforeEach(async () => {
  __resetGuardCache();
  await resetDb(db);
});

async function blockedRun(pendingPublic: unknown) {
  const { channel, runId } = await seedChannelAndRun(db);
  await db.update(runs).set({ status: "blocked" }).where(eq(runs.id, runId));
  await db.insert(uploads).values({
    runId, channelId: channel.id, idempotencyKey: `k-${runId}`, status: "uploaded", videoId: "vid1", privacyStatus: "private",
    result: { videoId: "vid1", url: "https://www.youtube.com/shorts/vid1", privacyStatus: "private", publishAt: null, syntheticFlagSet: false, thumbnailSet: true, pendingPublic },
  });
  return runId;
}

function deps(now = new Date("2026-12-03T10:00:00Z")) {
  const composio = createFakePort();
  const execute = vi.spyOn(composio, "execute");
  const schedulePublicFlip = vi.fn(async () => {});
  return { d: { db, composio, userId: "u", now: () => now, schedulePublicFlip }, execute, schedulePublicFlip };
}

describe("completeDisclosure", () => {
  it("makes a publishNow video public after the user confirms, and finishes the run", async () => {
    const runId = await blockedRun({ type: "publishNow" });
    const { d, execute } = deps();
    expect((await completeDisclosure(d, runId)).status).toBe(200);
    expect(execute.mock.calls.map((c) => c[0])).toEqual(["YOUTUBE_LIST_CHANNELS", "YOUTUBE_UPDATE_VIDEO"]);
    expect((await db.select().from(runs).where(eq(runs.id, runId)))[0]!.status).toBe("done");
    const [u] = await db.select().from(uploads).where(eq(uploads.runId, runId));
    expect(u!.result).toMatchObject({ privacyStatus: "public", pendingPublic: null, disclosureConfirmed: true });
  });

  it("schedules the public flip for a future publishAt", async () => {
    const runId = await blockedRun({ type: "schedule", publishAtUtc: "2026-12-03T14:30:00.000Z" });
    const { d, execute, schedulePublicFlip } = deps();
    await completeDisclosure(d, runId);
    expect(schedulePublicFlip).toHaveBeenCalledWith("vid1", "2026-12-03T14:30:00.000Z", expect.any(String));
    expect(execute.mock.calls.some((c) => c[0] === "YOUTUBE_UPDATE_VIDEO")).toBe(false);
  });

  it("goes public now when the scheduled time has already passed", async () => {
    const runId = await blockedRun({ type: "schedule", publishAtUtc: "2026-12-03T09:00:00.000Z" });
    const { d, execute, schedulePublicFlip } = deps();
    await completeDisclosure(d, runId);
    expect(schedulePublicFlip).not.toHaveBeenCalled();
    expect(execute.mock.calls.some((c) => c[0] === "YOUTUBE_UPDATE_VIDEO")).toBe(true);
  });

  it("refuses a run that is not waiting on the disclosure", async () => {
    const { runId } = await seedChannelAndRun(db);
    expect((await completeDisclosure(deps().d, runId)).status).toBe(409);
  });
});
