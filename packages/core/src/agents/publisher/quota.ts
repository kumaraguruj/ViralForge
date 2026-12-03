import { quotaUsage, type Db } from "@viralforge/db";
import { and, eq, sql } from "drizzle-orm";

/**
 * YouTube Data API quota, per https://developers.google.com/youtube/v3/determine_quota_cost (page updated 2026-11-12):
 * a 10,000-unit daily pool for most methods, plus a separate bucket of 100 videos.insert calls/day (1 unit each).
 * Daily quotas reset at midnight Pacific Time.
 */
export const QUOTA_COSTS = {
  "videos.update": 50,
  "thumbnails.set": 50,
  "videos.list": 1,
  "channels.list": 1,
} as const;

export const DEFAULT_DAILY_UNITS = 10_000;
export const DEFAULT_DAILY_UPLOADS = 100;

/** Worst case units for one publish: status update + fallback update + thumbnail + verify + identity check. */
export const PUBLISH_UNIT_BUDGET =
  QUOTA_COSTS["videos.update"] * 2 + QUOTA_COSTS["thumbnails.set"] + QUOTA_COSTS["videos.list"] + QUOTA_COSTS["channels.list"];

export class QuotaExceededError extends Error {
  override readonly name = "QuotaExceededError";
  constructor(
    readonly quotaDay: string,
    readonly detail: string,
  ) {
    super(`YouTube quota for ${quotaDay} (Pacific) would be exceeded: ${detail}`);
  }
}

/** YYYY-MM-DD in America/Los_Angeles. */
export function quotaDay(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export async function quotaRemaining(db: Db, channelId: string, now: Date, limits = { units: DEFAULT_DAILY_UNITS, uploads: DEFAULT_DAILY_UPLOADS }) {
  const day = quotaDay(now);
  const [row] = await db.select().from(quotaUsage).where(and(eq(quotaUsage.channelId, channelId), eq(quotaUsage.quotaDay, day)));
  return { day, units: limits.units - (row?.unitsUsed ?? 0), uploads: limits.uploads - (row?.uploadsUsed ?? 0) };
}

export async function assertQuota(db: Db, channelId: string, now: Date, limits?: { units: number; uploads: number }): Promise<void> {
  const r = await quotaRemaining(db, channelId, now, limits);
  if (r.uploads < 1) throw new QuotaExceededError(r.day, "no uploads left in the videos.insert bucket");
  if (r.units < PUBLISH_UNIT_BUDGET) throw new QuotaExceededError(r.day, `${r.units} units left, publish needs up to ${PUBLISH_UNIT_BUDGET}`);
}

export async function recordQuota(db: Db, channelId: string, now: Date, used: { units: number; uploads: number }): Promise<void> {
  await db
    .insert(quotaUsage)
    .values({ channelId, quotaDay: quotaDay(now), unitsUsed: used.units, uploadsUsed: used.uploads })
    .onConflictDoUpdate({
      target: [quotaUsage.channelId, quotaUsage.quotaDay],
      set: { unitsUsed: sql`${quotaUsage.unitsUsed} + ${used.units}`, uploadsUsed: sql`${quotaUsage.uploadsUsed} + ${used.uploads}` },
    });
}
