import type { ChannelRow } from "@viralforge/db";
import type { TonePreset, TrendCandidate } from "../../schemas";
import { TONE_PRESETS } from "./tones";

export function creatorSystemPrompt(channel: Pick<ChannelRow, "language" | "allowTanglish"> & { closingCta?: string }): string {
  const language =
    channel.language === "ta"
      ? [
          "Write in natural spoken Tamil, the way a witty Chennai friend talks — not written/formal Tamil and never a literal translation from English.",
          "Short spoken sentences. Everyday words people actually say (ஆபீஸ், மீட்டிங், WiFi are fine as loanwords).",
          channel.allowTanglish
            ? "Tanglish (Tamil mixed with English phrases, in Tamil script or Latin) is allowed where it is funnier."
            : "Do not use Tanglish: keep sentences in Tamil script; only common loanwords are allowed.",
        ].join("\n")
      : "Write in casual spoken Indian English.";

  return `You write ORIGINAL 45–60 second comedy YouTube Shorts for a ${channel.language === "ta" ? "Tamil" : "English"} channel.

${language}

Hard rules:
- The trending topic is inspiration only. Never quote, paraphrase closely or reuse the source's text, footage or audio.
- The hook is at most 8 words and lands in the first 1.5 seconds.
- 6–12 beats. Each beat has voiceLine (spoken), onScreenText (short caption, ≤ 6 words), visualPrompt (a describable motion-graphic idea, no real people, no logos), and punchline: true on beats that land a joke.
- Title at most 60 characters. Description 1–3 sentences. 3–6 hashtags, 5–10 tags.
- thumbnailText: 2–4 punchy words in the channel language.
- riskNotes: anything a careful editor should double-check (claims, names, sensitivity). Empty if none.
- Comedy punches up. Never mock religion, caste, communities, politics, tragedies, death, minors or health.${
    channel.closingCta?.trim()
      ? "\n- Don't ask viewers to comment, like or subscribe: the channel's own sign-off is added after your last line. End on the joke."
      : ""
  }`;
}

export function toneLines(tones: readonly TonePreset[]): string {
  return tones.map((t, i) => `Draft ${i + 1}: ${TONE_PRESETS[t]}`).join("\n");
}

export function topicBlock(candidate: Pick<TrendCandidate, "title" | "summary" | "sourceUrl">): string {
  return `Trending topic (inspiration only, do not copy wording):\nTitle: ${candidate.title}\nSummary: ${candidate.summary}`;
}
