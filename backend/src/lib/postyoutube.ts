// E54 S54.2 (#218): posts a video to YouTube. It is uploaded at its time, public, so nothing of it is there before.
import type { AppPost } from "../api/types.ts";
import type { Sender } from "./poster.ts";
import type { Uploader } from "./youtube.ts";

export interface YouTubeAccount {
  uploader: Uploader;
  /** The post's finished video on this computer, its cover and search tags. */
  video(post: AppPost): Promise<{ file: string; cover: string | null; tags: string[] }>;
}

/** `open` answers null when this user has no YouTube connected. */
export function youtubeSender(open: (userId: string) => Promise<YouTubeAccount | null>): Sender {
  return {
    ready: async (userId) => !!(await open(userId)),
    async send(userId, post) {
      const account = await open(userId);
      if (!account) throw new Error("YouTube is not connected");
      const { file, cover, tags } = await account.video(post);
      // YouTube refuses < and > and titles over 100 characters.
      const clean = (s: string) => s.replace(/[<>]/g, "");
      const description = clean(post.text.youtube ?? "");
      const title = clean(post.title || description.split("\n")[0] || "Video").slice(0, 100);
      const id = await account.uploader.upload({ file, title, description, tags, publishAt: null, public: true, madeForKids: false, syntheticMedia: post.aiLabel });
      // The video is up: a refused cover (an unverified channel) must not call it failed, or it is uploaded twice.
      if (cover) await account.uploader.setThumbnail(id, cover).catch((e: unknown) => console.error("cover refused:", e instanceof Error ? e.message : e));
      return { url: `https://youtu.be/${id}` };
    },
    // YouTube can't be asked about one of our sends: the user looks before anything goes again.
    find: async () => "unknown",
  };
}
