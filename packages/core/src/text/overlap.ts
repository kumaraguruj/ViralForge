import { graphemes } from "./graphemes";

const normalize = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s+/gu, " ").trim();

function ngrams(s: string, n: number): string[] {
  const g = graphemes(normalize(s));
  const out: string[] = [];
  for (let i = 0; i + n <= g.length; i++) out.push(g.slice(i, i + n).join(""));
  return out;
}

/** Fraction (0–1) of the candidate's grapheme n-grams that also appear in the source. */
export function ngramOverlap(candidate: string, source: string, n = 4): number {
  const cand = ngrams(candidate, n);
  if (cand.length === 0) return 0;
  const src = new Set(ngrams(source, n));
  return cand.filter((g) => src.has(g)).length / cand.length;
}
