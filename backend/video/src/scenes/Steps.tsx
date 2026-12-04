// 2–4 steps top to bottom, all visible from the start. Cue: they light up one after another.
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { Icon } from "./icons.tsx";
import { ArtArea, cardStyle, useEnter, type SceneProps } from "./kit.tsx";

export const Steps: React.FC<SceneProps<"Steps">> = ({ props, theme, cue, duration }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = useEnter();
  const n = props.steps.length;
  // Spread the steps between the cue and the end of the line, at most 0.6 s apart.
  const spacing = Math.max(4, Math.min(Math.round(0.6 * fps), Math.floor((duration - cue) / n)));
  return (
    <ArtArea gap={0}>
      <div style={{ ...enter, display: "flex", flexDirection: "column", alignItems: "center", width: "100%" }}>
        {props.steps.map((step, i) => {
          const on = interpolate(frame, [cue + i * spacing, cue + i * spacing + 6], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });
          return (
            <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: "100%" }}>
              <div
                style={cardStyle(theme, {
                  width: "92%",
                  padding: "34px 40px",
                  display: "flex",
                  alignItems: "center",
                  gap: 32,
                  opacity: interpolate(on, [0, 1], [0.5, 1]),
                  borderColor: on > 0.5 ? theme.accent : theme.border,
                  transform: `scale(${interpolate(on, [0, 1], [0.97, 1])})`,
                })}
              >
                <div
                  style={{
                    width: 96,
                    height: 96,
                    borderRadius: 48,
                    flexShrink: 0,
                    background: on > 0.5 ? theme.accent : theme.muted,
                    color: theme.bg,
                    fontSize: 56,
                    fontWeight: 900,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {i + 1}
                </div>
                <div style={{ fontSize: 64, fontWeight: 800, lineHeight: 1.1 }}>{step}</div>
              </div>
              {i < n - 1 && (
                <div style={{ transform: "rotate(90deg)", margin: "6px 0", opacity: interpolate(on, [0, 1], [0.4, 1]) }}>
                  <Icon name="arrow" size={n > 3 ? 70 : 96} color={theme.accent} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </ArtArea>
  );
};
