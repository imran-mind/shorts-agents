// The last line: the lesson, with a check mark that says "you've got it". Cue: the check draws itself.
import { interpolate } from "remotion";
import { ArtArea, fitFont, useCue, useEnter, type SceneProps } from "./kit.tsx";

export const Takeaway: React.FC<SceneProps<"Takeaway">> = ({ props, theme, cue }) => {
  const enter = useEnter();
  const c = useCue(cue, 20);
  const draw = interpolate(c, [0, 1], [60, 0]); // stroke-dashoffset: the check draws from left to right
  return (
    <ArtArea>
      <svg width={300} height={300} viewBox="0 0 100 100" style={enter}>
        <circle cx={50} cy={50} r={42} fill="none" stroke={theme.accent} strokeWidth={8} />
        <path
          d="M30 52l14 14 26-30"
          fill="none"
          stroke={theme.accent}
          strokeWidth={10}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={60}
          strokeDashoffset={draw}
        />
      </svg>
      <div style={{ fontSize: fitFont(props.text, [120, 96, 78]), fontWeight: 900, textAlign: "center", color: theme.fg, lineHeight: 1.1, textShadow: theme.glow }}>
        {props.text}
      </div>
    </ArtArea>
  );
};
