import type { ChannelRow } from "@viralforge/db";
import type { ComposioPort, ToolCtx, RunToolDeps } from "../composio";
import { runTool, SLUGS } from "../composio";
import type { LlmPort } from "../llm/port";
import { classifySafety } from "../safety";
import type { TrendCandidate } from "../schemas";
import { MostPopularResponse, normalizeYouTube } from "./normalize/youtube";

export type ScoutProgress = { kind: "fetched"; total: number } | { kind: "screened"; done: number; total: number; safe: number; title: string; verdict: "safe" | "dropped" };
export type ScoutDeps = { composio: ComposioPort; llm: LlmPort; now: () => Date; toolDeps?: RunToolDeps; onProgress?: (p: ScoutProgress) => void | Promise<void> };
export type ScoutInput = { channel: Pick<ChannelRow, "regionCode" | "bannedTopics"> & Partial<Pick<ChannelRow, "nicheKeywords" | "topicsOnly">>; ctx: ToolCtx; topN?: number };

/**
 * Scout: YouTube most-popular for the channel's region, scored, then screened in score order. Each screen is one
 * LLM call that judges safety and which of the channel's topics the trend is about. With topics, it "prefers"
 * them (on-topic first, others fill the list) or keeps "only" them; without topics it stops at topN safe trends.
 */
export async function runScout(deps: ScoutDeps, input: ScoutInput): Promise<TrendCandidate[]> {
  const topN = input.topN ?? 10;
  const topics = input.channel.nicheKeywords ?? [];
  const only = topics.length > 0 && !!input.channel.topicsOnly;
  const res = await runTool(
    deps.composio,
    SLUGS.ytMostPopular,
    { regionCode: input.channel.regionCode, maxResults: 50, part: "snippet,statistics" },
    input.ctx,
    MostPopularResponse,
    deps.toolDeps,
  );
  const now = deps.now();
  const ranked = res.items.map((item) => normalizeYouTube(item, now)).sort((a, b) => b.viralScore - a.viralScore);
  await deps.onProgress?.({ kind: "fetched", total: ranked.length });

  const onTopic: TrendCandidate[] = [];
  const offTopic: TrendCandidate[] = [];
  const enough = () => (topics.length === 0 ? offTopic.length >= topN : onTopic.length >= topN);
  for (const [i, candidate] of ranked.entries()) {
    if (enough()) break;
    const verdict = await classifySafety(deps.llm, candidate, input.channel.bannedTopics, topics);
    const kept = verdict.safe && (!only || verdict.topics.length > 0);
    if (kept) (verdict.topics.length > 0 ? onTopic : offTopic).push({ ...candidate, matchedTopics: verdict.topics });
    await deps.onProgress?.({
      kind: "screened",
      done: i + 1,
      total: ranked.length,
      safe: onTopic.length + offTopic.length,
      title: candidate.title,
      verdict: kept ? "safe" : "dropped",
    });
  }
  return [...onTopic, ...(only ? [] : offTopic)].slice(0, topN);
}
