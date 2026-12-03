import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, stat } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition, type ChromeMode } from "@remotion/renderer";
import pkg from "../package.json" with { type: "json" };
import type { ShortProps } from "./types";

const here = dirname(fileURLToPath(import.meta.url));
let serveUrl: Promise<string> | null = null;

function getServeUrl(): Promise<string> {
  serveUrl ??= bundle({ entryPoint: join(here, "entry.ts"), publicDir: join(here, "..", "public") });
  return serveUrl;
}

function browserOptions(): { browserExecutable?: string; chromeMode?: ChromeMode } {
  const exe = process.env.REMOTION_BROWSER_EXECUTABLE;
  return exe ? { browserExecutable: exe, chromeMode: "chrome-for-testing" } : {};
}

/** Serves the given local files over http for the duration of a render (the headless browser can't read file paths). */
async function withFiles<T>(files: string[], fn: (urlFor: (path: string) => string) => Promise<T>): Promise<T> {
  const byName = new Map(files.map((f) => [basename(f), f]));
  const server: Server = createServer((req, res) => {
    const name = decodeURIComponent((req.url ?? "/").slice(1));
    const file = byName.get(name);
    if (!file) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Access-Control-Allow-Origin": "*", "Content-Type": file.endsWith(".mp3") ? "audio/mpeg" : "application/octet-stream" });
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  try {
    return await fn((p) => `http://127.0.0.1:${port}/${encodeURIComponent(basename(p))}`);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
}

const isUrl = (s: string) => /^https?:\/\//.test(s);

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** sha256 of canonical props + the voiceover bytes + this package's version: same inputs → same video. */
export async function computeRenderHash(props: ShortProps): Promise<string> {
  const audio = isUrl(props.audioSrc) ? props.audioSrc : createHash("sha256").update(await readFile(props.audioSrc)).digest("hex");
  return createHash("sha256").update(stableStringify({ ...props, audioSrc: audio, v: pkg.version })).digest("hex");
}

export async function renderShort(
  props: ShortProps,
  outPath: string,
  onProgress?: (progress: number) => void,
): Promise<{ path: string; renderHash: string }> {
  const renderHash = await computeRenderHash(props);
  await mkdir(dirname(outPath), { recursive: true });
  const local = [props.audioSrc, props.musicSrc].filter((s): s is string => !!s && !isUrl(s));
  await withFiles(local, async (urlFor) => {
    const inputProps: ShortProps = {
      ...props,
      audioSrc: isUrl(props.audioSrc) ? props.audioSrc : urlFor(props.audioSrc),
      ...(props.musicSrc ? { musicSrc: isUrl(props.musicSrc) ? props.musicSrc : urlFor(props.musicSrc) } : {}),
    };
    const url = await getServeUrl();
    const composition = await selectComposition({ serveUrl: url, id: "Short", inputProps, ...browserOptions() });
    await renderMedia({
      serveUrl: url,
      composition,
      inputProps,
      codec: "h264",
      outputLocation: outPath,
      concurrency: Number(process.env.REMOTION_CONCURRENCY ?? 2),
      ...browserOptions(),
      ...(onProgress ? { onProgress: ({ progress }: { progress: number }) => onProgress(progress) } : {}),
    });
  });
  await stat(outPath);
  return { path: outPath, renderHash };
}

export async function renderThumbnail(text: string, outPath: string): Promise<string> {
  await mkdir(dirname(outPath), { recursive: true });
  const url = await getServeUrl();
  const inputProps = { text };
  const composition = await selectComposition({ serveUrl: url, id: "Thumbnail", inputProps, ...browserOptions() });
  await renderStill({ serveUrl: url, composition, inputProps, output: outPath, imageFormat: "png", ...browserOptions() });
  return outPath;
}
