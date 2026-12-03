import { loadFont } from "@remotion/fonts";
import { Composition, staticFile } from "remotion";
import { FONT_FAMILY } from "./captions";
import { Short } from "./Short";
import { Thumbnail } from "./Thumbnail";
import { FPS, SHORT_HEIGHT, SHORT_WIDTH, type ShortProps, type ThumbnailProps } from "./types";

// Same family, two subsets: Tamil glyphs and Latin glyphs (loanwords like "WiFi").
void loadFont({ family: FONT_FAMILY, url: staticFile("fonts/NotoSansTamil-ExtraBold.woff2"), weight: "800", unicodeRange: "U+0B80-0BFF, U+200C-200D, U+25CC" });
void loadFont({ family: FONT_FAMILY, url: staticFile("fonts/NotoSansTamil-Latin-ExtraBold.woff2"), weight: "800", unicodeRange: "U+0000-00FF, U+2000-206F, U+20AC" });

const defaultShort: ShortProps = { audioSrc: "", words: [], beats: [], durationSec: 1, captionStyle: "bold-pop", punchlineTimesSec: [] };

export function Root() {
  return (
    <>
      <Composition
        id="Short"
        component={Short}
        width={SHORT_WIDTH}
        height={SHORT_HEIGHT}
        fps={FPS}
        durationInFrames={FPS}
        defaultProps={defaultShort}
        calculateMetadata={({ props }) => ({ durationInFrames: Math.max(1, Math.ceil(props.durationSec * FPS)) })}
      />
      <Composition id="Thumbnail" component={Thumbnail} width={1280} height={720} fps={1} durationInFrames={1} defaultProps={{ text: "" } satisfies ThumbnailProps} />
    </>
  );
}
