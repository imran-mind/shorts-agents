// Shared building blocks for scenes: the art area, entrance and cue animations, cards, text sizing.
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { PropsOf, SceneName } from "../../../src/lib/scenes.ts";
import { ART_BOTTOM, ART_TOP, MARGIN } from "../layout.ts";
import type { Theme } from "../theme.ts";

/** What every scene component receives. `cue` is the frame (from the scene's start) of the cue word. */
export type SceneProps<N extends SceneName> = {
  props: PropsOf<N>;
  theme: Theme;
  cue: number;
  duration: number;
};

/**
 * Entrance: 0.94 → 1 scale, fully opaque from frame 0, so the main object is visible at once
 * and no frame is ever empty.
 */
export function useEnter(): { transform: string } {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame, fps, config: { damping: 14, stiffness: 160 } });
  return { transform: `scale(${interpolate(s, [0, 1], [0.94, 1])})` };
}

/** 0 before the cue word, then springs to 1. */
export function useCue(cue: number, damping = 12): number {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - cue, fps, config: { damping, stiffness: 170 } });
}

/** A slow drift so held frames never look frozen. */
export function useDrift(amplitude = 6): number {
  const frame = useCurrentFrame();
  return Math.sin(frame / 22) * amplitude;
}

/** The area above the captions where all art lives. */
export const ArtArea: React.FC<{ children: React.ReactNode; gap?: number; style?: React.CSSProperties }> = ({ children, gap = 48, style }) => (
  <div
    style={{
      position: "absolute",
      top: ART_TOP,
      left: MARGIN,
      right: MARGIN,
      height: ART_BOTTOM - ART_TOP,
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      gap,
      ...style,
    }}
  >
    {children}
  </div>
);

export const cardStyle = (theme: Theme, extra?: React.CSSProperties): React.CSSProperties => ({
  background: theme.card,
  color: theme.cardFg,
  border: `${theme.borderWidth}px solid ${theme.border}`,
  borderRadius: theme.radius,
  boxShadow: theme.shadow,
  ...extra,
});

/** A font size that keeps `text` on a few lines: big for short text, smaller for long. */
export function fitFont(text: string, sizes: [number, number, number] = [150, 112, 84]): number {
  const n = text.length;
  return n <= 14 ? sizes[0] : n <= 28 ? sizes[1] : sizes[2];
}

/** A small rounded label (badges, verdicts). */
export const Pill: React.FC<{ text: string; color: string; fg: string; size?: number; style?: React.CSSProperties }> = ({
  text, color, fg, size = 52, style,
}) => (
  <div
    style={{
      background: color,
      color: fg,
      fontSize: size,
      fontWeight: 900,
      padding: `${size * 0.25}px ${size * 0.6}px`,
      borderRadius: size,
      whiteSpace: "nowrap",
      ...style,
    }}
  >
    {text}
  </div>
);
