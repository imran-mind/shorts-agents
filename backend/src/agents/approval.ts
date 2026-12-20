// Approval: send the video to my Telegram with Approve / Edit / Retry / Reject buttons and pause until I decide.
// `tick` records the decision; an edit request is handled here by the edit loop (S5.6).
import { scriptSchema } from "../lib/schemas.ts";
import { shown } from "../lib/scriptCheck.ts";
import { nextSlot, slotLabel } from "../lib/schedule.ts";
import { store as defaultStore, type Run, type Store } from "../lib/store.ts";
import { telegramFromEnv, type Button, type Telegram } from "../lib/telegram.ts";
import { Paused } from "../pipeline.ts";
import { blobFromEnv, type BlobStore } from "../lib/blob.ts";
import { userIdOf } from "../lib/db.ts";
import { saveToBlob, uploadKey } from "../lib/videofiles.ts";
import { takeEarly } from "../lib/early.ts";
import { editEpisode } from "./edit.ts";
import { relayoutEpisode } from "./relayout.ts";
import type { LayoutId } from "../lib/layouts.ts";

/** retry = make the video again from the same script; relayout (S22.7) = render it in another layout; rejected = never publish this episode. */
export type ApprovalStatus = "asked" | "edit-asked" | "edit" | "approved" | "retry" | "relayout" | "rejected";
export interface Approval {
  episode: string;
  version: number;
  status: ApprovalStatus;
  channel: "telegram" | "local";
  askedAt?: string;
  messageId?: number;
  decidedAt?: string;
  by?: "telegram" | "cli" | "dashboard" | "config";
  editRequest?: string;
  /** S22.7: the layout a "relayout" switches the video to. */
  layoutTo?: LayoutId;
  /** Every request and decision, newest last. */
  history: { version: number; status: ApprovalStatus; at: string; note?: string }[];
}

export const approvalOf = (state: object) => (state as { approval?: unknown }).approval as Approval | undefined;

export const buttons = (episode: string, version: number): Button[][] => [
  [
    { text: "✅ Approve", data: `approve:${episode}:${version}` },
    { text: "✏️ Edit", data: `edit:${episode}:${version}` },
  ],
  [
    { text: "🔁 Retry", data: `retry:${episode}:${version}` },
    { text: "❌ Reject", data: `reject:${episode}:${version}` },
  ],
];

/** Steps redone by Retry: a fresh scene plan, frame check, render and cover from the same script. */
export const RETRY_STEPS = ["video", "framecheck", "cover", "approval"] as const;

/** The message under the video: what I need to decide. */
export function approvalCaption(state: Run, opts: { version: number; postAt: string; changed?: string }): string {
  const meta = state.meta as { title?: string; description?: string; hashtags?: string[] } | undefined;
  const script = scriptSchema.parse(state.script);
  const fc = state.factcheck as { pass?: boolean; sources?: unknown[]; rewrites?: unknown[] } | undefined;
  const video = state.video as { duration?: number; mood?: string; music?: string | null } | undefined;
  return [
    `${state.episode} v${opts.version} · ${meta?.title ?? script.title}`,
    ...(opts.changed ? [`What changed: ${opts.changed}`] : []),
    "",
    `Hook: ${shown(script.lines[0] ?? "")}`,
    `Fact check: ${fc?.pass ? "PASS" : "NOT PASSED"} (${fc?.sources?.length ?? 0} sources, ${fc?.rewrites?.length ?? 0} lines rewritten)`,
    `Style: ${String(state.style ?? "?")} · ${video?.duration?.toFixed(0) ?? "?"} s · ${video?.music ? `music ${video.music}` : "no music"}`,
    `Post time: ${opts.postAt}`,
    "",
    meta?.description ?? "",
    (meta?.hashtags ?? []).join(" "),
  ]
    .join("\n")
    .trim();
}

export interface ApprovalDeps {
  store: Pick<Store, "cfg">;
  tg: () => Telegram;
  now: () => Date;
  /** Applies a typed edit request and re-renders (S5.6). Returns a one-line "what changed". */
  edit?: (state: Run, request: string) => Promise<string>;
  /** S22.7: re-renders the video in another layout. Returns a one-line "what changed". */
  relayout?: (state: Run, layout: LayoutId) => Promise<string>;
  /** E15: Cloud Storage (BLOB_BUCKET), and the user whose folder the files go in. */
  blob?: () => BlobStore | null;
  userId?: string;
}

const defaultDeps: ApprovalDeps = {
  store: defaultStore,
  tg: () => telegramFromEnv(),
  now: () => new Date(),
  edit: (state, request) => editEpisode(state, request),
  relayout: (state, layout) => relayoutEpisode(state, layout),
};

export async function run(state: Run, deps: ApprovalDeps = defaultDeps): Promise<void> {
  const cfg = deps.store.cfg();
  const id = state.episode;
  if (typeof id !== "string") throw new Error("No episode in this run yet: run `step video` first");
  const now = deps.now();
  const current = approvalOf(state);

  if (!cfg.publish.requireApproval) {
    state.approval = { episode: id, version: current?.version ?? 1, status: "approved", channel: "local", by: "config", decidedAt: now.toISOString(), history: current?.history ?? [] } satisfies Approval;
    state.note(`approval: not required (publish.requireApproval is false)`);
    return;
  }
  if (current?.status === "approved") {
    state.note(`approval: ${id} v${current.version} approved (${current.by ?? "?"})`);
    return;
  }
  if (current?.status === "asked" || current?.status === "edit-asked") throw new Paused(`${id} v${current.version} is waiting for your decision`);
  if (current?.status === "rejected") throw new Paused(`${id} was rejected; it won't be published`);

  // First request, or a new version after an edit.
  let changed: string | undefined;
  if (current?.status === "edit" || current?.status === "relayout") {
    const relayout = current.status === "relayout";
    if (!(relayout ? deps.relayout : deps.edit)) throw new Error(`${relayout ? "A layout switch" : "An edit"} was requested but it isn't available`);
    try {
      changed = relayout ? await deps.relayout!(state, current.layoutTo ?? "reel") : await deps.edit!(state, current.editRequest ?? "");
    } catch (e) {
      // Tell me why, and put the current version back in front of me.
      const why = e instanceof Error ? e.message : String(e);
      const what = relayout ? "layout switch" : "edit";
      const { layoutTo: _, ...rest } = current;
      state.approval = { ...rest, status: "asked", history: [...current.history, { version: current.version, status: "asked", at: now.toISOString(), note: `${what} failed: ${why}` }] } satisfies Approval;
      state.save();
      const tg = deps.tg();
      if (tg.configured()) await tg.notify(`I couldn't make that ${what} to ${id}: ${why.slice(0, 300)}\nv${current.version} is still waiting: approve it or send another edit.`).catch(() => {});
      throw new Paused(`${what} failed (${why}); ${id} v${current.version} is waiting for your decision`);
    }
  }
  if (current?.status === "retry") changed = "made again from the same script (new scenes, frame check and render)";
  const version = (current?.version ?? 0) + 1;
  const render = state.render as { mp4?: string } | undefined;
  const meta = state.meta as { cover?: string } | undefined;
  if (!render?.mp4) throw new Error("No rendered video yet: run `step framecheck` first");
  // E15: the video goes to Cloud Storage before it's shown, so the dashboard and MongoDB have its URL.
  const blob = (deps.blob ?? (() => blobFromEnv(process.env)))();
  if (blob) {
    const userId = deps.userId ?? userIdOf(process.env);
    // S41.6: the MP4 may be uploading already (started when the render finished); used only if it's this file and version.
    const early = await takeEarly<string>(state, "upload", uploadKey(render.mp4, version, userId, id), "approval");
    await saveToBlob(state, blob, userId, version, now, early);
    state.note(`approval: ${id} v${version} stored in Cloud Storage${early ? " (uploaded while the cover was made)" : ""}`);
  }
  const postAt = slotLabel(nextSlot(cfg.publish.schedule, cfg.publish.timezone, now, { notBefore: cfg.publish.notBefore }), cfg.publish.timezone);
  const caption = approvalCaption(state, { version, postAt, changed });

  const history = [...(current?.history ?? []), { version, status: "asked" as const, at: now.toISOString(), ...(changed ? { note: changed } : {}) }];
  const tg = deps.tg();
  let approval: Approval = { episode: id, version, status: "asked", channel: "local", askedAt: now.toISOString(), history };
  if (tg.configured()) {
    try {
      const sent = await tg.sendVideo(render.mp4, caption, buttons(id, version), meta?.cover);
      approval = { ...approval, channel: "telegram", messageId: sent.messageId };
      state.note(`approval: sent ${id} v${version} to Telegram${sent.asPhoto ? " (cover only: video over 49 MB)" : ""}`);
    } catch (e) {
      state.note(`approval: Telegram send failed (${e instanceof Error ? e.message : e}); approve with \`approve ${id}\``);
    }
  } else {
    state.note(`approval: Telegram isn't set up; watch ${render.mp4} and run \`approve ${id}\``);
  }
  state.approval = approval;
  state.save();
  throw new Paused(`${id} v${version} is waiting for your decision`);
}
