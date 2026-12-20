// The data an episode is rendered from: script (scripts/<id>.json), word timing (timing/) and scene plan (plans/).
import type { CaptionStyleId, EditStyleId } from "../../src/lib/editing.ts";
import type { LayoutId } from "../../src/lib/layouts.ts";
import type { FacelessPlan, ScenePlan } from "../../src/lib/scenes.ts";

export type { FacelessPlan, SceneEntry, ScenePlan, SceneName } from "../../src/lib/scenes.ts";

export type TimedWord = {
  /** What the voice said. */
  text: string;
  /** What the captions show ("" when merged into the word before, e.g. "A P I" shows as one "API"). */
  shown: string;
  start: number;
  end: number;
  line: number;
};

export type Timing = {
  words: TimedWord[];
  /** Start and end of each script line, in seconds. */
  lines: { s: number; e: number }[];
  /** Length of the voice track in seconds. */
  duration: number;
};

export type ScriptEntry = {
  slug: string;
  title: string;
  lines: string[];
  style: string;
  /** Music file under public/music/, or null for none. */
  music?: string | null;
  /** E22: the video layout (reel 9:16, desktop 16:9); none = reel, as every video before layouts. */
  layout?: LayoutId;
  /** E31: the editing style (pacing, punch-ins, captions); none = classic, as every video before the editing engine. */
  editing?: EditStyleId;
  /** E31: the caption style picked by the creator; none = the editing style's own. */
  captions?: CaptionStyleId;
};

export type EpisodeProps = {
  id: string;
  script: ScriptEntry;
  timing: Timing;
  plan: ScenePlan | FacelessPlan | null;
};
