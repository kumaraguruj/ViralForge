import { createHash } from "node:crypto";
import { uploads, type ChannelRow, type Db } from "@viralforge/db";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { assertChannelIdentity, ComposioToolError, runTool, SLUGS, type ComposioPort, type RunToolDeps, type ToolCtx } from "../../composio";
import { UploadResult, type ContentDraft, type GateBDecision } from "../../schemas";
import type { BlobStore } from "../producer";
import { assertQuota, QUOTA_COSTS, recordQuota } from "./quota";
import { setVideoStatus } from "./status-update";

export { QuotaExceededError, quotaRemaining, quotaDay } from "./quota";

/** YouTube "Comedy". Slice 1 uses a fixed category; Plan 2 resolves it with YOUTUBE_LIST_VIDEO_CATEGORIES. */
export const COMEDY_CATEGORY_ID = "23";

export type PublishDecision = Exclude<GateBDecision, { type: "sendBack" }>;

export type PublisherDeps = {
  composio: ComposioPort;
  db: Db;
  blob: BlobStore;
  userId: string;
  now: () => Date;
  toolDeps?: RunToolDeps;
  quotaLimits?: { units: number; uploads: number };
  /** Narration hook for the activity stream. */
  onStep?: (step: PublishStep, message: string, ok: boolean) => Promise<void>;
};

export type PublishStep = "identity" | "uploaded" | "label" | "thumbnail" | "verified";

export type PublishInput = {
  runId: string;
  channel: ChannelRow;
  draft: ContentDraft;
  videoPath: string;
  thumbnailPath: string;
  renderHash: string;
  decision: PublishDecision;
};

export class ChannelNotConnectedError extends Error {
  override readonly name = "ChannelNotConnectedError";
  constructor(handle: string) {
    super(`${handle} has no verified Composio connected account; connect and verify it on the Channels page before publishing`);
  }
}

const AnyId = z.union([
  z.object({ id: z.string() }),
  z.object({ response_data: z.object({ id: z.string() }) }),
  z.object({ data: z.object({ id: z.string() }) }),
]);
const idOf = (v: z.infer<typeof AnyId>) => ("id" in v ? v.id : "response_data" in v ? v.response_data.id : v.data.id);

const VideoDetails = z.object({
  items: z.array(z.object({ id: z.string(), status: z.object({ privacyStatus: z.enum(["private", "public", "unlisted"]) }).partial().optional() })).default([]),
});

export function idempotencyKey(draftId: string, renderHash: string): string {
  return createHash("sha256").update(`${draftId}:${renderHash}`).digest("hex");
}

/** User-edited description, then hashtags, then the source link — the attribution is always the last line. */
export function buildDescription(description: string, draft: Pick<ContentDraft, "hashtags" | "sourceAttribution">): string {
  const body = description.replace(new RegExp(`\\s*Inspired by: ${draft.sourceAttribution.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`), "").trim();
  const tags = draft.hashtags.filter((h) => !body.includes(h)).join(" ");
  return [body, tags, `Inspired by: ${draft.sourceAttribution}`].filter(Boolean).join("\n\n");
}

/** guard → quota → idempotency → stage + private upload → status (publishAt / disclosure) → thumbnail → verify → persist. */
export async function publish(deps: PublisherDeps, input: PublishInput): Promise<UploadResult> {
  const { channel, decision } = input;
  if (!channel.composioConnectedAccountId || !channel.youtubeChannelId) throw new ChannelNotConnectedError(channel.handle);
  const ctx: ToolCtx = { userId: deps.userId, connectedAccountId: channel.composioConnectedAccountId, runId: input.runId };
  const now = deps.now();

  const identity = await assertChannelIdentity(deps.composio, ctx, channel.youtubeChannelId, deps.toolDeps ?? {});
  await deps.onStep?.("identity", `Confirmed the account owns ${identity.title}`, true);

  const key = idempotencyKey(input.draft.id, input.renderHash);
  const [existing] = await deps.db.select().from(uploads).where(eq(uploads.idempotencyKey, key));
  if (existing?.status === "uploaded" && existing.result) return UploadResult.parse(existing.result);

  await assertQuota(deps.db, channel.id, now, deps.quotaLimits);
  if (!existing) {
    await deps.db.insert(uploads).values({ runId: input.runId, channelId: channel.id, idempotencyKey: key, status: "pending" }).onConflictDoNothing();
  }

  let units = QUOTA_COSTS["channels.list"];
  let uploadsUsed = 0;
  try {
    let videoId = existing?.videoId ?? null;
    if (!videoId) {
      videoId = await uploadPrivate(deps, ctx, input);
      uploadsUsed = 1;
      await deps.db.update(uploads).set({ videoId }).where(eq(uploads.idempotencyKey, key));
      await deps.onStep?.("uploaded", `Uploaded as private (${videoId})`, true);
    }

    const desired: { privacyStatus: "private" | "public"; publishAt?: string } =
      decision.type === "publishNow" ? { privacyStatus: "public" } : decision.type === "schedule" ? { privacyStatus: "private", publishAt: decision.publishAtUtc } : { privacyStatus: "private" };
    units += QUOTA_COSTS["videos.update"];
    const syntheticFlagSet = await setVideoStatus(deps.composio, ctx, videoId, desired, deps.toolDeps);
    await deps.onStep?.("label", syntheticFlagSet ? "AI-content label set" : "YouTube rejected the AI-content label; keeping the video private", syntheticFlagSet);
    // Without the AI-content label nothing goes public: the video stays private until the user confirms
    // they ticked "Altered or synthetic content" in YouTube Studio (see completeDisclosure).
    const pendingPublic: UploadResult["pendingPublic"] =
      syntheticFlagSet || decision.type === "private" ? null : decision.type === "publishNow" ? { type: "publishNow" } : { type: "schedule", publishAtUtc: decision.publishAtUtc };

    units += QUOTA_COSTS["thumbnails.set"];
    const thumbnailSet = await setThumbnail(deps, ctx, videoId, input);
    await deps.onStep?.("thumbnail", thumbnailSet ? "Custom thumbnail set" : "Thumbnail not set (channel needs phone verification or a public bucket)", thumbnailSet);

    units += QUOTA_COSTS["videos.list"];
    const details = await runTool(deps.composio, SLUGS.ytVideoDetails, { id: [videoId], parts: ["status", "snippet"] }, ctx, VideoDetails, deps.toolDeps);
    const privacyStatus = details.items[0]?.status?.privacyStatus ?? (syntheticFlagSet ? desired.privacyStatus : "private");
    await deps.onStep?.("verified", `YouTube reports the video as ${privacyStatus}`, true);

    const result: UploadResult = {
      videoId,
      url: `https://www.youtube.com/shorts/${videoId}`,
      privacyStatus,
      publishAt: decision.type === "schedule" && syntheticFlagSet ? decision.publishAtUtc : null,
      syntheticFlagSet,
      thumbnailSet,
      pendingPublic,
    };
    await deps.db
      .update(uploads)
      .set({ status: "uploaded", url: result.url, privacyStatus, publishAt: result.publishAt ? new Date(result.publishAt) : null, result })
      .where(eq(uploads.idempotencyKey, key));
    return result;
  } catch (err) {
    await deps.db.update(uploads).set({ status: "failed" }).where(eq(uploads.idempotencyKey, key));
    throw err;
  } finally {
    await recordQuota(deps.db, channel.id, now, { units, uploads: uploadsUsed });
  }
}

async function uploadPrivate(deps: PublisherDeps, ctx: ToolCtx, input: PublishInput): Promise<string> {
  const meta = input.decision.meta;
  const args = {
    title: meta.title,
    description: buildDescription(meta.description, input.draft),
    tags: meta.tags,
    categoryId: COMEDY_CATEGORY_ID,
    privacyStatus: "private",
  };
  for (let attempt = 1; ; attempt++) {
    const videoFile = await deps.composio.stageFile(input.videoPath, SLUGS.ytUpload, "youtube");
    try {
      // Never auto-retried: a timed-out upload may already exist on YouTube.
      const res = await runTool(deps.composio, SLUGS.ytUpload, { ...args, videoFile }, ctx, AnyId, { ...deps.toolDeps, maxRetries: 0 });
      return idOf(res);
    } catch (err) {
      // A staged file reference expires; re-stage once on 404, then give up.
      if (err instanceof ComposioToolError && err.status === 404 && attempt === 1) continue;
      throw err;
    }
  }
}

async function setThumbnail(deps: PublisherDeps, ctx: ToolCtx, videoId: string, input: PublishInput): Promise<boolean> {
  try {
    const key = `thumbnails/${input.runId}.png`;
    await deps.blob.putFile(key, input.thumbnailPath, "image/png");
    const thumbnailUrl = await deps.blob.presignGet(key, 900);
    await runTool(deps.composio, SLUGS.ytUpdateThumbnail, { videoId, thumbnailUrl }, ctx, z.unknown(), deps.toolDeps);
    return true;
  } catch {
    // Unverified channels can't set custom thumbnails; the upload itself still stands.
    return false;
  }
}
