import type { TrendMetrics } from "../schemas";
import { DEFAULT_WEIGHTS, type ScoringWeights } from "./weights";

export type ScoreInput = { metrics: TrendMetrics; publishedAt: Date; crossSourceCount: number; upvoteRatio?: number };
export type ScoreBreakdown = { velocity: number; engagementRate: number; recencyDecay: number; viralScore: number };

/**
 * Viral score.
 *
 *   hours          = max(1/60, (now - publishedAt) / 3_600_000)
 *   engagement     = likes + comments + upvotes + shares          (missing = 0)
 *   velocity       = log10(1 + engagement / hours)
 *   engagementRate = views > 0 ? (likes + comments) / views : (upvoteRatio ?? 0)
 *   recencyDecay   = 0.5 ** (hours / halfLifeHours)
 *   viralScore     = (w.velocity * velocity
 *                     + w.engagement * engagementRate * 10
 *                     + w.crossSourceBoost * (crossSourceCount - 1)) * recencyDecay
 *
 * engagementRate is scaled ×10 so a strong 5–10 % rate weighs about as much as one order of magnitude of velocity.
 */
export function scoreCandidate(input: ScoreInput, now: Date, w: ScoringWeights = DEFAULT_WEIGHTS): ScoreBreakdown {
  const { views = 0, likes = 0, comments = 0, upvotes = 0, shares = 0 } = input.metrics;
  const hours = Math.max(1 / 60, (now.getTime() - input.publishedAt.getTime()) / 3_600_000);
  const engagement = likes + comments + upvotes + shares;
  const velocity = Math.log10(1 + engagement / hours);
  const engagementRate = views > 0 ? (likes + comments) / views : (input.upvoteRatio ?? 0);
  const recencyDecay = 0.5 ** (hours / w.halfLifeHours);
  const viralScore =
    (w.velocity * velocity + w.engagement * engagementRate * 10 + w.crossSourceBoost * (input.crossSourceCount - 1)) * recencyDecay;
  return { velocity, engagementRate, recencyDecay, viralScore };
}
