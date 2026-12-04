import type { WordTiming } from "../../text";

export type CharAlignment = {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
};

/** A word is a maximal run of non-whitespace characters: start = its first char's start, end = its last char's end. */
export function charsToWords(a: CharAlignment): WordTiming[] {
  const words: WordTiming[] = [];
  let text = "";
  let start = 0;
  let end = 0;
  a.characters.forEach((ch, i) => {
    if (/\s/u.test(ch)) {
      if (text) words.push({ text, startSec: start, endSec: end });
      text = "";
      return;
    }
    if (!text) start = a.character_start_times_seconds[i] ?? end;
    text += ch;
    end = a.character_end_times_seconds[i] ?? end;
  });
  if (text) words.push({ text, startSec: start, endSec: end });
  return words;
}
