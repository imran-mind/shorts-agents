// E31 (issue #15): the virtual camera over the art: the hook's opening punch, punch-ins and punch-outs on the beats
// (pattern interrupts on word starts) and a slow Ken Burns zoom, so no frame sits still. Captions and the background
// stay outside it. With the classic style it renders its children untouched.
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { EASES } from "../../src/lib/editing.ts";
import { useLayout } from "./layout.ts";
import { useEdit } from "./motion.ts";
import { zoomAt } from "./pacing.ts";
import { lineAt } from "./timeline.ts";
import type { Timing } from "./types.ts";

export const Camera: React.FC<{ timing: Timing; children: React.ReactNode }> = ({ timing, children }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { style, decisions } = useEdit();
  const { safe, height } = useLayout();
  if (!style.pro) return <>{children}</>;
  const t = frame / fps;
  const line = lineAt(timing, t);
  const span = timing.lines[line];
  const next = timing.lines[line + 1];
  const scale = zoomAt(decisions, style, EASES[style.punch.ease], t, fps, span ? { s: line === 0 ? 0 : span.s, e: next?.s ?? timing.duration } : undefined);
  // Zoom around the middle of the art area, so the art grows toward the viewer and never into the captions' band.
  const originY = ((safe.artTop + safe.artBottom) / 2 / height) * 100;
  // Clipped above the caption band: a zoomed scene never slides under the captions.
  return (
    <AbsoluteFill style={{ clipPath: `inset(0 0 ${height - safe.captionTop}px 0)` }}>
    <AbsoluteFill style={{ transform: `scale(${scale.toFixed(4)})`, transformOrigin: `50% ${originY.toFixed(2)}%`, willChange: "transform" }}>
      {children}
    </AbsoluteFill>
    </AbsoluteFill>
  );
};
