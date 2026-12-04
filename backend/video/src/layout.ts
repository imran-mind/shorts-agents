// Canvas and safe areas. Captions live below ART_BOTTOM; art never goes there.
export const WIDTH = 1080;
export const HEIGHT = 1920;
export const FPS = 30;

/** Art stays above this y so captions are never covered. */
export const ART_BOTTOM = 1340;
/** Top of the art area (room for a progress bar or chapter label). */
export const ART_TOP = 180;
/** Caption band: below the art, above YouTube's own title overlay. */
export const CAPTION_TOP = 1400;
export const CAPTION_BOTTOM = 1640;
/** Side margin that keeps text clear of YouTube's right-hand buttons. */
export const MARGIN = 80;

/** Seconds of silence after the last word before the video ends (the loop point). */
export const TAIL_SECONDS = 0.25;

export const toFrames = (seconds: number) => Math.round(seconds * FPS);
