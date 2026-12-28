// E31 (issue #15): the editing styles (presets) and caption styles of the pro editing engine. THE one place for
// pacing, punch-ins, easing and caption looks: the backend (settings, the video step), the dashboard (as options in
// /api/state) and the video engine (video/src/motion.ts, pacing.ts, captions) all read this file. A new preset is one
// more entry here, no code change. No imports, so the video package and tests can use it as plain data.
//
// "classic" is the engine turned off: a video renders exactly as before E31 (every video made before it, too).

export const EDIT_STYLE_IDS = ["classic", "clean", "energetic", "cinematic", "storytelling"] as const;
export type EditStyleId = (typeof EDIT_STYLE_IDS)[number];

export const CAPTION_STYLE_IDS = ["box", "pop", "karaoke", "outline"] as const;
export type CaptionStyleId = (typeof CAPTION_STYLE_IDS)[number];

/** New users' default: calm, clear and still clearly edited. */
export const DEFAULT_EDIT_STYLE: EditStyleId = "clean";

/** Easing curves as cubic-bezier control points (x1, y1, x2, y2). Never linear, except where a preset says so. */
export const EASES = {
  /** Most moves: fast start, soft landing. */
  out: [0.16, 1, 0.3, 1],
  /** Moves that start and stop on screen. */
  inOut: [0.65, 0, 0.35, 1],
  /** A snappy punch with a tiny overshoot feel. */
  punch: [0.2, 1.4, 0.4, 1],
  /** Slow, cinematic drift. */
  gentle: [0.45, 0, 0.55, 1],
} as const satisfies Record<string, readonly [number, number, number, number]>;
export type EaseId = keyof typeof EASES;

/** Spring physics for pops (Remotion's spring config). */
export const SPRINGS = {
  pop: { damping: 12, stiffness: 220, mass: 0.6 },
  soft: { damping: 18, stiffness: 120, mass: 1 },
} as const;

export type EditStyle = {
  id: EditStyleId;
  label: string;
  /** One line on the settings card. */
  blurb: string;
  /** False = the engine is off (classic). */
  pro: boolean;
  /**
   * Pacing: a pattern interrupt (punch-in, punch-out) every `interrupt` seconds, cycling through `rhythm` (multipliers
   * of the base gap) so the beat is never a metronome. Beats land on a word's start, never mid-word.
   */
  pacing: { interrupt: [number, number]; rhythm: number[]; minGap: number };
  /** Punch-in zoom of a beat (1.08 = 108%), how long it eases in (frames), and the easing. */
  punch: { scale: number; frames: number; ease: EaseId };
  /** The opening: starts zoomed in by `scale` and snaps to 100% over `frames` (hook-first: no fade from black). */
  hook: { scale: number; frames: number };
  /** Slow Ken Burns zoom over each scene (0.03 = +3% across the scene), so a held frame never sits still. */
  kenBurns: number;
  /** The caption style this preset uses unless the creator picked another. */
  captions: CaptionStyleId;
  /** Words to emphasize in captions: numbers, ALL-CAPS words and the line's cue word. */
  emphasis: boolean;
};

export const EDIT_STYLES: Record<EditStyleId, EditStyle> = {
  classic: {
    id: "classic",
    label: "Classic",
    blurb: "The original look: no punch-ins, boxed captions",
    pro: false,
    pacing: { interrupt: [0, 0], rhythm: [1], minGap: 0 },
    punch: { scale: 1, frames: 0, ease: "out" },
    hook: { scale: 1, frames: 0 },
    kenBurns: 0,
    captions: "box",
    emphasis: false,
  },
  clean: {
    id: "clean",
    label: "Clean",
    blurb: "Calm pacing, clear captions: for teaching",
    pro: true,
    pacing: { interrupt: [2, 3], rhythm: [1, 0.8, 1.2, 0.9], minGap: 1.5 },
    punch: { scale: 1.06, frames: 8, ease: "out" },
    hook: { scale: 1.12, frames: 10 },
    kenBurns: 0.025,
    captions: "pop",
    emphasis: true,
  },
  energetic: {
    id: "energetic",
    label: "Energetic",
    blurb: "Fast punch-ins, bold popping captions",
    pro: true,
    pacing: { interrupt: [1.5, 2.5], rhythm: [1, 0.7, 1.3, 0.8, 1.1], minGap: 1.2 },
    punch: { scale: 1.1, frames: 5, ease: "punch" },
    hook: { scale: 1.2, frames: 8 },
    kenBurns: 0.035,
    captions: "outline",
    emphasis: true,
  },
  cinematic: {
    id: "cinematic",
    label: "Cinematic",
    blurb: "Slow, smooth moves and minimal captions",
    pro: true,
    pacing: { interrupt: [3.5, 4], rhythm: [1, 1.2, 0.9], minGap: 2.2 },
    punch: { scale: 1.04, frames: 14, ease: "gentle" },
    hook: { scale: 1.08, frames: 16 },
    kenBurns: 0.05,
    captions: "karaoke",
    emphasis: false,
  },
  storytelling: {
    id: "storytelling",
    label: "Storytelling",
    blurb: "Steady rhythm that follows the voice",
    pro: true,
    pacing: { interrupt: [3, 4], rhythm: [1.1, 0.9, 1, 1.25, 0.85], minGap: 1.8 },
    punch: { scale: 1.05, frames: 10, ease: "inOut" },
    hook: { scale: 1.1, frames: 12 },
    kenBurns: 0.04,
    captions: "karaoke",
    emphasis: true,
  },
};

export type CaptionStyle = {
  id: CaptionStyleId;
  label: string;
  /** A box behind the phrase (the classic look). */
  box: boolean;
  /** The active word: a colored pill behind it, or its text in the accent color. */
  active: "pill" | "color";
  /** How much the active word pops when it is said (1 = no pop). */
  pop: number;
  /** A dark stroke and shadow around the letters, readable over any art. */
  stroke: boolean;
  /** Words not yet said: dimmed (opacity) or hidden (word-by-word reveal). */
  upcoming: "dim" | "hide";
};

export const CAPTION_STYLES: Record<CaptionStyleId, CaptionStyle> = {
  box: { id: "box", label: "Box", box: true, active: "pill", pop: 1, stroke: false, upcoming: "dim" },
  pop: { id: "pop", label: "Pop", box: true, active: "pill", pop: 1.12, stroke: false, upcoming: "dim" },
  karaoke: { id: "karaoke", label: "Karaoke", box: false, active: "color", pop: 1.06, stroke: true, upcoming: "dim" },
  outline: { id: "outline", label: "Bold outline", box: false, active: "color", pop: 1.18, stroke: true, upcoming: "hide" },
};

export const isEditStyleId = (v: unknown): v is EditStyleId => typeof v === "string" && (EDIT_STYLE_IDS as readonly string[]).includes(v);
export const isCaptionStyleId = (v: unknown): v is CaptionStyleId => typeof v === "string" && (CAPTION_STYLE_IDS as readonly string[]).includes(v);

/** The style an episode renders with: its own, else classic (every video made before E31). */
export const editStyleOf = (id: unknown): EditStyle => EDIT_STYLES[isEditStyleId(id) ? id : "classic"];

/** The caption style an episode renders with: the creator's pick, else its editing style's. */
export const captionStyleOf = (style: EditStyle, id: unknown): CaptionStyle => CAPTION_STYLES[isCaptionStyleId(id) ? id : style.captions];

/** Text in Devanagari (Hindi): captions give it a taller line and a font that has its glyphs. */
/** E61: Arabic (and Hebrew) captions are laid out right to left. */
export const isRtl = (text: string): boolean => /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(text);
/** E61: Chinese, Japanese and Thai have no spaces between words, so a long phrase must be allowed to break inside. */
export const hasNoSpaces = (text: string): boolean => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(text);
export const hasDevanagari = (text: string): boolean => /[ऀ-ॿ]/.test(text);
