// E51 S51.1 (#194): what the check screen's list says about each draft. Pure.
import type { AppPost } from "@contract";

export const DETAIL_WORDS = { story: "The story is ready", making: "Being made", stopped: "Stopped", check: "Needs your check", approved: "Approved" } as const;

export const approvedCount = (posts: AppPost[], extra = 0) => `${posts.filter((p) => p.detail === "approved").length} of ${posts.length + extra} approved`;

/** The draft to open: the one picked, else the first that still needs a check, else the first. */
export const openDraft = (posts: AppPost[], picked: string | null) => posts.find((p) => p.id === picked) ?? posts.find((p) => p.detail === "check") ?? posts[0] ?? null;
