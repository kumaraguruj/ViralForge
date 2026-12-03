import { AbsoluteFill } from "remotion";
import { FONT_FAMILY } from "./captions";
import type { ThumbnailProps } from "./types";

export function Thumbnail({ text }: ThumbnailProps) {
  return (
    <AbsoluteFill style={{ background: "radial-gradient(circle at 30% 30%, #8b5cf6 0%, #db2777 45%, #0b0b14 100%)", alignItems: "center", justifyContent: "center", padding: 80 }}>
      <div
        style={{
          fontFamily: FONT_FAMILY, fontWeight: 800, fontSize: 150, lineHeight: 1.15, textAlign: "center", color: "#ffd84d",
          WebkitTextStroke: "6px #0b0b14", textShadow: "0 12px 0 #0b0b14",
        }}
      >
        {text}
      </div>
    </AbsoluteFill>
  );
}
