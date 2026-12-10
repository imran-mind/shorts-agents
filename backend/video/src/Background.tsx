// The theme's background: a flat color plus a quiet pattern that drifts slowly.
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { useLayout } from "./layout.ts";
import type { Theme } from "./theme.ts";

export const Background: React.FC<{ theme: Theme }> = ({ theme }) => {
  const frame = useCurrentFrame();
  const shift = (frame * 0.4 * useLayout().motion) % 80; // E22: the pan's speed suits the layout
  const pattern =
    theme.pattern === "grid"
      ? {
          backgroundImage: `linear-gradient(${theme.fg}14 2px, transparent 2px), linear-gradient(90deg, ${theme.fg}14 2px, transparent 2px)`,
          backgroundSize: "80px 80px",
          backgroundPosition: `${shift}px ${shift}px`,
        }
      : theme.pattern === "glow"
        ? {
            backgroundImage: `radial-gradient(circle at ${30 + Math.sin(frame / 60) * 10}% 25%, ${theme.accent}33, transparent 45%), radial-gradient(circle at ${70 + Math.cos(frame / 70) * 10}% 70%, ${theme.accent2}2E, transparent 45%)`,
          }
        : {
            backgroundImage: `repeating-linear-gradient(135deg, ${theme.fg}0A 0 40px, transparent 40px 80px)`,
            backgroundPosition: `${shift}px 0`,
          };
  return <AbsoluteFill style={{ backgroundColor: theme.bg, ...pattern }} />;
};
