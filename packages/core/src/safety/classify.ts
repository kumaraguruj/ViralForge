import { z } from "zod";
import type { LlmPort } from "../llm/port";
import type { TrendCandidate } from "../schemas";
import { keywordFlags } from "./keywords";

export type SafetyResult = { safe: boolean; flags: string[] };

const LlmSafety = z.object({ safe: z.boolean(), flags: z.array(z.string()) });

const SYSTEM = `You screen trending topics for a Tamil comedy/sarcasm YouTube Shorts channel.
A topic is unsafe if joking about it would touch any of the banned categories the user lists.
Be strict: when a topic plausibly involves a banned category, mark it unsafe and list the categories.`;

/** Keyword pre-filter short-circuits to unsafe; otherwise an LLM classifies against the channel's banned list only. */
export async function classifySafety(
  llm: LlmPort,
  candidate: Pick<TrendCandidate, "title" | "summary">,
  banned: readonly string[],
): Promise<SafetyResult> {
  const text = `${candidate.title}\n${candidate.summary}`;
  const kw = keywordFlags(text, banned);
  if (kw.length > 0) return { safe: false, flags: kw };

  const { value } = await llm.structured({
    system: SYSTEM,
    user: `Banned categories: ${banned.join(", ")}\n\nTopic title: ${candidate.title}\nTopic summary: ${candidate.summary}`,
    schema: LlmSafety,
    toolName: "safety_verdict",
    maxTokens: 300,
  });
  const flags = value.flags.filter((f) => banned.includes(f));
  return { safe: flags.length === 0 && value.safe, flags };
}
