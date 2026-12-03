// Research agent. S2.2: my channel's normal. The run() step comes with outlier discovery (S2.3).
import type { ChannelStats } from "../lib/schemas.ts";
import { median, multiple } from "../lib/stats.ts";
import type { Store } from "../lib/store.ts";
import type { YouTube } from "../lib/youtube.ts";

export interface ResearchDeps {
  store: Pick<Store, "cfg" | "channelStats" | "today">;
  yt: Pick<YouTube, "channelByHandle" | "lastShorts">;
}

/**
 * Measures my channel: its last `research.lastN` Shorts, and my normal, the median views
 * of the newest `analytics.normalOverLast` of them. Saves and returns channel-stats.json.
 * A channel with no Shorts yet gets `median: null`.
 */
export async function measureMyChannel({ store, yt }: ResearchDeps): Promise<NonNullable<ChannelStats>> {
  const cfg = store.cfg();
  const handle = cfg.handle.trim();
  if (!handle || handle.includes("[")) throw new Error('Set your channel handle in config.json ("handle": "@yourhandle")');

  const channel = await yt.channelByHandle(handle);
  if (!channel) throw new Error(`No YouTube channel has the handle ${handle}: check "handle" in config.json`);

  const shorts = await yt.lastShorts(channel.uploadsPlaylistId, cfg.research.lastN, cfg.research.maxSeconds);
  const basedOn = shorts.slice(0, cfg.analytics.normalOverLast);
  const normal = median(basedOn.map((v) => v.views));

  const stats = {
    date: store.today(),
    handle,
    channelId: channel.id,
    median: normal,
    basedOn: basedOn.length,
    shorts: shorts.map((v) => ({
      id: v.id,
      title: v.title,
      views: v.views,
      multiple: multiple(v.views, normal),
      publishedAt: v.publishedAt,
    })),
  };
  store.channelStats.set(stats);
  return stats;
}
