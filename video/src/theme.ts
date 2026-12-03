// Styles as themes: colors, background and extras. Scenes draw only with these values.

export type Theme = {
  name: string;
  bg: string;
  /** Background decoration. */
  pattern: "grid" | "glow" | "stripes";
  fg: string;
  muted: string;
  accent: string;
  accent2: string;
  good: string;
  bad: string;
  card: string;
  cardFg: string;
  border: string;
  borderWidth: number;
  radius: number;
  /** CSS box-shadow for cards. */
  shadow: string;
  /** Text glow (neon), or "none". */
  glow: string;
  font: string;
  mono: string;
  /** A thin bar at the top that fills over the video. */
  progressBar: boolean;
  /** A chapter label at the top (The problem, How it works, The catch...). */
  chapters: boolean;
  /** Caption box and the highlighted word. */
  captionBg: string;
  captionFg: string;
  hiBg: string;
  hiFg: string;
};

const FONT = "'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
const MONO = "Consolas, 'Cascadia Mono', 'Courier New', monospace";

export const THEMES: Record<string, Theme> = {
  "box-world": {
    name: "box-world",
    bg: "#F4EFE6",
    pattern: "grid",
    fg: "#1E1E24",
    muted: "#6B6862",
    accent: "#FF6B35",
    accent2: "#2B59C3",
    good: "#1F9D55",
    bad: "#D7263D",
    card: "#FFFFFF",
    cardFg: "#1E1E24",
    border: "#1E1E24",
    borderWidth: 6,
    radius: 28,
    shadow: "12px 12px 0 #1E1E24",
    glow: "none",
    font: FONT,
    mono: MONO,
    progressBar: false,
    chapters: false,
    captionBg: "#FFFFFF",
    captionFg: "#1E1E24",
    hiBg: "#FF6B35",
    hiFg: "#FFFFFF",
  },
  neon: {
    name: "neon",
    bg: "#0B0D17",
    pattern: "glow",
    fg: "#F2F4FF",
    muted: "#8B90B5",
    accent: "#00E5FF",
    accent2: "#FF2E97",
    good: "#39FF9F",
    bad: "#FF4D6D",
    card: "#141830",
    cardFg: "#F2F4FF",
    border: "#00E5FF",
    borderWidth: 4,
    radius: 32,
    shadow: "0 0 40px rgba(0, 229, 255, 0.35)",
    glow: "0 0 24px rgba(0, 229, 255, 0.55)",
    font: FONT,
    mono: MONO,
    progressBar: true,
    chapters: false,
    captionBg: "rgba(11, 13, 23, 0.85)",
    captionFg: "#F2F4FF",
    hiBg: "#00E5FF",
    hiFg: "#0B0D17",
  },
  chapters: {
    name: "chapters",
    bg: "#10213A",
    pattern: "stripes",
    fg: "#FFFFFF",
    muted: "#9FB3D1",
    accent: "#FFC93C",
    accent2: "#5EE6A8",
    good: "#5EE6A8",
    bad: "#FF6B6B",
    card: "#1A3358",
    cardFg: "#FFFFFF",
    border: "#FFC93C",
    borderWidth: 5,
    radius: 24,
    shadow: "0 16px 40px rgba(0, 0, 0, 0.35)",
    glow: "none",
    font: FONT,
    mono: MONO,
    progressBar: false,
    chapters: true,
    captionBg: "rgba(10, 22, 40, 0.9)",
    captionFg: "#FFFFFF",
    hiBg: "#FFC93C",
    hiFg: "#10213A",
  },
};

/** The theme for a configured style; unknown names fall back to box-world. */
export const themeFor = (style: string): Theme => THEMES[style] ?? (THEMES["box-world"] as Theme);
