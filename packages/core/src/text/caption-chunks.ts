import { graphemes } from "./graphemes";

export type WordTiming = { text: string; startSec: number; endSec: number };
export type CaptionChunk = { words: WordTiming[]; startSec: number; endSec: number };

/** Groups words into caption chunks of at most `maxGraphemes` (spaces included); a single oversize word gets its own chunk. */
export function chunkWords(words: readonly WordTiming[], maxGraphemes = 14): CaptionChunk[] {
  const chunks: CaptionChunk[] = [];
  let current: WordTiming[] = [];
  let len = 0;
  const flush = () => {
    const first = current[0];
    const last = current[current.length - 1];
    if (first && last) chunks.push({ words: current, startSec: first.startSec, endSec: last.endSec });
    current = [];
    len = 0;
  };
  for (const word of words) {
    const wlen = graphemes(word.text).length;
    const next = current.length === 0 ? wlen : len + 1 + wlen;
    if (current.length > 0 && next > maxGraphemes) flush();
    len = current.length === 0 ? wlen : len + 1 + wlen;
    current.push(word);
  }
  flush();
  return chunks;
}
