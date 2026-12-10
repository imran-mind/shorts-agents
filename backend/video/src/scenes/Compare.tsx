// Two things side by side. Cue: the winner lights up with a check, the other dims with a cross.
import { interpolate } from "remotion";
import type { PropsOf } from "../../../src/lib/scenes.ts";
import type { Theme } from "../theme.ts";
import { Icon } from "./icons.tsx";
import { ArtArea, cardStyle, useCue, useEnter, useWide, type SceneProps } from "./kit.tsx";

type Side = PropsOf<"Compare">["left"];

const Card: React.FC<{ side: Side; theme: Theme; state: "win" | "lose" | "even"; c: number }> = ({ side, theme, state, c }) => {
  const dim = state === "lose" ? interpolate(c, [0, 1], [1, 0.45]) : 1;
  const lift = state === "win" ? interpolate(c, [0, 1], [0, -24]) : 0;
  const border = state === "win" ? theme.good : state === "lose" ? theme.bad : theme.border;
  return (
    <div
      style={cardStyle(theme, {
        width: 430,
        minHeight: 640,
        padding: 36,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 28,
        opacity: dim,
        transform: `translateY(${lift}px)`,
        borderColor: c > 0.05 ? border : theme.border,
        position: "relative",
      })}
    >
      <Icon name={side.icon} size={200} color={theme.accent} />
      <div style={{ fontSize: 64, fontWeight: 900, textAlign: "center", lineHeight: 1.05 }}>{side.label}</div>
      <div style={{ fontSize: 42, fontWeight: 600, textAlign: "center", color: theme.muted, lineHeight: 1.2 }}>{side.note}</div>
      {state !== "even" && (
        <div
          style={{
            position: "absolute",
            top: -50,
            right: -30,
            width: 110,
            height: 110,
            borderRadius: 55,
            background: state === "win" ? theme.good : theme.bad,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transform: `scale(${c})`,
          }}
        >
          <Icon name={state === "win" ? "check" : "cross"} size={70} color="#FFFFFF" strokeWidth={12} />
        </div>
      )}
    </div>
  );
};

export const Compare: React.FC<SceneProps<"Compare">> = ({ props, theme, cue }) => {
  const enter = useEnter();
  const c = useCue(cue);
  const wide = useWide(); // E22: on a wide frame "VS" sits between the cards
  const vs = <div style={{ fontSize: 72, fontWeight: 900, color: theme.accent, textShadow: theme.glow, alignSelf: "center" }}>VS</div>;
  const state = (side: "left" | "right") => (props.winner === "none" ? "even" : props.winner === side ? "win" : "lose");
  return (
    <ArtArea>
      <div style={{ ...enter, display: "flex", gap: wide ? 90 : 60, alignItems: "stretch" }}>
        <Card side={props.left} theme={theme} state={state("left")} c={c} />
        {wide && vs}
        <Card side={props.right} theme={theme} state={state("right")} c={c} />
      </div>
      {!wide && vs}
    </ArtArea>
  );
};
