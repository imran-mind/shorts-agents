// One composition per episode that has a script and word timing, plus a placeholder.
import { Composition } from "remotion";
import { Episode } from "./Episode.tsx";
import { GALLERY_SECONDS, Gallery } from "./Gallery.tsx";
import { SAMPLE_SCENES } from "./scenes/samples.ts";
import { Sheet, type SheetProps } from "./Sheet.tsx";
import { sheetSize } from "./sheetLayout.ts";
import { FPS, HEIGHT, TAIL_SECONDS, toFrames, WIDTH } from "./layout.ts";
import { SAMPLE } from "./sample.ts";
import type { EpisodeProps, ScenePlan, ScriptEntry, Timing } from "./types.ts";

/** Every JSON file in a folder, by name without extension ("e01"). */
function byId<T>(context: WebpackContext): Map<string, T> {
  return new Map(context.keys().map((key) => [key.replace(/^\.\/|\.json$/g, ""), context(key) as T]));
}

const scriptsFile = require.context(".", false, /^\.\/scripts\.json$/);
const scripts: Record<string, ScriptEntry> = scriptsFile.keys().length
  ? (scriptsFile(scriptsFile.keys()[0] as string) as Record<string, ScriptEntry>)
  : {};
const timings = byId<Timing>(require.context("./timing", false, /\.json$/));
const plans = byId<ScenePlan>(require.context("./plans", false, /\.json$/));

/** Episodes ready to render: a script and its timing. */
export const episodes: EpisodeProps[] = Object.entries(scripts).flatMap(([id, script]) => {
  const timing = timings.get(id);
  return timing ? [{ id, script, timing, plan: plans.get(id) ?? null }] : [];
});

export const durationOf = (p: EpisodeProps) => toFrames(p.timing.duration + TAIL_SECONDS);

export const Root: React.FC = () => (
  <>
    {episodes.map((p) => (
      <Composition key={p.id} id={p.id} component={Episode} defaultProps={p} durationInFrames={durationOf(p)} fps={FPS} width={WIDTH} height={HEIGHT} />
    ))}
    {episodes.map((p) => (
      <Composition
        key={`${p.id}-sheet`}
        id={`${p.id}-sheet`}
        component={Sheet}
        defaultProps={{ episode: p, total: durationOf(p), n: 36 } satisfies SheetProps}
        // The episode's full length, so frozen frames aren't clamped; only frame 0 is ever rendered.
        calculateMetadata={({ props }) => ({ ...sheetSize(props.n), durationInFrames: props.total })}
        durationInFrames={durationOf(p)}
        fps={FPS}
        width={sheetSize(36).width}
        height={sheetSize(36).height}
      />
    ))}
    {["box-world", "neon", "chapters"].map((style) => (
      <Composition key={style} id={`gallery-${style}`} component={Gallery} defaultProps={{ style }} durationInFrames={SAMPLE_SCENES.length * GALLERY_SECONDS * FPS} fps={FPS} width={WIDTH} height={HEIGHT} />
    ))}
    <Composition id="placeholder" component={Episode} defaultProps={SAMPLE} durationInFrames={durationOf(SAMPLE)} fps={FPS} width={WIDTH} height={HEIGHT} />
  </>
);
