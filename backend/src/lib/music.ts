// Music choice: a track for the plan's mood from video/public/music/<mood>/, avoiding the last 3 used.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const AUDIO = /\.(mp3|wav|m4a|ogg)$/i;

/** Tracks in public/music/<mood>/, as paths relative to public/music ("tense/drive.mp3"). */
export function tracksFor(videoDir: string, mood: string): string[] {
  const dir = join(videoDir, "public", "music", mood);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => AUDIO.test(f)).sort().map((f) => `${mood}/${f}`);
}

/**
 * A track not among the last `RECENT_TRACKS` used (`recent`, newest last; E28: a creator's recent videos never share
 * music unless the folder runs out); if all were used recently, the one used longest ago. `random` picks among the fresh ones. Null when there are no tracks.
 */
export const RECENT_TRACKS = 20;
export function pickTrack(tracks: string[], recent: string[], random: () => number = Math.random): string | null {
  if (!tracks.length) return null;
  const last3 = recent.slice(-RECENT_TRACKS);
  const fresh = tracks.filter((t) => !last3.includes(t));
  if (fresh.length) return fresh[Math.floor(random() * fresh.length)] as string;
  return tracks.toSorted((a, b) => last3.lastIndexOf(a) - last3.lastIndexOf(b))[0] as string;
}
