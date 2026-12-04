// A code window. Cue: the highlighted line glows and the verdict badge shows.
import { interpolate } from "remotion";
import { Icon } from "./icons.tsx";
import { ArtArea, Pill, cardStyle, useCue, useEnter, type SceneProps } from "./kit.tsx";

export const CodeBlock: React.FC<SceneProps<"CodeBlock">> = ({ props, theme, cue }) => {
  const enter = useEnter();
  const c = useCue(cue);
  const mark = props.verdict === "good" ? theme.good : props.verdict === "bad" ? theme.bad : theme.accent;
  const longest = Math.max(...props.code.map((l) => l.length), props.title.length);
  const size = longest <= 26 ? 52 : 44;
  return (
    <ArtArea>
      <div style={{ ...enter, position: "relative", width: "100%" }}>
        <div style={cardStyle(theme, { width: "100%", overflow: "hidden", padding: 0, background: "#16181F", color: "#E8E8F0" })}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "22px 30px", background: "#23262F" }}>
            {["#FF5F57", "#FEBC2E", "#28C840"].map((dot) => (
              <div key={dot} style={{ width: 26, height: 26, borderRadius: 13, background: dot }} />
            ))}
            <div style={{ marginLeft: 18, fontSize: 38, fontFamily: theme.mono, color: "#A9ADBD" }}>{props.title}</div>
          </div>
          <div style={{ padding: "26px 0" }}>
            {props.code.map((line, i) => {
              const hot = i === props.highlight;
              return (
                <div
                  key={i}
                  style={{
                    fontFamily: theme.mono,
                    fontSize: size,
                    lineHeight: 1.45,
                    padding: "0 30px",
                    whiteSpace: "pre",
                    background: hot ? `rgba(255,255,255,${interpolate(c, [0, 1], [0.04, 0.16])})` : "transparent",
                    borderLeft: `10px solid ${hot && c > 0.05 ? mark : "transparent"}`,
                  }}
                >
                  {line || " "}
                </div>
              );
            })}
          </div>
        </div>
        {props.verdict !== "none" && (
          <div style={{ position: "absolute", top: -56, right: -10, transform: `scale(${c})`, display: "flex", gap: 14, alignItems: "center" }}>
            <Pill text={props.verdict === "good" ? "WORKS" : "BUG"} color={mark} fg="#FFFFFF" size={56} />
            <div style={{ background: mark, borderRadius: 46, width: 92, height: 92, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Icon name={props.verdict === "good" ? "check" : "cross"} size={60} color="#FFFFFF" strokeWidth={12} />
            </div>
          </div>
        )}
      </div>
    </ArtArea>
  );
};
