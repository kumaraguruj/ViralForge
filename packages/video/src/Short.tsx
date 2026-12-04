import { AbsoluteFill, Audio, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Captions, FONT_FAMILY } from "./captions";
import { THEME } from "./theme";
import type { ShortProps } from "./types";

const POP_EMOJI = ["😂", "🤣", "💀", "🔥", "😭"];

/** Deep indigo night with a slow-drifting saffron glow and a cool indigo counter-glow. */
function Background() {
  const frame = useCurrentFrame();
  const drift = Math.sin(frame / 45) * 12;
  const breathe = 0.85 + 0.15 * Math.sin(frame / 30);
  return (
    <AbsoluteFill
      style={{
        background: [
          `radial-gradient(circle at ${50 + drift}% ${32 - drift}%, rgba(245, 158, 11, ${0.55 * breathe}) 0%, transparent 46%)`,
          `radial-gradient(circle at ${20 - drift}% ${85 + drift / 2}%, ${THEME.indigoGlow} 0%, transparent 50%)`,
          THEME.bg,
        ].join(", "),
      }}
    />
  );
}

function OnScreenText({ beats }: { beats: ShortProps["beats"] }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const beat = [...beats].reverse().find((b) => t >= b.t);
  if (!beat?.onScreenText) return null;
  const enter = spring({ frame: frame - Math.round(beat.t * fps), fps, config: { damping: 12 } });
  return (
    <div
      style={{
        position: "absolute", top: 300, left: 80, right: 80, textAlign: "center",
        fontFamily: FONT_FAMILY, fontWeight: 800, fontSize: 72, color: THEME.brandInk,
        transform: `translateY(${interpolate(enter, [0, 1], [-40, 0])}px)`, opacity: enter,
      }}
    >
      <span style={{ background: `linear-gradient(90deg,${THEME.brand},${THEME.brand2})`, padding: "12px 28px", borderRadius: 24 }}>{beat.onScreenText}</span>
    </div>
  );
}

function PunchlinePop({ index }: { index: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame, fps, config: { damping: 8, mass: 0.5 } });
  const fade = interpolate(frame, [fps * 0.6, fps * 0.9], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <div style={{ fontSize: 260, transform: `scale(${s}) rotate(${(index % 2 ? -1 : 1) * 12}deg)`, opacity: fade, marginTop: -300 }}>
        {POP_EMOJI[index % POP_EMOJI.length]}
      </div>
    </AbsoluteFill>
  );
}

/** Zoom-cut: a quick 4 % punch-in at each punchline. */
function useZoom(punchlines: number[]) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const recent = punchlines.filter((p) => t >= p && t < p + 0.5);
  return recent.length > 0 ? 1.04 : 1;
}

export function Short(props: ShortProps) {
  const { fps } = useVideoConfig();
  const zoom = useZoom(props.punchlineTimesSec);
  return (
    <AbsoluteFill style={{ backgroundColor: THEME.bg }}>
      <AbsoluteFill style={{ transform: `scale(${zoom})` }}>
        <Background />
        <OnScreenText beats={props.beats} />
      </AbsoluteFill>
      {props.punchlineTimesSec.map((p, i) => (
        <Sequence key={p} from={Math.round(p * fps)} durationInFrames={Math.round(fps * 0.9)}>
          <PunchlinePop index={i} />
          <Audio src={staticFile("audio/sfx-pop.mp3")} volume={0.5} />
        </Sequence>
      ))}
      <Captions words={props.words} style={props.captionStyle} />
      <Audio src={props.audioSrc} />
      {/* Music bed ducked to about −18 dB under the voice. */}
      <Audio src={props.musicSrc ?? staticFile("audio/music-bed.mp3")} volume={0.125} />
    </AbsoluteFill>
  );
}
