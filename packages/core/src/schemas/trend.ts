import { z } from "zod";

export const TrendSource = z.enum(["youtube", "reddit", "web", "x", "google_trends", "hackernews"]);
export type TrendSource = z.infer<typeof TrendSource>;

export const TrendMetrics = z.object({
  views: z.number().nonnegative().optional(),
  likes: z.number().nonnegative().optional(),
  comments: z.number().nonnegative().optional(),
  upvotes: z.number().nonnegative().optional(),
  shares: z.number().nonnegative().optional(),
});
export type TrendMetrics = z.infer<typeof TrendMetrics>;

export const FactCheck = z.object({
  status: z.enum(["verified", "unverified", "unchecked"]),
  evidenceUrls: z.array(z.url()),
});

export const TrendCandidate = z.object({
  id: z.string().min(1),
  source: TrendSource,
  sourceUrl: z.url(),
  title: z.string().min(1),
  summary: z.string(),
  publishedAt: z.iso.datetime({ offset: true }),
  metrics: TrendMetrics,
  velocity: z.number(),
  engagementRate: z.number(),
  crossSourceCount: z.number().int().min(1),
  viralScore: z.number(),
  safetyFlags: z.array(z.string()),
  factCheck: FactCheck,
  /** Which of the channel's topics this trend is about (empty when the channel has none or it matches none). */
  matchedTopics: z.array(z.string()).default([]),
});
export type TrendCandidate = z.infer<typeof TrendCandidate>;
