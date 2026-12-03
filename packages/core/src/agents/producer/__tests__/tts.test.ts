import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ctx, fakePort } from "../../../composio/__tests__/helpers";
import { charsToWords, synthesize, VoiceoverTooLongError } from "../tts";
import { createFsBlobStore } from "../storage";

/** Alignment where every character takes 0.1 s and a space adds nothing extra. */
function align(text: string, secPerChar = 0.1) {
  const characters = Array.from(text);
  return {
    characters,
    character_start_times_seconds: characters.map((_, i) => Number((i * secPerChar).toFixed(3))),
    character_end_times_seconds: characters.map((_, i) => Number(((i + 1) * secPerChar).toFixed(3))),
  };
}

const MP3_BYTES = Buffer.from("ID3fake-mp3-bytes");

function ttsPort(alignment: ReturnType<typeof align>) {
  return fakePort({
    proxy: vi.fn(async () => ({ ok: true as const, data: { audio_base64: MP3_BYTES.toString("base64"), alignment } })),
  });
}

describe("charsToWords", () => {
  it("groups characters into words with first-start and last-end times", () => {
    expect(charsToWords(align("நான் போகல"))).toEqual([
      { text: "நான்", startSec: 0, endSec: 0.4 },
      { text: "போகல", startSec: 0.5, endSec: 0.9 },
    ]);
  });

  it("treats newlines and repeated spaces as separators", () => {
    expect(charsToWords(align("a  b\nc")).map((w) => w.text)).toEqual(["a", "b", "c"]);
  });
});

describe("synthesize", () => {
  it("calls ElevenLabs with-timestamps through the proxy and writes decoded mp3 bytes", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tts-"));
    const port = ttsPort(align("நான் போகல"));
    const out = await synthesize({ composio: port }, { text: "நான் போகல", voiceId: "voice1", ctx, outPath: join(dir, "vo.mp3") });
    expect(await readFile(out.audioPath)).toEqual(MP3_BYTES);
    expect(out.durationSec).toBeCloseTo(0.9, 5);
    expect(out.words).toHaveLength(2);
    expect(port.proxy).toHaveBeenCalledWith(
      {
        endpoint: "/v1/text-to-speech/voice1/with-timestamps",
        method: "POST",
        body: { text: "நான் போகல", model_id: "eleven_multilingual_v2", output_format: "mp3_44100_128" },
      },
      ctx,
    );
  });

  it("throws VoiceoverTooLongError for 61.2 s of audio and keeps no file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tts-"));
    const text = "x".repeat(612);
    const err = await synthesize({ composio: ttsPort(align(text)) }, { text, voiceId: "v", ctx, outPath: join(dir, "vo.mp3") }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VoiceoverTooLongError);
    expect((err as VoiceoverTooLongError).durationSec).toBeCloseTo(61.2, 5);
    await expect(stat(join(dir, "vo.mp3"))).rejects.toThrow();
  });

  it("rejects text over 5000 characters before calling the port", async () => {
    const port = ttsPort(align("a"));
    await expect(synthesize({ composio: port }, { text: "அ".repeat(5001), voiceId: "v", ctx, outPath: "/tmp/x.mp3" })).rejects.toThrow(/5000/);
    expect(port.proxy).not.toHaveBeenCalled();
  });
});

describe("fs blob store", () => {
  it("stores a file and returns a URL that serves it", async () => {
    const root = await mkdtemp(join(tmpdir(), "blob-"));
    const src = join(root, "in.png");
    await (await import("node:fs/promises")).writeFile(src, "png");
    const store = createFsBlobStore(join(root, "store"), "http://localhost:3000/api/media");
    await store.putFile("thumbs/a.png", src, "image/png");
    expect(await readFile(join(root, "store", "thumbs/a.png"), "utf8")).toBe("png");
    expect(await store.presignGet("thumbs/a.png", 900)).toBe("http://localhost:3000/api/media/thumbs/a.png");
  });
});
