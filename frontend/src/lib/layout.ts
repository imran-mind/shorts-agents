// E22: video layouts in the dashboard: the option for an id, the badge text and the CSS aspect ratio.
import type { VideoLayoutId, VideoLayoutOption } from "@contract";

/** The option for an id (an unknown id: the first option, which is the default reel). */
export function layoutFor(options: readonly VideoLayoutOption[], id: VideoLayoutId | string | undefined): VideoLayoutOption | undefined {
  return options.find((o) => o.id === id) ?? options[0];
}

/** "9:16" for 1080×1920 — the badge on a draft card (from the size, so it works without the options list). */
export function ratioOf(id: VideoLayoutId): string {
  return id === "desktop" ? "16:9" : "9:16";
}

/** The CSS aspect-ratio of a layout ("1080 / 1920"). */
export function aspectOf(o: Pick<VideoLayoutOption, "width" | "height">): string {
  return `${o.width} / ${o.height}`;
}

/** "1080 × 1920". */
export const sizeOf = (o: Pick<VideoLayoutOption, "width" | "height">): string => `${o.width} × ${o.height}`;
