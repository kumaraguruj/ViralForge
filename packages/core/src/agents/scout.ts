import type { ChannelRow } from "@viralforge/db";
import type { ComposioPort, ToolCtx, RunToolDeps } from "../composio";
import { runTool, SLUGS } from "../composio";
import type { LlmPort } from "../llm/port";
import { classifySafety } from "../safety";
import type { TrendCandidate } from "../schemas";
import { MostPopularResponse, normalizeYouTube } from "./normalize/youtube";

export type ScoutDeps = { composio: ComposioPort; llm: LlmPort; now: () => Date; toolDeps?: RunToolDeps };
export type ScoutInput = { channel: Pick<ChannelRow, "regionCode" | "bannedTopics">; ctx: ToolCtx; topN?: number };

/**
 * Slice-1 scout: YouTube most-popular for the channel's region, scored, then screened for safety in score order
 * until topN safe candidates are found (so the LLM screens only what could be shown).
 */
export async function runScout(deps: ScoutDeps, input: ScoutInput): Promise<TrendCandidate[]> {
  const topN = input.topN ?? 10;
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

  const safe: TrendCandidate[] = [];
  for (const candidate of ranked) {
    if (safe.length >= topN) break;
    const verdict = await classifySafety(deps.llm, candidate, input.channel.bannedTopics);
    if (verdict.safe) safe.push(candidate);
  }
  return safe;
}
