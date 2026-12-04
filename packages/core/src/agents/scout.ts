import type { ChannelRow } from "@viralforge/db";
import type { ComposioPort, ToolCtx, RunToolDeps } from "../composio";
import { runTool, SLUGS } from "../composio";
import type { LlmPort } from "../llm/port";
import { classifySafety } from "../safety";
import type { TrendCandidate } from "../schemas";
import { MostPopularResponse, normalizeYouTube } from "./normalize/youtube";

export type ScoutProgress = { kind: "fetched"; total: number } | { kind: "screened"; done: number; total: number; safe: number; title: string; verdict: "safe" | "dropped" };
export type ScoutDeps = { composio: ComposioPort; llm: LlmPort; now: () => Date; toolDeps?: RunToolDeps; onProgress?: (p: ScoutProgress) => void | Promise<void> };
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
  await deps.onProgress?.({ kind: "fetched", total: ranked.length });

  const safe: TrendCandidate[] = [];
  for (const [i, candidate] of ranked.entries()) {
    if (safe.length >= topN) break;
    const verdict = await classifySafety(deps.llm, candidate, input.channel.bannedTopics);
    if (verdict.safe) safe.push(candidate);
    await deps.onProgress?.({ kind: "screened", done: i + 1, total: ranked.length, safe: safe.length, title: candidate.title, verdict: verdict.safe ? "safe" : "dropped" });
  }
  return safe;
}
