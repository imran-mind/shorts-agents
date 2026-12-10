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

/** S22.7: the other of the two layouts (a draft card's switch). */
export const otherLayout = (id: VideoLayoutId): VideoLayoutId => (id === "desktop" ? "reel" : "desktop");

/**
 * S22.7: what switching a draft's layout costs: no AI (same script, voice and scenes) and one render — the contact
 * sheet, MP4 and cover — which takes roughly twice the video's length plus a minute on the server; at least 2 min.
 */
export function relayoutEstimate(seconds: number | null): string {
  const s = seconds && seconds > 0 ? seconds : 60;
  return `about ${Math.max(2, Math.ceil((s * 2 + 60) / 60))} min, no AI cost`;
}

/** "1080 × 1920". */
export const sizeOf = (o: Pick<VideoLayoutOption, "width" | "height">): string => `${o.width} × ${o.height}`;
