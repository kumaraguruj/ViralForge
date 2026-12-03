import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import type { ComposioPort, RunToolDeps, ToolCtx } from "../../composio";
import { runProxy } from "../../composio";
import type { WordTiming } from "../../text";
import { charsToWords } from "./alignment";

export { charsToWords } from "./alignment";

export const MAX_TTS_CHARS = 5000;
export const MAX_VOICEOVER_SEC = 60;

export class VoiceoverTooLongError extends Error {
  override readonly name = "VoiceoverTooLongError";
  constructor(readonly durationSec: number) {
    super(`Voiceover is ${durationSec.toFixed(1)}s; Shorts must be at most ${MAX_VOICEOVER_SEC}s`);
  }
}

const WithTimestamps = z.object({
  audio_base64: z.string().min(1),
  alignment: z.object({
    characters: z.array(z.string()),
    character_start_times_seconds: z.array(z.number()),
    character_end_times_seconds: z.array(z.number()),
  }),
});

export type SynthesizeDeps = { composio: ComposioPort; toolDeps?: RunToolDeps };
export type SynthesizeInput = { text: string; voiceId: string; ctx: ToolCtx; outPath: string };
export type Voiceover = { audioPath: string; words: WordTiming[]; durationSec: number };

/** ElevenLabs Multilingual v2 with character timestamps via COMPOSIO_PROXY_EXECUTE on the user's own ElevenLabs connection. */
export async function synthesize(deps: SynthesizeDeps, input: SynthesizeInput): Promise<Voiceover> {
  if (input.text.length > MAX_TTS_CHARS) {
    throw new Error(`Voiceover text is ${input.text.length} characters; ElevenLabs via Composio accepts at most ${MAX_TTS_CHARS}`);
  }
  const res = await runProxy(
    deps.composio,
    {
      endpoint: `/v1/text-to-speech/${encodeURIComponent(input.voiceId)}/with-timestamps`,
      method: "POST",
      body: { text: input.text, model_id: "eleven_multilingual_v2", output_format: "mp3_44100_128" },
    },
    input.ctx,
    WithTimestamps,
    deps.toolDeps,
  );
  const ends = res.alignment.character_end_times_seconds;
  const durationSec = ends.length > 0 ? Math.max(...ends) : 0;
  if (durationSec > MAX_VOICEOVER_SEC) throw new VoiceoverTooLongError(durationSec);

  await mkdir(dirname(input.outPath), { recursive: true });
  await writeFile(input.outPath, Buffer.from(res.audio_base64, "base64"));
  return { audioPath: input.outPath, words: charsToWords(res.alignment), durationSec };
}
