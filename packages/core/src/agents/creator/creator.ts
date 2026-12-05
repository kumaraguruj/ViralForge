import { randomUUID } from "node:crypto";
import type { ChannelRow } from "@viralforge/db";
import { z } from "zod";
import type { LlmPort } from "../../llm/port";
import { Beat, ContentDraft, TonePreset, type Language, type TrendCandidate } from "../../schemas";
import { renderCta } from "../../text/cta";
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

/** A draft as the Writer hands it back: complete except for the Critic's scores. */
export type WrittenDraft = Omit<ContentDraft, "scores" | "originalityScore">;
export type WriterDeps = { llm: LlmPort; newId?: () => string };
type WriterChannel = Pick<ChannelRow, "language" | "tonePresets" | "allowTanglish"> & Partial<Pick<ChannelRow, "displayName" | "closingCta">>;

/** The channel's sign-off for this channel, or "" when it has none. */
const ctaFor = (channel: WriterChannel) => renderCta(channel.closingCta ?? "", channel.displayName ?? "");

const wordCount = (s: string) => s.trim().split(/\s+/u).filter(Boolean).length;

function tonesFor(channel: WriterChannel): TonePreset[] {
  const valid = channel.tonePresets.filter((t): t is TonePreset => TonePreset.safeParse(t).success);
  const pool = valid.length > 0 ? valid : (["sarcastic"] as TonePreset[]);
  return [0, 1, 2].map((i) => pool[i % pool.length]!);
}

function finalize(gen: GeneratedDraft, meta: { id: string; tone: TonePreset; language: Language; sourceUrl: string; cta: string }): WrittenDraft {
  const rate = WORDS_PER_SEC[meta.language];
  let elapsed = 0;
  // The sign-off is added in code, not by the model, so every Short ends with exactly the channel's words.
  const beats = meta.cta ? [...gen.script, { voiceLine: meta.cta, onScreenText: meta.cta, visualPrompt: "End card: channel name with a subscribe prompt", punchline: false }] : gen.script;
  const script = beats.map((b) => {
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

/** The Writer: three drafts with clearly different comedic angles. It doesn't score or judge them. */
export async function writeDrafts(deps: WriterDeps, input: { candidate: TrendCandidate; channel: WriterChannel; feedback: string | null }): Promise<WrittenDraft[]> {
  const newId = deps.newId ?? randomUUID;
  const language = input.channel.language as Language;
  const tones = tonesFor(input.channel);
  const { value } = await deps.llm.structured({
    system: creatorSystemPrompt(input.channel),
    user: [topicBlock(input.candidate), "Write THREE drafts, each with a clearly different comedic angle:", toneLines(tones), input.feedback ? `Editor feedback to apply: ${input.feedback}` : ""]
      .filter(Boolean)
      .join("\n\n"),
    schema: ThreeDrafts,
    toolName: "write_drafts",
    maxTokens: 8000,
  });
  return value.drafts.map((gen, i) => finalize(gen, { id: newId(), tone: tones[i]!, language, sourceUrl: input.candidate.sourceUrl, cta: ctaFor(input.channel) }));
}

/** The Writer, on one draft: a new version that keeps the draft's id and tone, following the Director's instruction. */
export async function rewriteDraft(
  deps: Pick<WriterDeps, "llm">,
  input: { candidate: TrendCandidate; channel: WriterChannel; previous: ContentDraft; instruction: string },
): Promise<WrittenDraft> {
  const { previous } = input;
  const prev = previous.hook ? `Previous version to improve on (hook: "${previous.hook}", title: "${previous.title}").` : "";
  const { value } = await deps.llm.structured({
    system: creatorSystemPrompt(input.channel),
    user: [topicBlock(input.candidate), `Write ONE draft. Tone — ${toneLines([previous.tone]).replace(/^Draft 1: /, "")}`, prev, input.instruction].filter(Boolean).join("\n\n"),
    schema: GeneratedDraft,
    toolName: "write_draft",
    maxTokens: 3000,
  });
  return finalize(value, { id: previous.id, tone: previous.tone, language: input.channel.language as Language, sourceUrl: input.candidate.sourceUrl, cta: ctaFor(input.channel) });
}

/** The Critic: scores one draft and names what missed the bar. It never rewrites; the Director decides what happens next. */
export async function scoreDraft(llm: LlmPort, draft: WrittenDraft, candidate: Pick<TrendCandidate, "title" | "summary">): Promise<{ draft: ContentDraft; fails: string[] }> {
  const scores = await critique(llm, draft, `${candidate.title} ${candidate.summary}`);
  const fails = failingScores(scores);
  const riskNotes = fails.length > 0 ? [...draft.riskNotes, `Below threshold: ${fails.join(", ")}`] : draft.riskNotes;
  return { draft: ContentDraft.parse({ ...draft, riskNotes, scores, originalityScore: scores.originality }), fails };
}
