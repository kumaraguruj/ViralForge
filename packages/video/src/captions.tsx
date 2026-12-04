import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { chunkWords } from "@viralforge/core/text/index";
import type { WordTiming } from "@viralforge/core/text/index";
import { THEME } from "./theme";

export const FONT_FAMILY = "Noto Sans Tamil";

/** Karaoke captions inside the Shorts safe area (top 250 px and bottom 400 px stay clear of UI). */
export function Captions({ words, style }: { words: WordTiming[]; style: "bold-pop" | "clean" }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const chunk = chunkWords(words, 14).find((c) => t >= c.startSec && t < c.endSec + 0.15);
  if (!chunk) return null;
  const enter = spring({ frame: frame - Math.round(chunk.startSec * fps), fps, config: { damping: 14, mass: 0.6 } });
  const scale = style === "bold-pop" ? interpolate(enter, [0, 1], [0.85, 1]) : 1;

  return (
    <div style={{ position: "absolute", left: 80, right: 80, top: 250, bottom: 400, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div
        style={{
          transform: `scale(${scale})`,
          textAlign: "center",
          fontFamily: FONT_FAMILY,
          fontWeight: 800,
          fontSize: 92,
          lineHeight: 1.25,
          color: "#ffffff",
          textShadow: "0 6px 0 rgba(0,0,0,0.85), 0 0 24px rgba(0,0,0,0.6)",
          WebkitTextStroke: style === "bold-pop" ? `3px ${THEME.bg}` : undefined,
          marginBottom: 120,
        }}
      >
        {chunk.words.map((w, i) => {
          const active = t >= w.startSec && t < w.endSec + 0.05;
          return (
            <span key={`${w.text}-${i}`} style={{ color: active ? THEME.brand2 : "#ffffff", padding: "0 10px", display: "inline-block" }}>
              {w.text}
            </span>
          );
        })}
      </div>
    </div>
  );
}
