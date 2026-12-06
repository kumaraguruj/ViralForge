import { z } from "zod";
import type { LlmPort } from "../llm/port";
import type { TrendCandidate } from "../schemas";
import { keywordFlags } from "./keywords";

export type SafetyResult = { safe: boolean; flags: string[]; topics: string[] };

const LlmSafety = z.object({ safe: z.boolean(), flags: z.array(z.string()), topics: z.array(z.string()).default([]) });

const SYSTEM = `You screen trending topics for a comedy/sarcasm YouTube Shorts channel.
A topic is unsafe if joking about it would touch any of the banned categories the user lists.
Be strict: when a topic plausibly involves a banned category, mark it unsafe and list the categories.
When the user lists channel topics, also return in "topics" each listed topic this trend is clearly about,
spelled exactly as listed. Return an empty list when it is about none of them.`;

/**
 * Keyword pre-filter short-circuits to unsafe; otherwise one LLM call classifies against the channel's banned
 * list and, in the same call, says which of the channel's topics the trend is about.
 */
export async function classifySafety(
  llm: LlmPort,
  candidate: Pick<TrendCandidate, "title" | "summary">,
  banned: readonly string[],
  topics: readonly string[] = [],
): Promise<SafetyResult> {
  const text = `${candidate.title}\n${candidate.summary}`;
  const kw = keywordFlags(text, banned);
  if (kw.length > 0) return { safe: false, flags: kw, topics: [] };

  const { value } = await llm.structured({
    system: SYSTEM,
    user: [`Banned categories: ${banned.join(", ")}`, topics.length ? `Channel topics: ${topics.join(", ")}` : "", `Topic title: ${candidate.title}\nTopic summary: ${candidate.summary}`]
      .filter(Boolean)
      .join("\n\n"),
    schema: LlmSafety,
    toolName: "safety_verdict",
    maxTokens: 300,
  });
  const flags = value.flags.filter((f) => banned.includes(f));
  const byKey = new Map(topics.map((t) => [t.toLowerCase(), t]));
  const matched = [...new Set((value.topics ?? []).map((t) => byKey.get(t.trim().toLowerCase())).filter((t): t is string => !!t))];
  return { safe: flags.length === 0 && value.safe, flags, topics: matched };
}
