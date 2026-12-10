// E31 (issue #15): the motion config of the pro editing engine in the video package: the episode's editing style and
// its edit decisions, shared through EditContext, and the easing presets as Remotion easings. The presets themselves
// (pacing, punch, hook, captions) live in ../../src/lib/editing.ts.
import { createContext, useContext } from "react";
import { Easing } from "remotion";
import { CAPTION_STYLES, EASES, EDIT_STYLES, type CaptionStyle, type EaseId, type EditStyle } from "../../src/lib/editing.ts";
import type { EditDecisions } from "./pacing.ts";

export { EASES, SPRINGS } from "../../src/lib/editing.ts";

/** An easing preset as a Remotion easing function (for interpolate's `easing`). */
export const ease = (id: EaseId) => {
  const [x1, y1, x2, y2] = EASES[id];
  return Easing.bezier(x1, y1, x2, y2);
};

export type EditContextValue = { style: EditStyle; captions: CaptionStyle; decisions: EditDecisions };

/** Classic: the engine off. Components outside an episode (galleries, sheets of old videos) see this. */
export const EditContext = createContext<EditContextValue>({
  style: EDIT_STYLES.classic,
  captions: CAPTION_STYLES.box,
  decisions: { style: "classic", beats: [] },
});
export const useEdit = (): EditContextValue => useContext(EditContext);
