import { randomUUID } from "node:crypto";
import { Queue } from "bullmq";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { channels, createDb, runs, seed } from "@viralforge/db";
import { eq, sql } from "drizzle-orm";
import { closeQueues, redisConnection, SCHEDULE_QUEUE, syncChannelSchedule } from "@viralforge/core/queues";
import { startScheduledRun } from "../scheduled-run";

const DB_URL = process.env.TEST_DATABASE_URL ?? "postgres://viralforge:viralforge@localhost:5432/viralforge_test";
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";
const { db, close } = createDb(DB_URL);
const now = () => new Date("2026-12-07T02:30:00Z");

afterAll(async () => {
  await closeQueues();
  await close();
});
beforeEach(async () => {
  await db.execute(sql`TRUNCATE channels, runs RESTART IDENTITY CASCADE`);
  await seed(db);
});

async function channel(over: Partial<typeof channels.$inferInsert> = {}) {
  const [c] = await db.select().from(channels);
  await db.update(channels).set({ scheduleEnabled: true, scheduleDays: [1], scheduleTimes: ["08:00"], ...over }).where(eq(channels.id, c!.id));
  return c!.id;
}

describe("startScheduledRun", () => {
  it("starts a run marked as scheduled and hands it to the Director", async () => {
    const id = await channel();
    const enqueue = vi.fn(async () => "job");
    const r = await startScheduledRun({ db, enqueue, now }, id);
    expect(r).toMatchObject({ outcome: "started", runId: expect.any(String) });
    const [run] = await db.select().from(runs).where(eq(runs.channelId, id));
    expect(run).toMatchObject({ trigger: "schedule", status: "scouting" });
    expect(enqueue).toHaveBeenCalledWith({ kind: "start", runId: run!.id, channelId: id });
    const [c] = await db.select().from(channels).where(eq(channels.id, id));
    expect(c!.scheduleLast).toEqual({ at: "2026-12-07T02:30:00.000Z", outcome: "started", runId: run!.id });
  });

  it("skips while the last run is still waiting for you, so approvals don't pile up", async () => {
    const id = await channel();
    await db.insert(runs).values({ channelId: id, status: "awaiting_gate_a" });
    const enqueue = vi.fn();
    expect(await startScheduledRun({ db, enqueue, now }, id)).toEqual({ outcome: "skipped", reason: "The last run is still waiting for you" });
    expect(enqueue).not.toHaveBeenCalled();
    expect(await db.select().from(runs).where(eq(runs.channelId, id))).toHaveLength(1);
    const [c] = await db.select().from(channels).where(eq(channels.id, id));
    expect(c!.scheduleLast).toMatchObject({ outcome: "skipped", reason: "The last run is still waiting for you" });
  });

  it("skips while a run is still working, and starts again once runs have finished", async () => {
    const id = await channel();
    const [busy] = await db.insert(runs).values({ channelId: id, status: "producing" }).returning();
    expect(await startScheduledRun({ db, enqueue: vi.fn(), now }, id)).toMatchObject({ outcome: "skipped", reason: "A run is still in progress" });
    await db.update(runs).set({ status: "done" }).where(eq(runs.id, busy!.id));
    await db.insert(runs).values([{ channelId: id, status: "failed" }, { channelId: id, status: "rejected" }]);
    expect(await startScheduledRun({ db, enqueue: vi.fn(async () => "j"), now }, id)).toMatchObject({ outcome: "started" });
  });

  it("does nothing when the schedule was switched off after the job was queued", async () => {
    const id = await channel({ scheduleEnabled: false });
    const enqueue = vi.fn();
    expect(await startScheduledRun({ db, enqueue, now }, id)).toMatchObject({ outcome: "skipped", reason: "The schedule is off" });
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe("syncChannelSchedule", () => {
  it("keeps exactly one BullMQ job scheduler per start time, in the channel's time zone", async () => {
    const target = { redisUrl: REDIS_URL, prefix: `vf-test-${randomUUID()}` };
    const q = new Queue(SCHEDULE_QUEUE, { connection: redisConnection(REDIS_URL), prefix: target.prefix });
    try {
      const sched = { enabled: true, days: [1, 2, 3, 4, 5], times: ["08:00", "18:30"], timezone: "Asia/Kolkata" };
      expect(await syncChannelSchedule("ch1", sched, target)).toBe(2);
      await syncChannelSchedule("ch1", sched, target); // saving again changes nothing
      await syncChannelSchedule("ch2", { ...sched, times: ["09:00"] }, target);
      let all = await q.getJobSchedulers(0, -1);
      expect(all.map((j) => j.key).sort()).toEqual(["run:ch1:08:00", "run:ch1:18:30", "run:ch2:09:00"]);
      expect(all.find((j) => j.key === "run:ch1:18:30")).toMatchObject({ pattern: "30 18 * * 1,2,3,4,5", tz: "Asia/Kolkata" });

      await syncChannelSchedule("ch1", { ...sched, times: ["07:15"] }, target);
      all = await q.getJobSchedulers(0, -1);
      expect(all.map((j) => j.key).sort()).toEqual(["run:ch1:07:15", "run:ch2:09:00"]);

      await syncChannelSchedule("ch1", { ...sched, enabled: false }, target);
      all = await q.getJobSchedulers(0, -1);
      expect(all.map((j) => j.key)).toEqual(["run:ch2:09:00"]);
    } finally {
      await q.obliterate({ force: true });
      await q.close();
    }
  });
});
