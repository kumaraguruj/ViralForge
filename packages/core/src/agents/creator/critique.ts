import type { LlmPort } from "../../llm/port";
import { DraftScores, type Beat } from "../../schemas";
import { ngramOverlap } from "../../text";

export const ORIGINALITY_MAX_OVERLAP = 0.1;
export const SCORE_THRESHOLD = 6;
export const POLICY_RISK_MAX = 4;

const SYSTEM = `You are a tough comedy editor for YouTube Shorts. Score the draft 0–10 on:
hook (stops the scroll in 1.5s), jokeDensity (laughs per 10 seconds), clarity (a first-time viewer follows it),
originality (fresh angle, not a retelling of the source), policyRisk (0 = safe, 10 = likely to offend or breach policy).`;

export function scriptText(script: readonly Pick<Beat, "voiceLine" | "onScreenText">[]): string {
  return script.map((b) => `${b.voiceLine} ${b.onScreenText}`).join(" ");
}

/** LLM scores, with originality forced to 0 when the script's grapheme 4-gram overlap with the source is ≥ 10 %. */
export async function critique(
  llm: LlmPort,
  draft: { hook: string; title: string; script: readonly Pick<Beat, "voiceLine" | "onScreenText">[] },
  sourceText: string,
): Promise<DraftScores> {
  const { value } = await llm.structured({
    system: SYSTEM,
    user: `Hook: ${draft.hook}\nTitle: ${draft.title}\nScript:\n${draft.script.map((b, i) => `${i + 1}. ${b.voiceLine}`).join("\n")}`,
    schema: DraftScores,
    toolName: "critique_draft",
    maxTokens: 400,
  });
  const overlap = ngramOverlap(scriptText(draft.script), sourceText);
  return overlap < ORIGINALITY_MAX_OVERLAP ? value : { ...value, originality: 0 };
}

/** Names of scores that fail the gate, e.g. ["hook 3"]. */
export function failingScores(s: DraftScores): string[] {
  const fails: string[] = [];
  for (const key of ["hook", "jokeDensity", "clarity", "originality"] as const) {
    if (s[key] < SCORE_THRESHOLD) fails.push(`${key} ${s[key]}`);
  }
  if (s.policyRisk > POLICY_RISK_MAX) fails.push(`policyRisk ${s.policyRisk}`);
  return fails;
}
