// One composition per episode that has a script and word timing, plus a placeholder. Each is the size of the
// episode's layout (E22: reel 1080×1920, desktop 1920×1080; an episode without one is a reel).
import { Composition } from "remotion";
import { EDIT_STYLE_IDS } from "../../src/lib/editing.ts";
import { Episode } from "./Episode.tsx";
import { GALLERY_SECONDS, Gallery } from "./Gallery.tsx";
import { SAMPLE_SCENES } from "./scenes/samples.ts";
import { Sheet, type SheetProps } from "./Sheet.tsx";
import { sheetSize } from "./sheetLayout.ts";
import { FPS, LAYOUTS, layoutOf, TAIL_SECONDS, toFrames } from "./layout.ts";
import { SAMPLE } from "./sample.ts";
import type { EpisodeProps, FacelessPlan, ScenePlan, ScriptEntry, Timing } from "./types.ts";

/** Every JSON file in a folder, by name without extension ("e01"). */
function byId<T>(context: WebpackContext): Map<string, T> {
  return new Map(context.keys().map((key) => [key.replace(/^\.\/|\.json$/g, ""), context(key) as T]));
}

// One script file per episode (src/scripts/<id>.json), so each job can be limited to its own episode's files.
const scripts = byId<ScriptEntry>(require.context("./scripts", false, /\.json$/));
const timings = byId<Timing>(require.context("./timing", false, /\.json$/));
const plans = byId<ScenePlan | FacelessPlan>(require.context("./plans", false, /\.json$/));

/** Episodes ready to render: a script and its timing. */
export const episodes: EpisodeProps[] = [...scripts].flatMap(([id, script]) => {
  const timing = timings.get(id);
  return timing ? [{ id, script, timing, plan: plans.get(id) ?? null }] : [];
});

export const durationOf = (p: EpisodeProps) => toFrames(p.timing.duration + TAIL_SECONDS);

/** The placeholder in each layout ("placeholder" is the reel, as before; "placeholder-desktop" the 16:9 one). */
const placeholders = Object.values(LAYOUTS).map((l) => ({
  id: l.id === "reel" ? "placeholder" : `placeholder-${l.id}`,
  props: { ...SAMPLE, script: { ...SAMPLE.script, layout: l.id } } satisfies EpisodeProps,
}));

/** E31: the placeholder in each pro editing style (reel), to compare styles side by side in Studio. */
const editPlaceholders = EDIT_STYLE_IDS.filter((id) => id !== "classic").map((id) => ({
  id: `placeholder-edit-${id}`,
  props: { ...SAMPLE, script: { ...SAMPLE.script, editing: id } } satisfies EpisodeProps,
}));

export const Root: React.FC = () => (
  <>
    {episodes.map((p) => {
      const l = layoutOf(p.script.layout);
      return <Composition key={p.id} id={p.id} component={Episode} defaultProps={p} durationInFrames={durationOf(p)} fps={FPS} width={l.width} height={l.height} />;
    })}
    {episodes.map((p) => {
      const l = layoutOf(p.script.layout);
      return (
        <Composition
          key={`${p.id}-sheet`}
          id={`${p.id}-sheet`}
          component={Sheet}
          defaultProps={{ episode: p, total: durationOf(p), n: 36 } satisfies SheetProps}
          // The episode's full length, so frozen frames aren't clamped; only frame 0 is ever rendered.
          calculateMetadata={({ props }) => ({ ...sheetSize(props.n, layoutOf(props.episode.script.layout)), durationInFrames: props.total })}
          durationInFrames={durationOf(p)}
          fps={FPS}
          width={sheetSize(36, l).width}
          height={sheetSize(36, l).height}
        />
      );
    })}
    {Object.values(LAYOUTS).flatMap((l) =>
      ["box-world", "neon", "chapters", "3d", "bright", "night", "chalkboard", "notebook"].map((style) => (
        <Composition
          key={`${style}-${l.id}`}
          id={l.id === "reel" ? `gallery-${style}` : `gallery-${style}-${l.id}`}
          component={Gallery}
          defaultProps={{ style, layout: l.id }}
          durationInFrames={SAMPLE_SCENES.length * GALLERY_SECONDS * FPS}
          fps={FPS}
          width={l.width}
          height={l.height}
        />
      )),
    )}
    {[...placeholders, ...editPlaceholders].map((p) => {
      const l = layoutOf(p.props.script.layout);
      return <Composition key={p.id} id={p.id} component={Episode} defaultProps={p.props} durationInFrames={durationOf(p.props)} fps={FPS} width={l.width} height={l.height} />;
    })}
  </>
);
