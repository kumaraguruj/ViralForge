import { AbsoluteFill } from "remotion";
import { FONT_FAMILY } from "./captions";
import { THEME } from "./theme";
import type { ThumbnailProps } from "./types";

/** Saffron night thumbnail: jasmine type with a saffron underline on indigo, readable at phone size. */
export function Thumbnail({ text }: ThumbnailProps) {
  return (
    <AbsoluteFill
      style={{
        background: [
          `radial-gradient(circle at 28% 30%, ${THEME.saffronGlow} 0%, transparent 52%)`,
          `radial-gradient(circle at 85% 90%, ${THEME.indigoGlow} 0%, transparent 55%)`,
          THEME.bg,
        ].join(", "),
        alignItems: "center",
        justifyContent: "center",
        padding: 80,
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 28 }}>
        <div
          style={{
            fontFamily: FONT_FAMILY, fontWeight: 800, fontSize: 150, lineHeight: 1.15, textAlign: "center", color: THEME.turn,
            WebkitTextStroke: `6px ${THEME.bg}`, textShadow: `0 12px 0 ${THEME.bg}`,
          }}
        >
          {text}
        </div>
        <div style={{ width: 420, height: 18, borderRadius: 9, background: `linear-gradient(90deg, ${THEME.brand}, ${THEME.brand2})` }} />
      </div>
    </AbsoluteFill>
  );
}
