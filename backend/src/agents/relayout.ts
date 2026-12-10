// S22.7: switch a finished draft to the other layout. The script, voice, timing and scene plan stay as they are (the
// scenes lay themselves out for either frame), so there's no new script, voice or AI cost: only the episode's layout,
// the hashtags (a 16:9 video isn't a Short) and a new contact sheet, MP4 and cover. The approval step calls it and
// asks again with the next version, like an edit.
import { resolve } from "node:path";
import { isLayoutId, LAYOUTS, type LayoutId } from "../lib/layouts.ts";
import type { Meta } from "../lib/schemas.ts";
import { runLayout } from "../lib/settings.ts";
import { ROOT, store as defaultStore, type Run, type Store } from "../lib/store.ts";
import { readScript, writeScript } from "../lib/episodefiles.ts";
import { tidyMeta } from "./cover.ts";
import { exec, lastJson } from "./video.ts";

type ApprovalLike = { status?: string };
type RunLike = { approval?: unknown; layout?: unknown; render?: unknown; expired?: unknown; publish?: unknown; draft?: unknown; episode?: unknown };

/**
 * Why a run's video can't switch to `layout` now (null: it can). Only a finished video that waits for a decision:
 * not one being edited, approved, on YouTube, or deleted.
 */
export function relayoutProblem(state: object, layout: unknown, cfg: Parameters<typeof runLayout>[1]): string | null {
  const run = state as RunLike;
  if (!isLayoutId(layout)) return `Pick a layout: ${Object.keys(LAYOUTS).join(" or ")}`;
  const ep = typeof run.episode === "string" ? run.episode : "This video";
  if (!(run.render as { mp4?: string } | undefined)?.mp4) return `${ep} isn't rendered yet`;
  if (run.expired) return `${ep}'s files were deleted`;
  if (run.publish || (run.draft as { youtubeId?: string } | undefined)?.youtubeId) return `${ep} is already on YouTube`;
  const status = (run.approval as ApprovalLike | undefined)?.status;
  if (status !== "asked" && status !== "edit-asked") return `${ep} can switch layout only while it waits for your decision`;
  if (runLayout(run as Record<string, unknown>, cfg) === layout) return `${ep} is already ${LAYOUTS[layout].label} ${LAYOUTS[layout].ratio}`;
  return null;
}

/** The hashtags and tags for a layout: a Short carries #shorts (one of at most 5); a 16:9 video none. */
export function metaForLayout(meta: Meta, short: boolean): Meta {
  const tidy = tidyMeta(meta, short);
  if (!short || tidy.hashtags.some((h) => h.toLowerCase() === "#shorts")) return tidy;
  return { ...tidy, hashtags: ["#shorts", ...tidy.hashtags].slice(0, 5) };
}

export interface RelayoutDeps {
  store: Pick<Store, "cfg">;
  exec: typeof exec;
  videoDir?: string;
}

/** Re-renders the run's episode in `layout`; returns the "what changed" line for the approval message. */
export async function relayoutEpisode(state: Run, layout: LayoutId, deps: RelayoutDeps = { store: defaultStore, exec }): Promise<string> {
  const cfg = deps.store.cfg();
  const videoDir = deps.videoDir ?? resolve(ROOT, cfg.video.project);
  const id = state.episode;
  if (typeof id !== "string") throw new Error("No episode to switch");
  const script = readScript(videoDir, id);
  if (!script) throw new Error(`${id}'s script file is missing from src/scripts`);
  const from = runLayout(state, cfg);
  const to = LAYOUTS[layout];

  writeScript(videoDir, id, { ...script, layout });
  try {
    const sheet = lastJson<{ sheet: string }>(await deps.exec(process.execPath, ["scripts/sheet.mjs", id], videoDir));
    const render = lastJson<{ out: string; mb: number }>(await deps.exec(process.execPath, ["scripts/render.mjs", id], videoDir));
    const meta = state.meta as (Meta & { cover?: string; coverLine?: number }) | undefined;
    const cover = lastJson<{ cover: string; frame: number }>(await deps.exec(process.execPath, ["scripts/cover.mjs", id, String(meta?.coverLine ?? 0)], videoDir));
    state.layout = layout;
    if (state.video && typeof state.video === "object") state.video = { ...(state.video as object), layout };
    state.render = { ...(state.render as object), mp4: render.out, mb: render.mb, sheet: sheet.sheet };
    if (meta) state.meta = { ...metaForLayout(meta, to.short), cover: cover.cover, coverFrame: cover.frame };
  } catch (e) {
    writeScript(videoDir, id, { ...script, layout: from }); // the old video stays the one waiting
    throw e;
  }
  const what = `switched from ${LAYOUTS[from].ratio} to ${to.label} ${to.ratio} (same script, voice and scenes)`;
  state.note(`relayout: ${id} ${what}`);
  return what;
}
