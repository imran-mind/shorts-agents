// Style extras on top of the art: a progress bar (neon) or a chapter label (chapters). Both stay above ART_TOP.
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { TAIL_SECONDS, toFrames, useLayout } from "./layout.ts";
import type { Theme } from "./theme.ts";
import { chapterOf, lineAt } from "./timeline.ts";
import type { Timing } from "./types.ts";

export const Overlay: React.FC<{ timing: Timing; theme: Theme; lineCount: number }> = ({ timing, theme, lineCount }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { safe } = useLayout();
  // The episode's own length (not the composition's: a contact sheet is a 1-frame composition).
  const total = toFrames(timing.duration + TAIL_SECONDS);
  return (
    <>
      {theme.progressBar && (
        <div style={{ position: "absolute", top: safe.overlayTop, left: safe.margin, right: safe.margin, height: 12, borderRadius: 6, background: `${theme.fg}22` }}>
          <div
            style={{
              width: `${interpolate(frame, [0, Math.max(1, total - 1)], [0, 100], { extrapolateRight: "clamp" })}%`,
              height: "100%",
              borderRadius: 6,
              background: theme.accent,
              boxShadow: theme.glow,
            }}
          />
        </div>
      )}
      {theme.chapters && (
        <div style={{ position: "absolute", top: safe.overlayTop - 20, width: "100%", display: "flex", justifyContent: "center" }}>
          <div
            style={{
              background: theme.accent,
              color: theme.bg,
              fontFamily: theme.font,
              fontSize: 46,
              fontWeight: 900,
              letterSpacing: 2,
              textTransform: "uppercase",
              padding: "12px 34px",
              borderRadius: 40,
            }}
          >
            {chapterOf(lineAt(timing, frame / fps), lineCount)}
          </div>
        </div>
      )}
    </>
  );
};
