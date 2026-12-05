import { MAX_CTA_CHARS, renderCta } from "@viralforge/core/text/cta";
import { z } from "zod";

export { renderCta };

const list = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const Fields = z.object({
  handle: z
    .string()
    .trim()
    .transform((h) => (h.startsWith("@") ? h : `@${h}`))
    .pipe(z.string().regex(/^@[A-Za-z0-9._-]{3,30}$/, "Handle must be @ plus 3–30 letters, numbers, dots, dashes or underscores")),
  displayName: z.string().trim().min(1, "Channel name is required").max(60),
  composioConnectedAccountId: z.string().trim(),
  voiceId: z.string().trim(),
  regionCode: z.string().trim().length(2, "Region must be a two-letter code").toUpperCase(),
  language: z.enum(["ta", "en"]),
  closingCta: z.string().trim().max(MAX_CTA_CHARS, `Closing call to action must be ${MAX_CTA_CHARS} characters or fewer`).default(""),
  topicsMode: z.enum(["prefer", "only"]).default("prefer"),
});

export type ChannelSettings = {
  handle: string;
  displayName: string;
  composioConnectedAccountId: string | null;
  voiceId: string | null;
  regionCode: string;
  language: "ta" | "en";
  nicheKeywords: string[];
  bannedTopics: string[];
  tonePresets: string[];
  allowTanglish: boolean;
  closingCta: string;
  topicsOnly: boolean;
};

/** Validates the Channels form. Messages name the field in plain words so they can go straight into a toast. */
export function parseChannelForm(form: FormData): { ok: true; data: ChannelSettings } | { ok: false; message: string } {
  const parsed = Fields.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: parsed.error.issues.map((i) => i.message).join("; ") };
  const d = parsed.data;
  const tonePresets = form.getAll("tonePresets").map(String);
  if (tonePresets.length === 0) return { ok: false, message: "Pick at least one tone" };
  const nicheKeywords = list(form.get("nicheKeywords"));
  if (d.topicsMode === "only" && nicheKeywords.length === 0) return { ok: false, message: "Add at least one topic, or switch to preferring topics" };
  return {
    ok: true,
    data: {
      handle: d.handle,
      displayName: d.displayName,
      composioConnectedAccountId: d.composioConnectedAccountId || null,
      voiceId: d.voiceId || null,
      regionCode: d.regionCode,
      language: d.language,
      nicheKeywords,
      bannedTopics: list(form.get("bannedTopics")),
      tonePresets,
      allowTanglish: form.get("allowTanglish") === "on",
      closingCta: d.closingCta,
      topicsOnly: d.topicsMode === "only",
    },
  };
}
