import { channels, type Db } from "@viralforge/db";
import { assertChannelIdentity, runTool, SLUGS, type ComposioPort } from "@viralforge/core";
import type { PublishFlipJob } from "@viralforge/core/queues";
import { eq } from "drizzle-orm";
import { z } from "zod";

/** Fallback scheduler: flips a private upload to public at its time, after the same identity guard as uploads. */
export async function flipToPublic(deps: { db: Db; composio: ComposioPort; userId: string }, job: PublishFlipJob): Promise<void> {
  const [channel] = await deps.db.select().from(channels).where(eq(channels.id, job.channelId));
  if (!channel?.composioConnectedAccountId || !channel.youtubeChannelId) throw new Error(`channel ${job.channelId} is not connected`);
  const ctx = { userId: deps.userId, connectedAccountId: channel.composioConnectedAccountId };
  await assertChannelIdentity(deps.composio, ctx, channel.youtubeChannelId);
  await runTool(deps.composio, SLUGS.ytUpdateVideo, { video_id: job.videoId, privacy_status: "public" }, ctx, z.unknown());
}
