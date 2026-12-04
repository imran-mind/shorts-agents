// A number. Cue: it counts from `from` to `to` over about a second.
import { interpolate, useCurrentFrame, useVideoConfig, Easing } from "remotion";
import { ArtArea, useCue, useDrift, useEnter, type SceneProps } from "./kit.tsx";

/** 1234567 → "1,234,567"; keeps one decimal when the target has one. */
export function formatCount(value: number, decimals: number): string {
  return value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export const NumberCounter: React.FC<SceneProps<"NumberCounter">> = ({ props, theme, cue }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = useEnter();
  const pop = useCue(cue + fps, 8); // a small pop when the count lands
  const drift = useDrift(4);
  const progress = interpolate(frame, [cue, cue + fps], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });
  const decimals = Number.isInteger(props.to) && Number.isInteger(props.from) ? 0 : 1;
  const value = formatCount(props.from + (props.to - props.from) * progress, decimals);
  const shown = `${props.prefix ?? ""}${value}${props.suffix ?? ""}`;
  return (
    <ArtArea>
      <div
        style={{
          ...enter,
          fontSize: shown.length <= 6 ? 260 : shown.length <= 9 ? 190 : 140,
          fontWeight: 900,
          color: theme.accent,
          textShadow: theme.glow,
          fontVariantNumeric: "tabular-nums",
          translate: `0 ${drift}px`,
          scale: String(interpolate(pop, [0, 0.5, 1], [1, 1.06, 1])),
        }}
      >
        {shown}
      </div>
      <div style={{ fontSize: 76, fontWeight: 800, color: theme.fg, textAlign: "center", lineHeight: 1.1 }}>{props.label}</div>
    </ArtArea>
  );
};
