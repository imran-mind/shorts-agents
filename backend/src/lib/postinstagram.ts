// E54 S54.3 (#219): a Reel, one picture, or a carousel. Instagram fetches each file by a short-lived link, then it
// is published once it says the files are ready.
import type { AppPost } from "../api/types.ts";
import type { IgConnection } from "./igconnect.ts";
import { createContainer, createImageContainer, permalinkOf, postsLeft, publishContainer, waitForContainer } from "./instagramPublish.ts";
import { cardsOf } from "./cards.ts";
import { beforePublish } from "./postfail.ts";
import type { Sender } from "./poster.ts";

export interface InstagramAccount {
  connection: IgConnection;
  /** A link Instagram can open: picture n, or the video (-1). */
  link(post: AppPost, n: number): string;
}

export function instagramSender(open: (userId: string) => Promise<InstagramAccount | null>, deps: { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> } = {}): Sender {
  return {
    ready: async (userId) => !!(await open(userId)),
    async send(userId, post) {
      const account = await open(userId);
      if (!account) throw new Error("Instagram is not connected");
      const { igUserId, token } = account.connection;
      const ig = { igUserId, token, ...(deps.fetch ? { fetch: deps.fetch } : {}) };
      // Nothing is published until the last call, so a passing problem before it is safe to try again.
      const containerId = await beforePublish(async () => {
        const ready = (containerId: string) => waitForContainer({ containerId, token, ...deps });
        if ((await postsLeft(igUserId, token, deps.fetch)) < 1) throw new Error("Instagram's daily limit for this account is reached. Try again tomorrow.");
        const caption = post.text.instagram ?? "";
        let containerId: string;
        if (post.kind === "video") containerId = await createContainer({ ...ig, videoUrl: account.link(post, -1), caption, isAiGenerated: post.aiLabel });
        else {
          const pictures = cardsOf(post, "").length;
          if (!pictures) throw new Error("This post has no picture for Instagram");
          const image = (n: number, more: Record<string, string>) => createImageContainer({ ...ig, form: { image_url: account.link(post, n), ...more } });
          if (pictures === 1) containerId = await image(0, { caption, ...(post.aiLabel ? { is_ai_generated: "true" } : {}) });
          else {
            const children: string[] = [];
            for (let n = 0; n < Math.min(pictures, 10); n++) children.push(await image(n, { is_carousel_item: "true" }));
            for (const child of children) await ready(child);
            containerId = await createImageContainer({ ...ig, form: { media_type: "CAROUSEL", children: children.join(","), caption } });
          }
        }
        await ready(containerId);
        return containerId;
      });
      const mediaId = await publishContainer({ ...ig, containerId });
      return { ref: mediaId, url: await permalinkOf(mediaId, token, deps.fetch).catch(() => "") };
    },
    find: async () => "unknown",
  };
}
