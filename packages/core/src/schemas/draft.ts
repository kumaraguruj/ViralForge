import { z } from "zod";

export const Language = z.enum(["ta", "en"]);
export type Language = z.infer<typeof Language>;

export const TonePreset = z.enum(["sarcastic", "deadpan", "roast", "observational", "desi-relatable", "mock-documentary"]);
export type TonePreset = z.infer<typeof TonePreset>;

export const Beat = z.object({
  t: z.number().nonnegative(),
  voiceLine: z.string().min(1),
  onScreenText: z.string(),
  visualPrompt: z.string(),
  punchline: z.boolean().optional(),
});
export type Beat = z.infer<typeof Beat>;

const score = z.number().min(0).max(10);
export const DraftScores = z.object({
  hook: score,
  jokeDensity: score,
  clarity: score,
  originality: score,
  policyRisk: score,
});
export type DraftScores = z.infer<typeof DraftScores>;

const wordCount = (s: string): number => s.trim().split(/\s+/u).filter(Boolean).length;

export const ContentDraft = z.object({
  id: z.string().min(1),
  angle: z.string().min(1),
  tone: TonePreset,
  hook: z.string().min(1).refine((s) => wordCount(s) <= 8, { message: "hook must be at most 8 words" }),
  script: z.array(Beat).min(1),
  punchlineCount: z.number().int().nonnegative(),
  title: z.string().min(1).max(60),
  description: z.string(),
  hashtags: z.array(z.string()),
  tags: z.array(z.string()),
  thumbnailText: z.string().min(1),
  estDurationSec: z.number().positive(),
  language: Language,
  sourceAttribution: z.url(),
  originalityScore: score,
  scores: DraftScores,
  riskNotes: z.array(z.string()),
});
export type ContentDraft = z.infer<typeof ContentDraft>;
