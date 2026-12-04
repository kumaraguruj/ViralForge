const segmenter = new Intl.Segmenter("ta", { granularity: "grapheme" });

/** User-perceived characters: a Tamil consonant+vowel sign, a conjunct or a ZWJ emoji is one unit. */
export function graphemes(s: string): string[] {
  return Array.from(segmenter.segment(s), (seg) => seg.segment);
}
