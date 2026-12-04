// Every scene in the library with sample props, 3 s each, cue word at 1 s. Pick the style with `style`.
import { AbsoluteFill, Sequence } from "remotion";
import { Background } from "./Background.tsx";
import { FPS } from "./layout.ts";
import { SceneView } from "./scenes/index.tsx";
import { SAMPLE_SCENES } from "./scenes/samples.ts";
import { themeFor } from "./theme.ts";

export const GALLERY_SECONDS = 3;

export const Gallery: React.FC<{ style: string }> = ({ style }) => {
  const theme = themeFor(style);
  const each = GALLERY_SECONDS * FPS;
  return (
    <AbsoluteFill style={{ fontFamily: theme.font, color: theme.fg }}>
      <Background theme={theme} />
      {SAMPLE_SCENES.map((entry, i) => (
        <Sequence key={i} from={i * each} durationInFrames={each} name={entry.scene}>
          <SceneView entry={entry} theme={theme} cue={FPS} duration={each} />
          <div style={{ position: "absolute", bottom: 330, width: "100%", textAlign: "center", fontSize: 48, fontWeight: 700, color: theme.muted }}>
            {entry.scene}
          </div>
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
