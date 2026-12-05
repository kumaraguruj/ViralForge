import { describe, expect, it, vi } from "vitest";
import type { ChannelRow } from "@viralforge/db";
import { fakePort, ctx } from "../../composio/__tests__/helpers";
import type { LlmPort } from "../../llm/port";
import { normalizeYouTube } from "../normalize/youtube";
import { runScout } from "../scout";
import fixture from "./__fixtures__/yt-most-popular-IN.json" with { type: "json" };

const channel = {
  id: "00000000-0000-0000-0000-000000000001",
  regionCode: "IN",
  bannedTopics: ["religion", "communal", "politics", "tragedy", "death", "minors", "medical"],
} as ChannelRow;

const safeLlm: LlmPort = {
  structured: vi.fn(async () => ({ value: { safe: true, flags: [] }, inputTokens: 0, outputTokens: 0, costUsd: 0 })) as LlmPort["structured"],
};

function deps() {
  const composio = fakePort({ execute: vi.fn(async () => ({ ok: true as const, data: fixture })) });
  return { composio, llm: safeLlm, now: () => new Date("2026-12-03T12:00:00Z") };
}

describe("runScout", () => {
  it("returns the top 10 safe candidates sorted by viral score", async () => {
    const d = deps();
    const out = await runScout(d, { channel, ctx });
    expect(out).toHaveLength(10);
    expect(out.map((c) => c.title)).not.toContain("Celebrity funeral draws huge crowds");
    const scores = out.map((c) => c.viralScore);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    for (const c of out) expect(c.sourceUrl).toMatch(/^https:\/\/www\.youtube\.com\/watch\?v=/);
  });

  it("asks YouTube for the channel's region, 50 results, snippet + statistics", async () => {
    const d = deps();
    await runScout(d, { channel, ctx, topN: 3 });
    expect(d.composio.execute).toHaveBeenCalledWith(
      "YOUTUBE_LIST_MOST_POPULAR_VIDEOS",
      { regionCode: "IN", maxResults: 50, part: "snippet,statistics" },
      ctx,
    );
  });
});

describe("runScout progress", () => {
  it("reports the fetch and each screening step", async () => {
    const onProgress = vi.fn();
    const d = { ...deps(), onProgress };
    const out = await runScout(d, { channel, ctx, topN: 3 });
    expect(onProgress.mock.calls[0]?.[0]).toEqual({ kind: "fetched", total: 12 });
    const screened = onProgress.mock.calls.map((c) => c[0]).filter((e) => e.kind === "screened");
    expect(screened.at(-1)).toMatchObject({ safe: out.length });
    expect(screened.length).toBeGreaterThanOrEqual(3);
    expect(screened[0]).toMatchObject({ done: 1, total: 12 });
  });
});

describe("normalizeYouTube", () => {
  it("converts string statistics to numbers and marks fact check unchecked", () => {
    const c = normalizeYouTube(fixture.items[0]!, new Date("2026-12-03T12:00:00Z"));
    expect(c).toMatchObject({
      id: "youtube:vid00",
      source: "youtube",
      metrics: { views: 100000, likes: 2000, comments: 100 },
      crossSourceCount: 1,
      factCheck: { status: "unchecked", evidenceUrls: [] },
    });
  });

  it("treats hidden like counts as missing rather than failing", () => {
    const item = { ...fixture.items[0]!, statistics: { viewCount: "10" } };
    expect(normalizeYouTube(item, new Date()).metrics).toEqual({ views: 10 });
  });
});

describe("runScout with channel topics", () => {
  // Pretend the LLM tags every third trend as being about cricket.
  function topicLlm() {
    let i = 0;
    return {
      structured: vi.fn(async () => ({ value: { safe: true, flags: [], topics: i++ % 3 === 0 ? ["cricket"] : [] }, inputTokens: 0, outputTokens: 0, costUsd: 0 })),
    } as unknown as LlmPort;
  }

  it("prefer: puts on-topic trends first, then fills with the rest", async () => {
    const out = await runScout({ ...deps(), llm: topicLlm() }, { channel: { ...channel, nicheKeywords: ["cricket"], topicsOnly: false }, ctx, topN: 6 });
    expect(out).toHaveLength(6);
    const firstOff = out.findIndex((c) => c.matchedTopics.length === 0);
    expect(firstOff).toBeGreaterThan(0);
    expect(out.slice(firstOff).every((c) => c.matchedTopics.length === 0)).toBe(true);
    expect(out[0]!.matchedTopics).toEqual(["cricket"]);
  });

  it("only: keeps on-topic trends and nothing else", async () => {
    const out = await runScout({ ...deps(), llm: topicLlm() }, { channel: { ...channel, nicheKeywords: ["cricket"], topicsOnly: true }, ctx, topN: 10 });
    expect(out.length).toBe(4);
    expect(out.every((c) => c.matchedTopics.includes("cricket"))).toBe(true);
  });

  it("without topics, behaves as before", async () => {
    const out = await runScout(deps(), { channel: { ...channel, nicheKeywords: [], topicsOnly: true }, ctx });
    expect(out).toHaveLength(10);
    expect(out.every((c) => c.matchedTopics.length === 0)).toBe(true);
  });
});
