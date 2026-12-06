import "server-only";
import { relative } from "node:path";
import { channels, drafts, draftVersions, renderJobs, runs, trendCandidates, uploads } from "@viralforge/db";
import type { ContentDraft, TrendCandidate, UploadResult } from "@viralforge/core/schemas/index";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "./db";
import { env } from "./env";

export const mediaUrl = (absPath: string) => `/api/media/${relative(env.DATA_DIR, absPath).split("/").map(encodeURIComponent).join("/")}`;

export async function getRunView(runId: string) {
  const [run] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!run) return null;
  const [[channel], candidateRows, draftRows, [job], [upload]] = await Promise.all([
    db.select().from(channels).where(eq(channels.id, run.channelId)),
    db.select().from(trendCandidates).where(eq(trendCandidates.runId, runId)).orderBy(desc(trendCandidates.viralScore)),
    db.select().from(drafts).where(eq(drafts.runId, runId)).orderBy(asc(drafts.createdAt)),
    db.select().from(renderJobs).where(and(eq(renderJobs.runId, runId), eq(renderJobs.status, "done"))).orderBy(desc(renderJobs.updatedAt)).limit(1),
    db.select().from(uploads).where(eq(uploads.runId, runId)).orderBy(desc(uploads.updatedAt)).limit(1),
  ]);
  const versions = draftRows.length
    ? await db.select().from(draftVersions).where(inArray(draftVersions.draftId, draftRows.map((d) => d.id))).orderBy(asc(draftVersions.version))
    : [];
  // Same order the Scout used: trends about the channel's topics first, then by viral score.
  const candidates: TrendCandidate[] = candidateRows
    .map((c) => ({ ...(c as unknown as TrendCandidate), publishedAt: c.publishedAt.toISOString() }))
    .sort((a, b) => Number(b.matchedTopics.length > 0) - Number(a.matchedTopics.length > 0) || b.viralScore - a.viralScore);
  return {
    run,
    channel: channel ?? null,
    candidates,
    selected: candidates.find((c) => c.id === run.selectedCandidateId) ?? null,
    drafts: draftRows.map((d) => ({
      draft: d.content as ContentDraft,
      versions: versions.filter((v) => v.draftId === d.id).map((v) => ({ version: v.version, reason: v.reason, feedback: v.feedback, at: v.createdAt.toISOString() })),
    })),
    video: job?.videoPath ? { src: mediaUrl(job.videoPath), thumbnail: job.thumbnailPath ? mediaUrl(job.thumbnailPath) : null } : null,
    upload: (upload?.result as UploadResult | null) ?? null,
    uploadedAt: upload?.updatedAt.toISOString() ?? null,
  };
}

export type RunView = NonNullable<Awaited<ReturnType<typeof getRunView>>>;

export async function inboxRuns() {
  return db
    .select({ id: runs.id, status: runs.status, createdAt: runs.createdAt, error: runs.error, title: trendCandidates.title })
    .from(runs)
    .leftJoin(trendCandidates, and(eq(trendCandidates.runId, runs.id), eq(trendCandidates.id, runs.selectedCandidateId)))
    .orderBy(desc(runs.createdAt))
    .limit(50);
}
