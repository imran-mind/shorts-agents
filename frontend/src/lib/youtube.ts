// E19: what the YouTube part of Connections says: the site's shared app (just Connect YouTube) or the user's own.
import type { GoogleApp } from "@contract";

/** The one line above Connect YouTube. */
export function youtubeLine(g: GoogleApp | undefined, connected: boolean): string {
  if (connected) return g?.using === "own" ? "YouTube connected with your own Google app" : g?.shared ? "YouTube connected with the site's app" : "YouTube connected";
  if (g?.own.oauth) return "Your YouTube app is saved: press Connect YouTube";
  if (g?.shared) return "Sign in with Google and tick every box: Shorts Agent researches, uploads (only what you approve) and reads your stats. No keys needed.";
  return "Add your YouTube app keys, then press Connect YouTube";
}
