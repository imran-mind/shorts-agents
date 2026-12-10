// The generic episode: every episode renders through this one component from its script, timing and plan.
import { AbsoluteFill, Html5Audio, Sequence, staticFile } from "remotion";
import { captionStyleOf, editStyleOf } from "../../src/lib/editing.ts";
import { Background } from "./Background.tsx";
import { Camera } from "./Camera.tsx";
import { Captions } from "./Captions.tsx";
import { LayoutContext, layoutOf, toFrames, TAIL_SECONDS } from "./layout.ts";
import { Music } from "./Music.tsx";
import { EditContext } from "./motion.ts";
import { Overlay } from "./Overlay.tsx";
import { editDecisions } from "./pacing.ts";
import { SceneView } from "./scenes/index.tsx";
import { themeFor } from "./theme.ts";
import { cueTime } from "./timeline.ts";
import type { EpisodeProps, SceneEntry } from "./types.ts";

const MARKUP = /\[([^\]|]*)\|([^\]]*)\]/g;

/** The scene for a line: the plan's, or the line's own text, big, when there's no plan yet. */
function sceneFor(props: EpisodeProps, line: number): SceneEntry {
  const planned = props.plan?.scenes.find((s) => s.line === line);
  if (planned) return planned;
  const text = (props.script.lines[line] ?? "").replace(MARKUP, "$2");
  return { line, scene: "BigText", cueWord: "", props: { text } };
}

export const Episode: React.FC<EpisodeProps> = (props) => {
  const { id, timing } = props;
  const theme = themeFor(props.script.style);
  const end = toFrames(timing.duration + TAIL_SECONDS);
  // E31: the editing style (classic = the engine off) and its edit decisions, computed once per episode.
  const style = editStyleOf(props.script.editing);
  const edit = { style, captions: captionStyleOf(style, props.script.captions), decisions: editDecisions(timing, style) };
  const cues = timing.lines.map((_, i) => sceneFor(props, i).cueWord);
  return (
    <LayoutContext.Provider value={layoutOf(props.script.layout)}>
    <EditContext.Provider value={edit}>
    <AbsoluteFill style={{ fontFamily: theme.font, color: theme.fg }}>
      <Background theme={theme} />
      <Camera timing={timing}>
      {timing.lines.map((span, i) => {
        // Line 0's scene starts at frame 0 so the first frame is never empty.
        const from = i === 0 ? 0 : toFrames(span.s);
        const next = timing.lines[i + 1];
        const to = next ? toFrames(next.s) : end;
        const entry = sceneFor(props, i);
        const cue = Math.max(0, toFrames(cueTime(timing, i, entry.cueWord)) - from);
        return (
          <Sequence key={i} from={from} durationInFrames={Math.max(1, to - from)} name={`${i} ${entry.scene}`}>
            <SceneView entry={entry} theme={theme} cue={cue} duration={to - from} />
          </Sequence>
        );
      })}
      </Camera>
      <Overlay timing={timing} theme={theme} lineCount={props.script.lines.length} />
      <Captions timing={timing} theme={theme} cues={cues} />
      {id !== "placeholder" && <Html5Audio src={staticFile(`voice/${id}.wav`)} />}
      {props.script.music && <Music file={props.script.music} timing={timing} />}
    </AbsoluteFill>
    </EditContext.Provider>
    </LayoutContext.Provider>
  );
};
