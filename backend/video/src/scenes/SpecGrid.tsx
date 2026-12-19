// E38 (issue #89), 3D Gadget Showcase: the end card, every featured spec in a grid (2 columns on a reel, 4 on a wide
// frame). Cue: the cells light up one after another.
import { interpolate } from "remotion";
import { ArtArea, cardStyle, useCue, useEnter, useWide, type SceneProps } from "./kit.tsx";

export const SpecGrid: React.FC<SceneProps<"SpecGrid">> = ({ props, theme, cue }) => {
  const enter = useEnter();
  const wide = useWide();
  const cols = wide ? Math.min(4, props.specs.length) : 2;
  return (
    <ArtArea gap={40}>
      <div style={{ ...enter, fontSize: props.title.length <= 18 ? 96 : 72, fontWeight: 900, color: theme.fg, textAlign: "center", textShadow: theme.glow }}>{props.title}</div>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 28, width: "100%" }}>
        {props.specs.map((s, i) => (
          <Cell key={i} name={s.name} value={s.value} at={cue + i * 5} theme={theme} />
        ))}
      </div>
    </ArtArea>
  );
};

const Cell: React.FC<{ name: string; value: string; at: number; theme: SceneProps<"SpecGrid">["theme"] }> = ({ name, value, at, theme }) => {
  const on = useCue(at, 14);
  return (
    <div style={cardStyle(theme, { padding: "24px 28px", borderColor: on > 0.5 ? theme.accent : theme.border, transform: `scale(${interpolate(on, [0, 1], [0.96, 1])})` })}>
      <div style={{ fontSize: 40, fontWeight: 700, color: theme.muted }}>{name}</div>
      <div style={{ fontSize: value.length <= 12 ? 64 : 48, fontWeight: 900, color: on > 0.5 ? theme.accent : theme.cardFg, lineHeight: 1.1 }}>{value}</div>
    </div>
  );
};
