// A question with a big "?". Cue: the "?" shakes.
import { interpolate, useCurrentFrame } from "remotion";
import { ArtArea, cardStyle, fitFont, useCue, useEnter, useWide, type SceneProps } from "./kit.tsx";

export const QuestionCard: React.FC<SceneProps<"QuestionCard">> = ({ props, theme, cue }) => {
  const frame = useCurrentFrame();
  const enter = useEnter();
  const wide = useWide();
  const c = useCue(cue, 6);
  const shake = frame >= cue ? Math.sin((frame - cue) * 1.4) * interpolate(c, [0, 1], [14, 0]) * (1 - c) * 2 : 0;
  return (
    <ArtArea row>
      <div
        style={cardStyle(theme, {
          ...enter,
          width: 340,
          height: 340,
          borderRadius: 170,
          background: theme.accent,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 250,
          fontWeight: 900,
          color: theme.bg,
          rotate: `${shake}deg`,
        })}
      >
        ?
      </div>
      <div style={{ fontSize: fitFont(props.question, [110, 92, 74]), fontWeight: 900, textAlign: wide ? "left" : "center", maxWidth: wide ? 1500 : undefined, color: theme.fg, lineHeight: 1.1, textShadow: theme.glow }}>
        {props.question}
      </div>
    </ArtArea>
  );
};
