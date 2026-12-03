import { createDb, channels, runs, seed, type ChannelRow } from "@viralforge/db";
import { eq, sql } from "drizzle-orm";

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://viralforge:viralforge@localhost:5432/viralforge_test";

export function testDb() {
  return createDb(TEST_DATABASE_URL);
}

export async function resetDb(db: ReturnType<typeof testDb>["db"]): Promise<void> {
  await db.execute(sql`TRUNCATE channels, runs, uploads, quota_usage, tool_calls, activity, settings RESTART IDENTITY CASCADE`);
}

/** Seeds @GoViralAI wired to a connected account + YouTube channel id, plus one run. */
export async function seedChannelAndRun(
  db: ReturnType<typeof testDb>["db"],
  opts: { connectedAccountId?: string; youtubeChannelId?: string } = {},
): Promise<{ channel: ChannelRow; runId: string }> {
  await seed(db);
  const [channel] = await db
    .update(channels)
    .set({ composioConnectedAccountId: opts.connectedAccountId ?? "fake-goviralai", youtubeChannelId: opts.youtubeChannelId ?? "UCfakeGoViralAI000000000" })
    .where(eq(channels.handle, "@GoViralAI"))
    .returning();
  const [run] = await db.insert(runs).values({ channelId: channel!.id, status: "publishing" }).returning();
  return { channel: channel!, runId: run!.id };
}
