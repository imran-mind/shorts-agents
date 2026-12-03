// The generic episode: every episode renders through this one component.
import { AbsoluteFill, Sequence, useCurrentFrame } from "remotion";
import { toFrames } from "./layout.ts";
import type { EpisodeProps } from "./types.ts";

export const Episode: React.FC<EpisodeProps> = ({ script, timing }) => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ backgroundColor: "#F4EFE6", color: "#1E1E24", fontFamily: "Segoe UI, Arial, sans-serif" }}>
      {timing.lines.map((span, i) => {
        const from = i === 0 ? 0 : toFrames(span.s);
        const next = timing.lines[i + 1];
        const to = next ? toFrames(next.s) : toFrames(timing.duration) + 30;
        return (
          <Sequence key={i} from={from} durationInFrames={Math.max(1, to - from)}>
            <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: 80, fontSize: 72, fontWeight: 800, textAlign: "center" }}>
              {script.lines[i]}
            </AbsoluteFill>
          </Sequence>
        );
      })}
      <div style={{ position: "absolute", top: 60, left: 80, fontSize: 32, opacity: 0.5 }}>{(frame / 30).toFixed(1)} s</div>
    </AbsoluteFill>
  );
};
