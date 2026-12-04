import { z } from "zod";
import { TrendCandidate } from "./trend";
import { ContentDraft, Language } from "./draft";

export const RunStatus = z.enum([
  "scouting", "awaiting_pick", "drafting", "awaiting_gate_a", "producing",
  "awaiting_gate_b", "publishing", "done", "failed", "blocked", "rejected",
]);
export type RunStatus = z.infer<typeof RunStatus>;

export const RewriteEntry = z.object({
  draftId: z.string().nullable(),
  feedback: z.string(),
  at: z.iso.datetime({ offset: true }),
  source: z.enum(["gateA", "gateB", "producer"]),
});
export type RewriteEntry = z.infer<typeof RewriteEntry>;

export const RenderJobState = z.object({
  renderHash: z.string(),
  status: z.enum(["queued", "rendering", "done", "failed"]),
  progress: z.number().min(0).max(1),
});

export const VideoAsset = z.object({
  videoPath: z.string(),
  thumbnailPath: z.string(),
  audioPath: z.string(),
  durationSec: z.number().positive(),
});
export type VideoAsset = z.infer<typeof VideoAsset>;
export type RenderJobState = z.infer<typeof RenderJobState>;

/** What still has to happen after the user confirms the AI-content label in YouTube Studio. */
export const PendingPublic = z.discriminatedUnion("type", [
  z.object({ type: z.literal("publishNow") }),
  z.object({ type: z.literal("schedule"), publishAtUtc: z.iso.datetime({ offset: true }) }),
]);
export type PendingPublic = z.infer<typeof PendingPublic>;

export const UploadResult = z.object({
  videoId: z.string(),
  url: z.url(),
  privacyStatus: z.enum(["private", "public", "unlisted"]),
  publishAt: z.string().nullable(),
  syntheticFlagSet: z.boolean(),
  thumbnailSet: z.boolean(),
  /** Set when the label couldn't be applied through the API: the video stays private until the user confirms. */
  pendingPublic: PendingPublic.nullable().optional(),
  disclosureConfirmed: z.boolean().optional(),
});
export type UploadResult = z.infer<typeof UploadResult>;

export const GraphState = z.object({
  runId: z.uuid(),
  channelId: z.uuid(),
  language: Language,
  candidates: z.array(TrendCandidate),
  selectedCandidateId: z.string().nullable(),
  drafts: z.array(ContentDraft),
  rewriteHistory: z.array(RewriteEntry),
  rewriteTarget: z.string().nullable(),
  pendingFeedback: z.string().nullable(),
  approvedDraftId: z.string().nullable(),
  renderHash: z.string().nullable(),
  renderJob: RenderJobState.nullable(),
  videoAsset: VideoAsset.nullable(),
  uploadResult: UploadResult.nullable(),
  status: RunStatus,
  errors: z.array(z.string()),
});
export type GraphState = z.infer<typeof GraphState>;
