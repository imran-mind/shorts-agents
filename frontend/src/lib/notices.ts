// E25 S25.4: which video notices were closed.
import type { VideoNotice } from "@contract";

export const noticeKey = (n: VideoNotice) => `${n.id}:${n.ready ? "ready" : "stopped"}`;

/** Forgets closed notices that are gone, so a video made again after stopping is announced again. */
export const keptSeen = (seen: string[], items: VideoNotice[]) => seen.filter((k) => items.some((n) => noticeKey(n) === k));
