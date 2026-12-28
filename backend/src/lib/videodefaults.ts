// E58 S58.4 (#244): what every new video follows, from Settings → Video, turned into values the engine knows.
import type { AppSettings, PostPlatform } from "../api/types.ts";
import { CAPTION_STYLE_IDS, EDIT_STYLE_IDS } from "./editing.ts";
import { VIDEO_THEMES } from "./ownscript.ts";
import { VIDEO_LENGTHS } from "./storyjob.ts";

const one = <T extends string>(list: readonly T[], value: unknown, fallback: T): T => list.find((x) => x === value) ?? fallback;

export function videoDefaults(video: AppSettings["video"]): { seconds: (typeof VIDEO_LENGTHS)[number]; theme: (typeof VIDEO_THEMES)[number]; captions: (typeof CAPTION_STYLE_IDS)[number]; editing: (typeof EDIT_STYLE_IDS)[number]; layout: "reel" | "desktop"; platforms: PostPlatform[] } {
  return {
    seconds: VIDEO_LENGTHS.reduce((a, b) => (Math.abs(b - video.seconds) < Math.abs(a - video.seconds) ? b : a)),
    theme: one(VIDEO_THEMES, video.theme, VIDEO_THEMES[0]),
    captions: one(CAPTION_STYLE_IDS, video.captions, CAPTION_STYLE_IDS[0]),
    editing: one(EDIT_STYLE_IDS, video.editStyle, "clean"),
    layout: video.aspect === "16:9" ? "desktop" : "reel",
    platforms: video.platforms,
  };
}
