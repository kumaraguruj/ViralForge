import type { Beat } from "@viralforge/core/schemas/index";
import type { WordTiming } from "@viralforge/core/text/index";

export type ShortProps = {
  /** Local path (node side) or http URL (inside the browser render). */
  audioSrc: string;
  words: WordTiming[];
  beats: Beat[];
  durationSec: number;
  captionStyle: "bold-pop" | "clean";
  /** Optional local path/URL; defaults to the bundled music bed. */
  musicSrc?: string;
  punchlineTimesSec: number[];
};

export type ThumbnailProps = { text: string };

export const FPS = 30;
export const SHORT_WIDTH = 1080;
export const SHORT_HEIGHT = 1920;
