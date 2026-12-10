// Shared building blocks for scenes: the art area, entrance and cue animations, cards, text sizing.
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { PropsOf, SceneName } from "../../../src/lib/scenes.ts";
import { useLayout } from "../layout.ts";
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

/** A slow drift so held frames never look frozen (scaled by the layout's motion, E22). */
export function useDrift(amplitude = 6): number {
  const frame = useCurrentFrame();
  const { motion } = useLayout();
  return Math.sin(frame / 22) * amplitude * motion;
}

/** The widest a stacked scene's content gets on a wide frame, in design pixels. */
const WIDE_CONTENT = 1500;

/** True when the layout is wide (16:9) and a scene may put its parts side by side (E22). */
export const useWide = (): boolean => useLayout().art.wide;

/**
 * The area above the captions where all art lives. Scenes are designed on one type scale (the reel's); in another
 * layout the area is laid out at canvas size ÷ `art.scale` and scaled down, so text keeps its proportions to the
 * frame and the extra width is real room (never a crop or a stretch). `row`: in a wide layout, parts sit side by side.
 */
export const ArtArea: React.FC<{ children: React.ReactNode; gap?: number; style?: React.CSSProperties; row?: boolean }> = ({ children, gap = 48, style, row }) => {
  const l = useLayout();
  const { artTop, artBottom, margin } = l.safe;
  const scale = l.art.scale;
  const width = l.width - 2 * margin;
  const height = artBottom - artTop;
  const side = row && l.art.wide;
  // A wide frame keeps stacked scenes to a readable width (a code card or a sentence never spans the whole screen).
  const inner = width / scale;
  const pad = l.art.wide && !side ? Math.max(0, (inner - WIDE_CONTENT) / 2) : 0;
  return (
    <div style={{ position: "absolute", top: artTop, left: margin, width, height }}>
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: width / scale,
          height: height / scale,
          transform: scale === 1 ? undefined : `scale(${scale})`,
          transformOrigin: "top left",
          display: "flex",
          flexDirection: side ? "row" : "column",
          alignItems: "center",
          justifyContent: "center",
          gap: side ? gap * 2 : gap,
          paddingInline: pad,
          boxSizing: "border-box",
          ...style,
        }}
      >
        {children}
      </div>
    </div>
  );
};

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
