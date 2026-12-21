// Instagram formats (epic #123, story #130): a Reel is 9:16 and within Instagram's length limits. A 16:9 video is not
// letterboxed or cropped here: the creator switches it to 9:16 with the layout switch (Make it 9:16, S22.7), which re-renders
// the same script with the reframed scenes. Only Instagram is blocked; YouTube publishes what it always did.
import { IG_REEL } from "./instagramPublish.ts";

/** Why this video can't go to Instagram as a Reel, or null when it can. Says what to do. */
export function reelProblem(o: { layout: string; seconds: number | null }): string | null {
  if (o.layout === "desktop") return "This video is 16:9 and Instagram Reels are 9:16: press Make it 9:16 on the draft, then publish to Instagram again";
  if (o.seconds === null) return null; // length not known yet: Instagram checks it when it fetches the file
  if (o.seconds < IG_REEL.minSeconds) return `This video is ${Math.round(o.seconds)} s; Instagram Reels need at least ${IG_REEL.minSeconds} s`;
  if (o.seconds > IG_REEL.maxSeconds) return `This video is ${Math.round(o.seconds / 60)} min; Instagram Reels can be up to ${IG_REEL.maxSeconds / 60} min through the API`;
  return null;
}
