// The music bed: looped under the voice, ducked while speaking, faded in and out.
import { Html5Audio, staticFile, useVideoConfig } from "remotion";
import { TAIL_SECONDS } from "./layout.ts";
import { musicVolume } from "./timeline.ts";
import type { Timing } from "./types.ts";

export const Music: React.FC<{ file: string; timing: Timing }> = ({ file, timing }) => {
  const { fps } = useVideoConfig();
  const total = timing.duration + TAIL_SECONDS;
  return <Html5Audio src={staticFile(`music/${file}`)} loop volume={(f) => musicVolume(timing, f / fps, total)} />;
};
