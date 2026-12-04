// Contact sheet: the episode frozen at n evenly spaced frames, tiled into one still for review.
import { AbsoluteFill, Freeze } from "remotion";
import { Episode } from "./Episode.tsx";
import { FPS, HEIGHT, WIDTH } from "./layout.ts";
import { GAP, grid, LABEL_H, sheetFrames, TILE_H, TILE_SCALE, TILE_W } from "./sheetLayout.ts";
import { lineAt } from "./timeline.ts";
import type { EpisodeProps } from "./types.ts";

export type SheetProps = { episode: EpisodeProps; total: number; n: number };

export const Sheet: React.FC<SheetProps> = ({ episode, total, n }) => {
  const frames = sheetFrames(total, n);
  const { cols } = grid(frames.length);
  return (
    <AbsoluteFill style={{ background: "#FFFFFF", padding: GAP, display: "flex", flexDirection: "row", flexWrap: "wrap", gap: GAP, alignContent: "flex-start", width: cols * (TILE_W + GAP) + GAP }}>
      {frames.map((f) => (
        <div key={f} style={{ width: TILE_W, height: TILE_H + LABEL_H }}>
          <div style={{ width: TILE_W, height: TILE_H, overflow: "hidden", position: "relative" }}>
            <div style={{ width: WIDTH, height: HEIGHT, transform: `scale(${TILE_SCALE})`, transformOrigin: "top left", position: "absolute" }}>
              <Freeze frame={f}>
                <Episode {...episode} />
              </Freeze>
            </div>
          </div>
          <div style={{ height: LABEL_H, fontSize: 22, fontFamily: "Consolas, monospace", color: "#333", display: "flex", alignItems: "center", justifyContent: "center" }}>
            {(f / FPS).toFixed(1)}s · line {lineAt(episode.timing, f / FPS)}
          </div>
        </div>
      ))}
    </AbsoluteFill>
  );
};
