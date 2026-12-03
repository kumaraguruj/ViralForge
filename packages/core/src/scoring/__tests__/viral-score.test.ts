import { describe, expect, it } from "vitest";
import { DEFAULT_WEIGHTS, scoreCandidate } from "../index";

const now = new Date("2026-12-03T12:00:00Z");

describe("scoreCandidate", () => {
  it("matches the documented formula on a 2-hour-old video", () => {
    const r = scoreCandidate(
      { metrics: { views: 100_000, likes: 5_000, comments: 1_000 }, publishedAt: new Date("2026-12-03T10:00:00Z"), crossSourceCount: 1 },
      now,
    );
    expect(r.velocity).toBeCloseTo(3.4773, 3);
    expect(r.engagementRate).toBeCloseTo(0.06, 5);
    expect(r.recencyDecay).toBeCloseTo(0.8909, 3);
    expect(r.viralScore).toBeCloseTo(3.632, 2);
  });

  it("scores zero for a story with no engagement", () => {
    expect(scoreCandidate({ metrics: {}, publishedAt: now, crossSourceCount: 1 }, now).viralScore).toBe(0);
  });

  it("clamps future timestamps to one minute instead of dividing by zero or negative", () => {
    const r = scoreCandidate({ metrics: { views: 0, likes: 1 }, publishedAt: new Date(now.getTime() + 60_000), crossSourceCount: 1 }, now);
    expect(r.velocity).toBeGreaterThan(0);
    expect(Number.isFinite(r.viralScore)).toBe(true);
  });

  it("uses upvote ratio as engagement rate when there are no views", () => {
    const r = scoreCandidate({ metrics: { upvotes: 900 }, upvoteRatio: 0.93, publishedAt: now, crossSourceCount: 1 }, now);
    expect(r.engagementRate).toBe(0.93);
  });

  it("adds crossSourceBoost per extra independent source", () => {
    const base = { metrics: { views: 1000, likes: 10 }, publishedAt: now };
    const one = scoreCandidate({ ...base, crossSourceCount: 1 }, now).viralScore;
    const three = scoreCandidate({ ...base, crossSourceCount: 3 }, now).viralScore;
    expect(three - one).toBeCloseTo(2 * DEFAULT_WEIGHTS.crossSourceBoost, 1);
  });

  it("halves the score at one half-life", () => {
    const w = { ...DEFAULT_WEIGHTS, halfLifeHours: 2 };
    const r = scoreCandidate({ metrics: { views: 1, likes: 1 }, publishedAt: new Date("2026-12-03T10:00:00Z"), crossSourceCount: 1 }, now, w);
    expect(r.recencyDecay).toBeCloseTo(0.5, 6);
  });
});
