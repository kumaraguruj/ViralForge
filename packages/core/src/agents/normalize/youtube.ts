import { z } from "zod";
import type { TrendCandidate, TrendMetrics } from "../../schemas";
import { scoreCandidate } from "../../scoring";

const numeric = z.string().regex(/^\d+$/).transform(Number).optional();

export const YouTubeVideoItem = z.object({
  id: z.string(),
  snippet: z.object({ title: z.string(), description: z.string().default(""), publishedAt: z.string() }),
  statistics: z.object({ viewCount: numeric, likeCount: numeric, commentCount: numeric }).default({}),
});
export type YouTubeVideoItem = z.input<typeof YouTubeVideoItem>;

export const MostPopularResponse = z.object({ items: z.array(z.unknown()).default([]) });

const SUMMARY_CHARS = 400;

/** A YouTube video as topic inspiration only: title, trimmed description, public stats. Never the media. */
export function normalizeYouTube(raw: unknown, now: Date): TrendCandidate {
  const item = YouTubeVideoItem.parse(raw);
  const metrics: TrendMetrics = {};
  if (item.statistics.viewCount !== undefined) metrics.views = item.statistics.viewCount;
  if (item.statistics.likeCount !== undefined) metrics.likes = item.statistics.likeCount;
  if (item.statistics.commentCount !== undefined) metrics.comments = item.statistics.commentCount;
  const publishedAt = new Date(item.snippet.publishedAt);
  const score = scoreCandidate({ metrics, publishedAt, crossSourceCount: 1 }, now);
  return {
    id: `youtube:${item.id}`,
    source: "youtube",
    sourceUrl: `https://www.youtube.com/watch?v=${item.id}`,
    title: item.snippet.title,
    summary: item.snippet.description.slice(0, SUMMARY_CHARS),
    publishedAt: publishedAt.toISOString(),
    metrics,
    velocity: score.velocity,
    engagementRate: score.engagementRate,
    crossSourceCount: 1,
    viralScore: score.viralScore,
    safetyFlags: [],
    factCheck: { status: "unchecked", evidenceUrls: [] },
    matchedTopics: [],
  };
}
