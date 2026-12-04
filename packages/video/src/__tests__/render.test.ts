import { execFile } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { beforeAll, describe, expect, it } from "vitest";
import { computeRenderHash, renderShort, renderThumbnail, type ShortProps } from "../index";

const run = promisify(execFile);
const hasFfprobe = await run("ffprobe", ["-version"]).then(() => true, () => false);

async function probe(path: string) {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", path]);
  const info = JSON.parse(stdout) as { streams: { codec_type: string; codec_name: string; width?: number; height?: number; r_frame_rate?: string }[]; format: { duration: string } };
  const v = info.streams.find((s) => s.codec_type === "video")!;
  const [n, d] = (v.r_frame_rate ?? "0/1").split("/").map(Number);
  return { width: v.width, height: v.height, codec: v.codec_name, fps: n! / d!, duration: Number(info.format.duration), hasAudio: info.streams.some((s) => s.codec_type === "audio") };
}

let dir = "";
let audio = "";
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "render-"));
  audio = join(dir, "vo.mp3");
  await run("ffmpeg", ["-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=3", "-b:a", "128k", audio]);
});

function fixtureProps(sec: number): ShortProps {
  const words = ["இது", "ஒரு", "சோதனை", "வீடியோ", "😂", "முடிஞ்சது"].map((text, i) => ({ text, startSec: i * 0.45, endSec: i * 0.45 + 0.4 }));
  return {
    audioSrc: audio,
    words,
    beats: [{ t: 0, voiceLine: "இது ஒரு சோதனை", onScreenText: "சோதனை", visualPrompt: "gradient" }],
    durationSec: sec,
    captionStyle: "bold-pop",
    punchlineTimesSec: [1.5],
  };
}

describe.skipIf(!hasFfprobe)("remotion render", () => {
  it("renders a 3 s fixture at 1080x1920 h264 30fps with audio", async () => {
    const { path } = await renderShort(fixtureProps(3), join(dir, "s.mp4"));
    const p = await probe(path);
    expect(p).toMatchObject({ width: 1080, height: 1920, codec: "h264", fps: 30, hasAudio: true });
    expect(p.duration).toBeGreaterThan(2.8);
    expect(p.duration).toBeLessThan(3.3);
  }, 240_000);

  it("renders a 1280x720 png thumbnail", async () => {
    const out = await renderThumbnail("செம ட்விஸ்ட்", join(dir, "t.png"));
    const { stdout } = await run("ffprobe", ["-v", "error", "-show_streams", "-of", "json", out]);
    const s = (JSON.parse(stdout) as { streams: { width: number; height: number; codec_name: string }[] }).streams[0]!;
    expect(s).toMatchObject({ width: 1280, height: 720, codec_name: "png" });
  }, 240_000);
});

describe("computeRenderHash", () => {
  it("is stable for the same props and audio, and changes with the words", async () => {
    const a = await computeRenderHash(fixtureProps(3));
    const b = await computeRenderHash(fixtureProps(3));
    const c = await computeRenderHash({ ...fixtureProps(3), words: [] });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});
