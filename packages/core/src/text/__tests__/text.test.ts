import { describe, expect, it } from "vitest";
import { chunkWords, graphemes, ngramOverlap, type WordTiming } from "../index";

function words(sentence: string): WordTiming[] {
  return sentence.split(" ").map((text, i) => ({ text, startSec: i * 0.5, endSec: i * 0.5 + 0.4 }));
}

describe("graphemes", () => {
  it("keeps a consonant with its vowel sign as one cluster", () => {
    expect(graphemes("கொ")).toEqual(["கொ"]);
  });
  it("never detaches the pulli (virama) from its consonant", () => {
    // Tamil writes the virama as a visible pulli, so க்ஷ is two units (க் + ஷ), unlike Devanagari conjuncts.
    expect(graphemes("க்ஷ")).toEqual(["க்", "ஷ"]);
  });
  it("keeps a ZWJ emoji family together", () => {
    expect(graphemes("👨‍👩‍👧")).toHaveLength(1);
  });
});

describe("ngramOverlap", () => {
  it("is 1 for identical text", () => {
    expect(ngramOverlap("abcdefgh", "abcdefgh")).toBe(1);
  });
  it("is below 10% for unrelated Tamil lines", () => {
    expect(ngramOverlap("முற்றிலும் புதிய வரி", "பழைய செய்தி தலைப்பு")).toBeLessThan(0.1);
  });
  it("ignores case and repeated whitespace", () => {
    expect(ngramOverlap("Hello   World", "hello world")).toBe(1);
  });
  it("is 0 for text shorter than n", () => {
    expect(ngramOverlap("ab", "ab")).toBe(0);
  });
});

describe("chunkWords", () => {
  const sentence = "நான் இன்னைக்கு ஆபீஸ் போகல 😂 ஏன்னா மழை";

  it("never drops, reorders or splits a word", () => {
    const chunks = chunkWords(words(sentence), 14);
    for (const c of chunks) expect(c.words.length).toBeGreaterThan(0);
    expect(chunks.flatMap((c) => c.words).map((w) => w.text).join(" ")).toBe(sentence);
  });

  it("keeps each chunk within the grapheme budget unless one word alone exceeds it", () => {
    const chunks = chunkWords(words(sentence), 14);
    for (const c of chunks) {
      const len = c.words.map((w) => graphemes(w.text).length).reduce((a, b) => a + b, 0) + c.words.length - 1;
      expect(len <= 14 || c.words.length === 1).toBe(true);
    }
  });

  it("uses first word start and last word end as chunk timing", () => {
    const [first] = chunkWords(words("ஒன்று இரண்டு"), 40);
    expect(first).toMatchObject({ startSec: 0, endSec: 0.9 });
  });
});
