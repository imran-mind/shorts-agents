// Canvas and safe areas, per layout (E22). The layouts themselves (sizes, safe areas, caption sizes, motion) are
// defined once in ../../src/lib/layouts.ts; an episode's layout comes from its script (`layout`, none = reel) and
// reaches every component through LayoutContext. Captions live in the caption band; art never goes there.
import { createContext, useContext } from "react";
import { DEFAULT_LAYOUT, LAYOUTS, layoutOf, type Layout } from "../../src/lib/layouts.ts";

export { LAYOUTS, layoutOf, type Layout };
export type { LayoutId } from "../../src/lib/layouts.ts";

export const FPS = 30;

/** Seconds of silence after the last word before the video ends (the loop point). */
export const TAIL_SECONDS = 0.25;

export const toFrames = (seconds: number) => Math.round(seconds * FPS);

/** The layout an episode renders in; reel unless the episode says otherwise. */
export const LayoutContext = createContext<Layout>(LAYOUTS[DEFAULT_LAYOUT]);
export const useLayout = (): Layout => useContext(LayoutContext);
