import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { FakeProxyHandler } from "../../composio";

const run = promisify(execFile);
const SEC_PER_CHAR = 0.06;
const MAX_FAKE_SEC = 4;

/**
 * Fake ElevenLabs /with-timestamps for e2e: real silent MP3 (so Remotion can render it) and evenly spaced
 * character timings, compressed to at most 4 s so e2e renders stay quick.
 */
export const fakeElevenLabsHandler: FakeProxyHandler = async (req) => {
  if (!/^\/v1\/text-to-speech\/[^/]+\/with-timestamps$/.test(req.endpoint)) return undefined;
  const text = (req.body as { text: string }).text;
  const characters = Array.from(text);
  const per = Math.min(SEC_PER_CHAR, MAX_FAKE_SEC / Math.max(1, characters.length));
  const duration = Math.max(1, characters.length * per);
  const dir = await mkdtemp(join(tmpdir(), "fake-tts-"));
  try {
    const out = join(dir, "a.mp3");
    await run("ffmpeg", ["-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-t", duration.toFixed(2), "-b:a", "128k", out]);
    const audio = await readFile(out);
    return {
      ok: true,
      data: {
        audio_base64: audio.toString("base64"),
        alignment: {
          characters,
          character_start_times_seconds: characters.map((_, i) => i * per),
          character_end_times_seconds: characters.map((_, i) => (i + 1) * per),
        },
      },
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};
