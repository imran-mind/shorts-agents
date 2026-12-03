// Captions: the current phrase of the spoken line, the word being said highlighted. Shown text, never under the art.
import { useCurrentFrame, useVideoConfig } from "remotion";
import { CAPTION_BOTTOM, CAPTION_TOP, MARGIN } from "./layout.ts";
import type { Theme } from "./theme.ts";
import { captionAt } from "./timeline.ts";
import type { Timing } from "./types.ts";

export const Captions: React.FC<{ timing: Timing; theme: Theme }> = ({ timing, theme }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { phrase, active } = captionAt(timing, frame / fps);
  if (!phrase.length) return null;
  const chars = phrase.reduce((n, u) => n + u.shown.length + 1, 0);
  const size = chars <= 28 ? 74 : chars <= 40 ? 64 : 56;
  return (
    <div
      style={{
        position: "absolute",
        top: CAPTION_TOP,
        height: CAPTION_BOTTOM - CAPTION_TOP,
        left: MARGIN,
        right: MARGIN,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          background: theme.captionBg,
          color: theme.captionFg,
          borderRadius: 28,
          border: theme.name === "box-world" ? `${theme.borderWidth}px solid ${theme.border}` : "none",
          padding: "18px 26px",
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: "6px 14px",
          fontFamily: theme.font,
          fontSize: size,
          fontWeight: 900,
          lineHeight: 1.15,
          maxWidth: "100%",
        }}
      >
        {phrase.map((u, i) => (
          <span
            key={i}
            style={{
              padding: "0 10px",
              borderRadius: 14,
              background: i === active ? theme.hiBg : "transparent",
              color: i === active ? theme.hiFg : theme.captionFg,
              opacity: i <= active || active === -1 ? 1 : 0.55,
            }}
          >
            {u.shown}
          </span>
        ))}
      </div>
    </div>
  );
};
