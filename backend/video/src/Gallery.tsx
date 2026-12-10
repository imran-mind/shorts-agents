// Every scene in the library with sample props, 3 s each, cue word at 1 s. Pick the style with `style` and the
// layout with `layout` (E22).
import { AbsoluteFill, Sequence } from "remotion";
import { Background } from "./Background.tsx";
import { FPS, LayoutContext, layoutOf, type LayoutId } from "./layout.ts";
import { SceneView } from "./scenes/index.tsx";
import { SAMPLE_SCENES } from "./scenes/samples.ts";
import { themeFor } from "./theme.ts";

export const GALLERY_SECONDS = 3;

export const Gallery: React.FC<{ style: string; layout?: LayoutId }> = ({ style, layout }) => {
  const theme = themeFor(style);
  const l = layoutOf(layout);
  const each = GALLERY_SECONDS * FPS;
  return (
    <LayoutContext.Provider value={l}>
      <AbsoluteFill style={{ fontFamily: theme.font, color: theme.fg }}>
        <Background theme={theme} />
        {SAMPLE_SCENES.map((entry, i) => (
          <Sequence key={i} from={i * each} durationInFrames={each} name={entry.scene}>
            <SceneView entry={entry} theme={theme} cue={FPS} duration={each} />
            <div style={{ position: "absolute", top: l.safe.captionTop, width: "100%", textAlign: "center", fontSize: 48 * Math.max(l.art.scale, 0.8), fontWeight: 700, color: theme.muted }}>
              {entry.scene}
            </div>
          </Sequence>
        ))}
      </AbsoluteFill>
    </LayoutContext.Provider>
  );
};
