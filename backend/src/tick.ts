// tick: read my Telegram decisions, record them on the right run, and resume paused runs.
import { LAYOUTS, type LayoutId } from "./lib/layouts.ts";
import { relayoutProblem } from "./agents/relayout.ts";
import { RETRY_STEPS, approvalOf, type Approval } from "./agents/approval.ts";
import type { Run, Store } from "./lib/store.ts";
import type { TgEvent, Telegram } from "./lib/telegram.ts";

/** Runs from the last `days` days (by run ID date), newest first. */
export function recentRuns(store: Pick<Store, "allRuns" | "runState">, today: string, days = 3): Run[] {
  const from = new Date(`${today}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - days);
  const cutoff = from.toISOString().slice(0, 10);
  return store
    .allRuns()
    .filter((id) => id.slice(0, 10) >= cutoff)
    .toReversed()
    .map((id) => store.runState(id));
}

/** The newest run that made this episode. */
export function runForEpisode(store: Pick<Store, "allRuns" | "runState">, episode: string): Run | undefined {
  return store
    .allRuns()
    .toReversed()
    .map((id) => store.runState(id))
    .find((r) => r.episode === episode);
}

function decide(run: Run, a: Approval, status: Approval["status"], at: Date, extra: Partial<Approval> = {}): void {
  run.approval = { ...a, ...extra, status, history: [...a.history, { version: a.version, status, at: at.toISOString(), ...(extra.editRequest ? { note: extra.editRequest } : {}) }] };
  run.save();
}

/** Marks an episode's current version approved (for `approve <eNN>` and the dashboard). */
export function approveLocally(store: Pick<Store, "allRuns" | "runState">, episode: string, by: "cli" | "dashboard", now: Date): string {
  const run = runForEpisode(store, episode);
  if (!run) throw new Error(`No run made ${episode}`);
  const a: Approval = approvalOf(run) ?? { episode, version: 1, status: "asked", channel: "local", history: [] };
  if (a.status === "approved") return `${episode} v${a.version} was already approved`;
  decide(run, a, "approved", now, { by, decidedAt: now.toISOString() });
  run.note(`approval: ${episode} v${a.version} approved (${by})`);
  return `Approved ${episode} v${a.version}. Run \`tick\` (or \`run\`) to continue.`;
}

/**
 * S22.7: asks for a waiting video in another layout (dashboard, `relayout <eNN> <layout>`): the approval step
 * re-renders it and asks again with the next version. Throws a message the owner can act on when it can't switch.
 */
export function relayoutLocally(store: Pick<Store, "allRuns" | "runState" | "cfg">, episode: string, layout: LayoutId, now: Date): Run {
  const run = runForEpisode(store, episode);
  if (!run) throw new Error(`No run made ${episode}`);
  const problem = relayoutProblem(run, layout, store.cfg());
  if (problem) throw new Error(problem);
  const a = approvalOf(run)!;
  decide(run, a, "relayout", now, { layoutTo: layout });
  run.note(`approval: ${episode} v${a.version} to be switched to ${LAYOUTS[layout].label} ${LAYOUTS[layout].ratio}`);
  return run;
}

/** Rejects an episode's current version (dashboard): it's never published. */
export function rejectLocally(store: Pick<Store, "allRuns" | "runState">, episode: string, by: "cli" | "dashboard", now: Date, reason = ""): string {
  const run = runForEpisode(store, episode);
  if (!run) throw new Error(`No run made ${episode}`);
  const a = approvalOf(run);
  if (!a) throw new Error(`${episode} hasn't been sent for approval yet`);
  if (a.status === "rejected") return `${episode} v${a.version} was already rejected`;
  if (a.status === "approved") throw new Error(`${episode} v${a.version} is already approved`);
  const note = reason.trim().slice(0, 500);
  decide(run, a, "rejected", now, { by, decidedAt: now.toISOString() });
  if (note) {
    const r = approvalOf(run)!;
    r.history.at(-1)!.note = note;
    run.approval = r;
  }
  run.note(`approval: ${episode} v${a.version} rejected (${by})${note ? `: ${note}` : ""}`);
  return `Rejected ${episode} v${a.version}: it won't be published.`;
}

/** Runs from the last week whose video waits for my decision or my edit. */
function waitingRuns(store: Pick<Store, "allRuns" | "runState">, now: Date): Run[] {
  return recentRuns(store, now.toISOString().slice(0, 10), 7).filter((r) => {
    const s = approvalOf(r)?.status;
    return s === "edit-asked" || s === "asked";
  });
}

/** "approve", "Approved ✅", "ok", "reject", "retry" … typed instead of tapped; null for anything else (an edit). */
export function textCommand(text: string): "approve" | "reject" | "retry" | null {
  const t = text.trim().toLowerCase().replace(/[\s.!✅❌🔁👍👎]+/gu, " ").trim();
  if (/^(approve|approved|ok|okay|yes|lgtm|good|publish|👍)$/.test(t) || text.trim() === "✅" || text.trim() === "👍") return "approve";
  if (/^(reject|rejected|no|drop|cancel)$/.test(t) || text.trim() === "❌" || text.trim() === "👎") return "reject";
  if (/^(retry|redo|again|try again)$/.test(t) || text.trim() === "🔁") return "retry";
  return null;
}

/** Applies my Telegram button taps and messages. Returns log lines. */
export async function processUpdates(store: Pick<Store, "allRuns" | "runState">, tg: Telegram, now: Date): Promise<string[]> {
  const out: string[] = [];
  const { events, ignored } = await tg.getUpdates();
  if (ignored) out.push(`telegram: ignored ${ignored} update(s) from other chats or without text`);

  for (const raw of events) {
    // A typed "approve" / "reject" / "retry" (or ok, yes, no) acts like that button on the waiting video.
    const word = raw.kind === "text" ? textCommand(raw.text) : null;
    const typedFor = word ? waitingRuns(store, now).find((r) => approvalOf(r)?.status === "asked") : undefined;
    const typedA = typedFor && approvalOf(typedFor);
    const ev: TgEvent = word && typedA ? { kind: "button", data: `${word}:${typedA.episode}:${typedA.version}`, callbackId: "", chatId: raw.chatId } : raw;
    // A tap gets a toast; a typed command gets a message.
    const toast = async (text?: string) => {
      if (ev.kind !== "button") return;
      // An old tap can't be answered any more ("query is too old"); the decision still counts.
      if (ev.callbackId) await tg.answerCallback(ev.callbackId, text).catch(() => {});
      else if (text) await tg.notify(text);
    };
    if (ev.kind === "button") {
      const [action, episode = "", v] = ev.data.split(":");
      const run = runForEpisode(store, episode);
      const a = run && approvalOf(run);
      if (!run || !a) {
        await toast(`No video ${episode} is waiting`);
        continue;
      }
      if (Number(v) !== a.version) {
        await toast(`That's an old version (v${v}); the latest is v${a.version}`);
        continue;
      }
      if (a.status === "approved" || a.status === "rejected") {
        await toast(`${episode} v${a.version} is already ${a.status}`);
        continue;
      }
      if (action === "approve") {
        decide(run, a, "approved", now, { by: "telegram", decidedAt: now.toISOString() });
        run.note(`approval: ${episode} v${a.version} approved on Telegram`);
        await toast(`Approved ✅ ${episode} v${a.version}`);
        out.push(`approved ${episode} v${a.version}`);
      } else if (action === "edit") {
        decide(run, a, "edit-asked", now);
        await toast();
        await tg.notify(`What should change in ${episode}? Reply with one message (e.g. "make line 3 show a server icon").`);
        out.push(`asked what to change in ${episode}`);
      } else if (action === "retry") {
        decide(run, a, "retry", now);
        run.done = run.done.filter((s) => !(RETRY_STEPS as readonly string[]).includes(s));
        run.note(`approval: retry requested for ${episode} v${a.version}`);
        run.save();
        await toast(`Making ${episode} again 🔁`);
        await tg.notify(`Making ${episode} again from the same script. v${a.version + 1} comes here in a few minutes.`);
        out.push(`retry ${episode}`);
      } else if (action === "reject") {
        decide(run, a, "rejected", now, { by: "telegram", decidedAt: now.toISOString() });
        run.note(`approval: ${episode} v${a.version} rejected on Telegram; it won't be published`);
        await toast(`Rejected ❌ ${episode}`);
        await tg.notify(`Rejected ${episode}. Nothing will be published. Start another with \`run --new\` (or wait for tomorrow's run).`);
        out.push(`rejected ${episode}`);
      }
      continue;
    }

    // A text message is an edit request for the video that asked for one (or the one waiting).
    const waiting = waitingRuns(store, now);
    const target = waiting.find((r) => approvalOf(r)?.status === "edit-asked") ?? waiting[0];
    const a = target && approvalOf(target);
    if (!target || !a) {
      await tg.notify("Nothing is waiting for you right now.");
      continue;
    }
    decide(target, a, "edit", now, { editRequest: ev.text.trim() });
    target.note(`approval: edit requested for ${a.episode} v${a.version}: ${ev.text.trim()}`);
    await tg.notify(`Got it. Making ${a.episode} v${a.version + 1}: "${ev.text.trim()}"`);
    out.push(`edit request for ${a.episode}`);
  }
  return out;
}
