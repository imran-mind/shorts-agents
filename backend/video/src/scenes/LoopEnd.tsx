// The last line: text with a loop arrow, leading back into the hook. Cue: the arrow spins.
import { interpolate } from "remotion";
import { ArtArea, fitFont, useCue, useEnter, type SceneProps } from "./kit.tsx";

export const LoopEnd: React.FC<SceneProps<"LoopEnd">> = ({ props, theme, cue }) => {
  const enter = useEnter();
  const c = useCue(cue, 20);
  return (
    <ArtArea>
      <svg width={360} height={360} viewBox="0 0 100 100" style={{ ...enter, rotate: `${interpolate(c, [0, 1], [0, 360])}deg` }}>
        <path d="M78 34A32 32 0 1 0 82 56" fill="none" stroke={theme.accent} strokeWidth={9} strokeLinecap="round" />
        <path d="M66 30l14 6 4-15" fill="none" stroke={theme.accent} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div style={{ fontSize: fitFont(props.text, [120, 96, 78]), fontWeight: 900, textAlign: "center", color: theme.fg, lineHeight: 1.1, textShadow: theme.glow }}>
        {props.text}
      </div>
    </ArtArea>
  );
};
