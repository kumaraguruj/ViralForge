import { and, eq, notInArray } from "drizzle-orm";
import { channels, runs, type Db } from "@viralforge/db";
import type { GraphJob } from "@viralforge/core/queues";

export type ScheduledRunDeps = { db: Db; enqueue: (job: GraphJob) => Promise<unknown>; now: () => Date };
export type ScheduledRunResult = { outcome: "started"; runId: string } | { outcome: "skipped"; reason: string };

const FINISHED = ["done", "failed", "rejected"] as const;
const WAITING = new Set(["awaiting_pick", "awaiting_gate_a", "awaiting_gate_b", "blocked"]);

/**
 * A scheduled start: begins a run for the channel unless one is still unfinished, so runs never stack up
 * waiting for your approvals. Records what it did on the channel for the dashboard.
 */
export async function startScheduledRun(deps: ScheduledRunDeps, channelId: string): Promise<ScheduledRunResult> {
  const [channel] = await deps.db.select().from(channels).where(eq(channels.id, channelId));
  if (!channel) return { outcome: "skipped", reason: "The channel no longer exists" };
  const at = deps.now().toISOString();
  const record = async (r: ScheduledRunResult) => {
    await deps.db.update(channels).set({ scheduleLast: { at, ...r } }).where(eq(channels.id, channelId));
    return r;
  };
  if (!channel.scheduleEnabled) return record({ outcome: "skipped", reason: "The schedule is off" });

  const [open] = await deps.db
    .select({ status: runs.status })
    .from(runs)
    .where(and(eq(runs.channelId, channelId), notInArray(runs.status, [...FINISHED])))
    .limit(1);
  if (open) return record({ outcome: "skipped", reason: WAITING.has(open.status) ? "The last run is still waiting for you" : "A run is still in progress" });

  const [run] = await deps.db.insert(runs).values({ channelId, status: "scouting", trigger: "schedule" }).returning();
  if (!run) throw new Error("Could not create the scheduled run");
  await deps.enqueue({ kind: "start", runId: run.id, channelId });
  return record({ outcome: "started", runId: run.id });
}
