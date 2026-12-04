import { channels, runs, uploads, type Db } from "@viralforge/db";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { assertChannelIdentity, runTool, SLUGS, type ComposioPort, type RunToolDeps } from "../../composio";
import { UploadResult } from "../../schemas";

export type DisclosureDeps = {
  db: Db;
  composio: ComposioPort;
  userId: string;
  now: () => Date;
  schedulePublicFlip: (videoId: string, publishAtUtc: string, channelId: string) => Promise<void>;
  toolDeps?: RunToolDeps;
};

/** A future time closer than this flips now instead of queueing a job. */
const MIN_FLIP_LEAD_MS = 60_000;

/**
 * Called after the user confirms they ticked "Altered or synthetic content" in YouTube Studio.
 * Finishes what Gate B asked for (public now, or public at the scheduled time) and closes the run.
 */
export async function completeDisclosure(deps: DisclosureDeps, runId: string): Promise<{ status: 200 | 404 | 409; body: Record<string, unknown> }> {
  const [upload] = await deps.db.select().from(uploads).where(eq(uploads.runId, runId)).orderBy(desc(uploads.updatedAt)).limit(1);
  const parsed = UploadResult.safeParse(upload?.result);
  const pending = parsed.success ? parsed.data.pendingPublic : null;
  if (!upload || !parsed.success || !pending) return { status: 409, body: { error: "This run isn't waiting on the AI-content label" } };

  const claimed = await deps.db.update(runs).set({ status: "publishing", error: null }).where(and(eq(runs.id, runId), eq(runs.status, "blocked"))).returning();
  if (claimed.length === 0) return { status: 409, body: { error: "This run isn't waiting on the AI-content label" } };

  try {
    const [channel] = await deps.db.select().from(channels).where(eq(channels.id, upload.channelId));
    if (!channel?.composioConnectedAccountId || !channel.youtubeChannelId) throw new Error("Channel is no longer connected");
    const ctx = { userId: deps.userId, connectedAccountId: channel.composioConnectedAccountId, runId };
    const videoId = parsed.data.videoId;
    await assertChannelIdentity(deps.composio, ctx, channel.youtubeChannelId, deps.toolDeps ?? {});

    let result: UploadResult;
    const later = pending.type === "schedule" && Date.parse(pending.publishAtUtc) - deps.now().getTime() > MIN_FLIP_LEAD_MS;
    if (pending.type === "schedule" && later) {
      await deps.schedulePublicFlip(videoId, pending.publishAtUtc, channel.id);
      result = { ...parsed.data, publishAt: pending.publishAtUtc, pendingPublic: null, disclosureConfirmed: true };
    } else {
      await runTool(deps.composio, SLUGS.ytUpdateVideo, { video_id: videoId, privacy_status: "public" }, ctx, z.unknown(), deps.toolDeps);
      result = { ...parsed.data, privacyStatus: "public", pendingPublic: null, disclosureConfirmed: true };
    }
    await deps.db.update(uploads).set({ result, privacyStatus: result.privacyStatus }).where(eq(uploads.id, upload.id));
    await deps.db.update(runs).set({ status: "done" }).where(eq(runs.id, runId));
    return { status: 200, body: result };
  } catch (err) {
    await deps.db.update(runs).set({ status: "blocked", error: `disclosure: ${err instanceof Error ? err.message : String(err)}` }).where(eq(runs.id, runId));
    throw err;
  }
}
