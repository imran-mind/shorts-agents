// The AI faceless story (E42): full-screen pictures with a slow camera, crossfades, and shade where the words go.
import { AbsoluteFill, Easing, Img, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { camera, FADE_FRAMES, shots } from "./kenburns.ts";
import type { Theme } from "./theme.ts";
import type { FacelessPlan, Timing } from "./types.ts";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const KenBurns: React.FC<{ index: number; image: string; duration: number }> = ({ index, image, duration }) => {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [0, Math.max(1, duration - 1)], [0, 1], { ...clamp, easing: Easing.inOut(Easing.ease) });
  const { scale, x } = camera(index, p);
  return (
    <AbsoluteFill style={{ opacity: index === 0 ? 1 : interpolate(frame, [0, FADE_FRAMES], [0, 1], clamp), overflow: "hidden" }}>
      <Img src={staticFile(image)} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `translateX(${x}%) scale(${scale})` }} />
    </AbsoluteFill>
  );
};

export const FacelessStory: React.FC<{ plan: FacelessPlan; timing: Timing; theme: Theme }> = ({ plan, timing, theme }) => {
  const times = shots(plan, timing);
  return (
    <AbsoluteFill style={{ backgroundColor: theme.bg }}>
      {plan.scenes.map((s, i) => {
        const { from, to } = times[i]!;
        return (
          <Sequence key={i} from={from} durationInFrames={to - from} name={`image ${i + 1}`}>
            <KenBurns index={i} image={s.image} duration={to - from} />
          </Sequence>
        );
      })}
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.5) 100%)" }} />
      <AbsoluteFill style={{ background: "linear-gradient(to top, rgba(0,0,0,0.75) 0%, transparent 45%)" }} />
      <div style={{ position: "absolute", top: 80, width: "100%", display: "flex", justifyContent: "center" }}>
        <div style={{ background: "rgba(0,0,0,0.55)", color: theme.fg, fontFamily: theme.font, fontSize: 30, fontWeight: 600, padding: "8px 22px", borderRadius: 30 }}>AI-generated</div>
      </div>
    </AbsoluteFill>
  );
};
