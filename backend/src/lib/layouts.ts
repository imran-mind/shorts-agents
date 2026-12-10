// E22: the video layouts (aspect ratios) a video can be made in. THE one place for each layout's size, safe areas,
// caption style and motion: the backend (settings, runs, drafts), the dashboard (as types and the options in
// /api/state) and the video engine (video/src/layout.ts) all read this file. A new format (1:1, 4:5) is one more entry
// here plus its id in LAYOUT_IDS. No imports, so the video package and tests can use it as plain data.

export const LAYOUT_IDS = ["reel", "desktop"] as const;
export type LayoutId = (typeof LAYOUT_IDS)[number];

/** New users, and every video made before layouts existed: the vertical Short the app always made. */
export const DEFAULT_LAYOUT: LayoutId = "reel";

export type Layout = {
  id: LayoutId;
  /** Shown on the settings card ("Reel"). */
  label: string;
  /** "9:16": the draft badge and the settings card. */
  ratio: string;
  width: number;
  height: number;
  /** The settings card's preview frame. */
  frame: "phone" | "monitor";
  /** YouTube shows it as a Short (vertical): its caption carries #shorts and its links are /shorts/ links. */
  short: boolean;
  /** Where it fits best (labels on the settings card). */
  platforms: string[];
  /**
   * Safe areas, in pixels of this layout's canvas. Art lives between artTop and artBottom; captions between
   * captionTop and captionBottom, clear of the platform's own buttons and titles; margin on both sides.
   */
  safe: { artTop: number; artBottom: number; captionTop: number; captionBottom: number; margin: number; overlayTop: number };
  /**
   * Scenes are designed on a reel-sized type scale; `artScale` shrinks that scale to the canvas (1 = as designed),
   * and `wide` lets scenes put their parts side by side instead of stacked.
   */
  art: { scale: number; wide: boolean };
  /** Caption font sizes for short, medium and long phrases, and the most lines a phrase may take. */
  caption: { sizes: [number, number, number]; maxLines: number };
  /** Movement multiplier (drift, background pan): lower on the narrow frame so motion never feels rushed. */
  motion: number;
};

export const LAYOUTS: Record<LayoutId, Layout> = {
  reel: {
    id: "reel",
    label: "Reel",
    ratio: "9:16",
    width: 1080,
    height: 1920,
    frame: "phone",
    short: true,
    platforms: ["YouTube Shorts", "Instagram Reels", "TikTok"],
    // Captions sit in the lower middle: above the Shorts/Reels title and username area, art above them;
    // the side margin keeps text clear of the right-hand action buttons.
    safe: { artTop: 180, artBottom: 1340, captionTop: 1400, captionBottom: 1640, margin: 80, overlayTop: 90 },
    art: { scale: 1, wide: false },
    caption: { sizes: [74, 64, 56], maxLines: 2 },
    motion: 1,
  },
  desktop: {
    id: "desktop",
    label: "Desktop",
    ratio: "16:9",
    width: 1920,
    height: 1080,
    frame: "monitor",
    short: false,
    platforms: ["YouTube", "LinkedIn", "Websites"],
    // Captions in the lower third, bottom centre; wider art area above them.
    safe: { artTop: 110, artBottom: 830, captionTop: 860, captionBottom: 1030, margin: 120, overlayTop: 48 },
    art: { scale: 0.78, wide: true },
    caption: { sizes: [58, 52, 46], maxLines: 2 },
    motion: 1.4,
  },
};

export const isLayoutId = (v: unknown): v is LayoutId => typeof v === "string" && (LAYOUT_IDS as readonly string[]).includes(v);

/** The layout for a stored value: a known id, else the default (old scripts and runs have none). */
export const layoutOf = (v: unknown): Layout => LAYOUTS[isLayoutId(v) ? v : DEFAULT_LAYOUT];
