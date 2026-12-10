// One big icon with a label. Cue: the badge pops on and the icon pulses.
import { interpolate } from "remotion";
import { Icon } from "./icons.tsx";
import { ArtArea, Pill, cardStyle, useCue, useDrift, useEnter, useWide, type SceneProps } from "./kit.tsx";

export const IconPop: React.FC<SceneProps<"IconPop">> = ({ props, theme, cue }) => {
  const enter = useEnter();
  const wide = useWide();
  const c = useCue(cue, 8);
  const drift = useDrift(8);
  const pulse = interpolate(c, [0, 0.5, 1], [1, 1.08, 1]);
  return (
    <ArtArea row>
      <div style={{ ...enter, position: "relative", translate: `0 ${drift}px` }}>
        <div
          style={cardStyle(theme, {
            width: 520,
            height: 520,
            borderRadius: 260,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transform: `scale(${pulse})`,
          })}
        >
          <Icon name={props.icon} size={320} color={theme.accent} />
        </div>
        {props.badge && (
          <Pill
            text={props.badge}
            color={theme.accent2}
            fg="#FFFFFF"
            size={60}
            style={{ position: "absolute", top: -10, right: -60, transform: `scale(${c}) rotate(8deg)` }}
          />
        )}
      </div>
      <div style={{ fontSize: wide ? 110 : 88, fontWeight: 900, color: theme.fg, textAlign: wide ? "left" : "center", maxWidth: wide ? 1300 : undefined, textShadow: theme.glow }}>{props.label}</div>
    </ArtArea>
  );
};
