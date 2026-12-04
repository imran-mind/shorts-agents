// A short statement, big. Cue: the subtitle slides in.
import { interpolate } from "remotion";
import { ArtArea, fitFont, useCue, useDrift, useEnter, type SceneProps } from "./kit.tsx";

export const BigText: React.FC<SceneProps<"BigText">> = ({ props, theme, cue }) => {
  const enter = useEnter();
  const c = useCue(cue);
  const drift = useDrift(4);
  return (
    <ArtArea>
      <div
        style={{
          ...enter,
          fontSize: fitFont(props.text),
          fontWeight: 900,
          lineHeight: 1.05,
          textAlign: "center",
          color: theme.fg,
          textShadow: theme.glow,
          translate: `0 ${drift}px`,
        }}
      >
        {props.text}
      </div>
      {props.sub && (
        <div
          style={{
            opacity: c,
            transform: `translateY(${interpolate(c, [0, 1], [40, 0])}px)`,
            fontSize: 64,
            fontWeight: 700,
            color: theme.accent,
            textAlign: "center",
            textShadow: theme.glow,
          }}
        >
          {props.sub}
        </div>
      )}
    </ArtArea>
  );
};
