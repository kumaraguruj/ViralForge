import { randomUUID } from "node:crypto";
import type { ChannelRow } from "@viralforge/db";
import { z } from "zod";
import type { LlmPort } from "../../llm/port";
import { Beat, ContentDraft, TonePreset, type DraftScores, type Language, type TrendCandidate } from "../../schemas";
import { critique, failingScores } from "./critique";
import { creatorSystemPrompt, toneLines, topicBlock } from "./prompts";

/** What the LLM writes; ids, tone, timing, language, attribution and scores are filled in by code. */
export const GeneratedDraft = z.object({
  angle: z.string().min(1),
  hook: z.string().min(1),
  script: z.array(Beat.omit({ t: true })).min(1),
  title: z.string().min(1).max(60),
  description: z.string(),
  hashtags: z.array(z.string()),
  tags: z.array(z.string()),
  thumbnailText: z.string().min(1),
  riskNotes: z.array(z.string()),
});
export type GeneratedDraft = z.infer<typeof GeneratedDraft>;

const ThreeDrafts = z.object({ drafts: z.array(GeneratedDraft).length(3) });

export const WORDS_PER_SEC: Record<Language, number> = { ta: 2.4, en: 2.7 };

export type CreatorEvent =
  | { type: "critique"; index: number; scores: DraftScores }
  | { type: "regenerating"; index: number; reasons: string[] };
export type CreatorDeps = { llm: LlmPort; newId?: () => string; onEvent?: (e: CreatorEvent) => void | Promise<void> };
export type CreatorInput = {
  candidate: TrendCandidate;
  channel: Pick<ChannelRow, "language" | "tonePresets" | "allowTanglish">;
  feedback?: string;
  only?: { draftId: string; previous: ContentDraft };
};

const wordCount = (s: string) => s.trim().split(/\s+/u).filter(Boolean).length;

function tonesFor(channel: CreatorInput["channel"]): TonePreset[] {
  const valid = channel.tonePresets.filter((t): t is TonePreset => TonePreset.safeParse(t).success);
  const pool = valid.length > 0 ? valid : (["sarcastic"] as TonePreset[]);
  return [0, 1, 2].map((i) => pool[i % pool.length]!);
}

function finalize(gen: GeneratedDraft, meta: { id: string; tone: TonePreset; language: Language; sourceUrl: string }): Omit<ContentDraft, "scores" | "originalityScore"> {
  const rate = WORDS_PER_SEC[meta.language];
  let elapsed = 0;
  const script = gen.script.map((b) => {
    const beat = { ...b, t: elapsed };
    elapsed += wordCount(b.voiceLine) / rate;
    return beat;
  });
  return {
    id: meta.id,
    angle: gen.angle,
    tone: meta.tone,
    hook: gen.hook,
    script,
    punchlineCount: gen.script.filter((b) => b.punchline).length,
    title: gen.title,
    description: gen.description,
    hashtags: gen.hashtags,
    tags: gen.tags,
    thumbnailText: gen.thumbnailText,
    estDurationSec: elapsed,
    language: meta.language,
    sourceAttribution: meta.sourceUrl,
    riskNotes: gen.riskNotes,
  };
}

async function writeOne(llm: LlmPort, input: CreatorInput, tone: TonePreset, extra: string): Promise<GeneratedDraft> {
  const { value } = await llm.structured({
    system: creatorSystemPrompt(input.channel),
    user: [topicBlock(input.candidate), `Write ONE draft. Tone — ${toneLines([tone]).replace(/^Draft 1: /, "")}`, extra].filter(Boolean).join("\n\n"),
    schema: GeneratedDraft,
    toolName: "write_draft",
    maxTokens: 3000,
  });
  return value;
}

/** Scores a draft; if it fails the gate, regenerates it once and keeps the second attempt either way. */
async function critiqueAndMaybeRegenerate(
  deps: CreatorDeps,
  input: CreatorInput,
  gen: GeneratedDraft,
  meta: { id: string; tone: TonePreset; language: Language; sourceUrl: string },
  index: number,
): Promise<ContentDraft> {
  const sourceText = `${input.candidate.title} ${input.candidate.summary}`;
  let current = gen;
  let scores = await critique(deps.llm, current, sourceText);
  await deps.onEvent?.({ type: "critique", index, scores });
  let fails = failingScores(scores);
  if (fails.length > 0) {
    await deps.onEvent?.({ type: "regenerating", index, reasons: fails });
    current = await writeOne(
      deps.llm,
      input,
      meta.tone,
      `A previous attempt scored low on: ${fails.join(", ")}. Write a stronger, more original version with a new angle.`,
    );
    scores = await critique(deps.llm, current, sourceText);
    await deps.onEvent?.({ type: "critique", index, scores });
    fails = failingScores(scores);
  }
  const base = finalize(current, meta);
  const riskNotes = fails.length > 0 ? [...base.riskNotes, `Below threshold after one regeneration: ${fails.join(", ")}`] : base.riskNotes;
  return ContentDraft.parse({ ...base, riskNotes, scores, originalityScore: scores.originality });
}

/** Three distinct drafts (or one, for a targeted rewrite), each critiqued and regenerated once if weak. */
export async function generateDrafts(deps: CreatorDeps, input: CreatorInput): Promise<ContentDraft[]> {
  const newId = deps.newId ?? randomUUID;
  const language = input.channel.language as Language;
  const feedback = input.feedback ? `Editor feedback to apply: ${input.feedback}` : "";

  if (input.only) {
    const { previous, draftId } = input.only;
    const prev = previous.hook ? `Previous version to improve on (hook: "${previous.hook}", title: "${previous.title}").` : "";
    const gen = await writeOne(deps.llm, input, previous.tone, [prev, feedback].filter(Boolean).join("\n"));
    return [await critiqueAndMaybeRegenerate(deps, input, gen, { id: draftId, tone: previous.tone, language, sourceUrl: input.candidate.sourceUrl }, 0)];
  }

  const tones = tonesFor(input.channel);
  const { value } = await deps.llm.structured({
    system: creatorSystemPrompt(input.channel),
    user: [topicBlock(input.candidate), "Write THREE drafts, each with a clearly different comedic angle:", toneLines(tones), feedback]
      .filter(Boolean)
      .join("\n\n"),
    schema: ThreeDrafts,
    toolName: "write_drafts",
    maxTokens: 8000,
  });
  const out: ContentDraft[] = [];
  for (const [i, gen] of value.drafts.entries()) {
    out.push(await critiqueAndMaybeRegenerate(deps, input, gen, { id: newId(), tone: tones[i]!, language, sourceUrl: input.candidate.sourceUrl }, i));
  }
  return out;
}
