import "server-only";
import { activity, channels, runs, trendCandidates, uploads, type RunStatus } from "@viralforge/db";
import { quotaRemaining } from "@viralforge/core/agents/publisher/quota";
import { and, avg, count, desc, eq, gte, inArray, isNull } from "drizzle-orm";
import type { AgentId, StreamEvent } from "@/lib/agents";
import { db } from "./db";

export const GATE_STATUSES: RunStatus[] = ["awaiting_pick", "awaiting_gate_a", "awaiting_gate_b"];

export async function listChannels() {
  return db.select().from(channels).where(isNull(channels.deletedAt)).orderBy(channels.createdAt);
}

export async function inboxCount(): Promise<number> {
  const [row] = await db.select({ n: count() }).from(runs).where(inArray(runs.status, GATE_STATUSES));
  return row?.n ?? 0;
}

export async function dashboardKpis() {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const weekAgo = new Date(Date.now() - 7 * 86_400_000);
  const [[today], [published], [score]] = await Promise.all([
    db.select({ n: count() }).from(runs).where(gte(runs.createdAt, startOfDay)),
    db.select({ n: count() }).from(uploads).where(and(eq(uploads.status, "uploaded"), gte(uploads.createdAt, weekAgo))),
    db.select({ v: avg(trendCandidates.viralScore) }).from(trendCandidates).where(gte(trendCandidates.createdAt, weekAgo)),
  ]);
  const [channel] = await listChannels();
  const quota = channel ? await quotaRemaining(db, channel.id, new Date()) : null;
  return {
    runsToday: today?.n ?? 0,
    awaiting: await inboxCount(),
    publishedWeek: published?.n ?? 0,
    avgViralScore: score?.v ? Number(score.v) : null,
    quota,
  };
}

export async function latestRun() {
  const [run] = await db.select().from(runs).orderBy(desc(runs.createdAt)).limit(1);
  return run ?? null;
}

/** A run's events, oldest first, shaped for the client stream. */
export async function runEvents(runId: string, limit = 400): Promise<StreamEvent[]> {
  const rows = await db.select().from(activity).where(eq(activity.runId, runId)).orderBy(desc(activity.createdAt)).limit(limit);
  return rows.reverse().map((r) => ({
    id: r.id,
    runId: r.runId,
    node: r.node,
    agent: (r.agent ?? null) as AgentId | null,
    kind: r.kind,
    message: r.message,
    latencyMs: r.latencyMs,
    costUsd: r.costUsd === null ? null : Number(r.costUsd),
    detail: (r.detail ?? null) as Record<string, unknown> | null,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function recentRuns(limit = 6) {
  return db
    .select({ id: runs.id, status: runs.status, createdAt: runs.createdAt, trigger: runs.trigger, title: trendCandidates.title })
    .from(runs)
    .leftJoin(trendCandidates, and(eq(trendCandidates.runId, runs.id), eq(trendCandidates.id, runs.selectedCandidateId)))
    .orderBy(desc(runs.createdAt))
    .limit(limit);
}

/** What the top bar needs on every page: today's remaining YouTube uploads for the channel. */
export async function uploadsLeft(channelId: string): Promise<number | null> {
  const q = await quotaRemaining(db, channelId, new Date());
  return q?.uploads ?? null;
}
