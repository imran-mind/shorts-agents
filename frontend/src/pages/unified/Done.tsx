// E53 S53.5 (#215): what happened. It only reads, except when the user comes back from connecting an account: then the
// posts left over get the next free day. A post already scheduled is never scheduled again.
import { Failure } from "./Failure.tsx";
import { useEffect, useState } from "react";
import type { AppAccount, AppPost, AppSettingsView, IdeaSet, TimePlan } from "@contract";
import { get, media, post, API } from "../../api/client.ts";
import { Button } from "../../ui/Button.tsx";
import { dashboardPath } from "../../lib/paths.ts";
import { PLATFORMS, type PlatformId } from "../../lib/status.ts";
import { dayTimeText } from "../../lib/when.ts";
import { doneTitle, onlyByHand } from "../../lib/timeplan.ts";
import { LoadError, Loading } from "../../ui/states.tsx";
import type { PageProps } from "../index.ts";

const zone = () => encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone);
const nameOf = (p: AppPost) => p.title || p.text[p.platforms[0]!]?.slice(0, 60) || "Post";

/** Its time is now or just gone, on the clock of its own zone: it is being sent. */
const sending = (p: AppPost): boolean => {
  const soon = new Date(Date.now() + 60_000).toLocaleString("sv-SE", p.zone ? { timeZone: p.zone } : {}).slice(0, 16);
  return `${p.day} ${p.times[p.platforms[0]!]}` <= soon;
};

export function Done({ set, params }: { set: IdeaSet; params: PageProps["params"] }) {
  const ids = (params.get("ids") ?? "").split(",").filter(Boolean);
  const came = params.get("connected") as PlatformId | null;
  const [all, setAll] = useState<AppPost[] | null>(null);
  const [accounts, setAccounts] = useState<AppAccount[]>([]);
  const [clock, setClock] = useState<"12" | "24">("12");
  const [open, setOpen] = useState<string | null>(null);
  const [fixed, setFixed] = useState(0);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false);

  const mine = (list: AppPost[]) => list.filter((p) => (ids.length ? ids.includes(p.id) : p.setId === set.id));
  const posts = async () => mine((await get<{ items: AppPost[] }>("/api/app/posts")).items).reverse();
  const load = async () => {
    setFailed(false);
    try {
      const [list, view, a] = await Promise.all([posts(), get<AppSettingsView>("/api/app/settings"), get<{ accounts: AppAccount[] }>("/api/app/accounts")]);
      setClock(view.settings.clock);
      setAccounts(a.accounts);
      const left = came ? list.filter((p) => p.status === "draft" && p.detail === "approved" && p.platforms.includes(came)) : [];
      if (!left.length) return setAll(list);
      const plan = await post<TimePlan>(`/api/app/plan?tz=${zone()}`, { way: "daily", ids: left.map((p) => p.id) });
      const done = await post<{ items: AppPost[] }>(`/api/app/schedule?tz=${zone()}`, { items: left.map((p) => ({ version: p.version, ...plan.items.find((i) => i.id === p.id)! })) });
      setFixed(done.items.length);
      setAll(await posts());
    } catch {
      setFailed(true);
    }
  };
  useEffect(() => void load(), [set.id]);
  if (!all) return failed ? <LoadError onRetry={() => void load()} /> : <Loading />;

  const out = all.filter((p) => p.status !== "draft");
  const now = out.filter(sending);
  const left = all.filter((p) => p.status === "draft" && p.detail === "approved");
  const held = all.filter((p) => p.held);
  const connected = new Set(accounts.filter((a) => a.state === "connected" || a.state === "unchecked").map((a) => a.platform));
  const missing = [...new Set(left.flatMap((p) => p.platforms))].filter((k) => !connected.has(k));
  const change = async (p: AppPost, day: string, times: AppPost["times"]) => {
    setError("");
    try {
      const next = await post<AppPost>("/api/app/posts/update", { id: p.id, version: p.version, day, times });
      setAll((list) => list!.map((x) => (x.id === p.id ? next : x)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const waiting = out.filter((p) => p.status === "scheduled");
  const reminders = waiting.filter(onlyByHand).length;
  const title = doneTitle(out.length - now.length, now.length, left.length, reminders);
  const posted = async (p: AppPost) => {
    setError("");
    try {
      const next = await post<AppPost>("/api/app/posts/posted", { id: p.id, version: p.version });
      setAll((list) => list!.map((x) => (x.id === p.id ? next : x)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div id="c-done">
      <h2>{title}</h2>
      {out.length > 0 && <p>{reminders && reminders === out.length ? "We remind you at these times, and you post in two taps." : "You can close the app. We post for you. If one fails, we email you right away."}</p>}
      {came && fixed > 0 && (
        <p role="status">
          {PLATFORMS[came]} is connected, and the {fixed === 1 ? "post is" : "posts are"} scheduled.
        </p>
      )}
      {left.length > 0 && out.length > 0 && (
        <p>
          {left.length === 1 ? "1 post still needs you. See it below." : `${left.length} posts still need you. See them below.`}
        </p>
      )}
      <ul className="udraftlist" id="d-list">
        {[...out, ...held].map((p) => (
          <li key={p.id}>
            <b>{nameOf(p)}</b>{" "}
            <span className="small">
              {dayTimeText(p.day!, p.times[p.platforms[0]!]!, clock)} · {p.platforms.map((k) => PLATFORMS[k]).join(", ")} ·{" "}
              {p.held ? "Still being made" : p.status === "posted" ? "Posted" : p.status === "failed" ? "Failed" : onlyByHand(p) ? "Reminder set" : sending(p) ? "Posting now" : "Scheduled"}
            </span>{" "}
            {p.status === "scheduled" && (!sending(p) || onlyByHand(p)) && (
              <button type="button" className="ulink" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>
                Change
              </button>
            )}
            {p.status === "failed" && <Failure post={p} onChange={(next) => setAll((list) => list!.map((x) => (x.id === next.id ? next : x)))} />}{" "}
            {p.status === "scheduled" && !!p.byHand?.length && <ByHand post={p} onPosted={() => posted(p)} />}
            {open === p.id && (
              <form
                className="urowset"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void change(p, String(f.get("day")), Object.fromEntries(p.platforms.map((k) => [k, String(f.get(k))]))).then(() => setOpen(null));
                }}
              >
                <label className="udd">
                  <span>Day</span>
                  <input type="date" name="day" defaultValue={p.day!} required />
                </label>
                {p.platforms.map((k) => (
                  <label className="udd" key={k}>
                    <span>{PLATFORMS[k]}</span>
                    <input type="time" name={k} defaultValue={p.times[k]} required />
                  </label>
                ))}
                <button type="submit">OK</button>
              </form>
            )}
          </li>
        ))}
        {left.map((p) => (
          <li key={p.id}>
            <b>{nameOf(p)}</b> <span className="small">{p.platforms.map((k) => PLATFORMS[k]).join(", ")} · In Drafts</span>
          </li>
        ))}
      </ul>
      {missing.map((k) => (
        <p className="small" key={k}>
          <a href={dashboardPath("accounts", { from: `${location.pathname}${location.search}` })}>Connect {PLATFORMS[k]}</a>
        </p>
      ))}
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
      <div className="uactions">
        <a className="btn" href={dashboardPath("create")}>
          Make something new
        </a>
        <a className="btn" href={dashboardPath("calendar")}>
          Open calendar
        </a>
      </div>
    </div>
  );
}

/** #209: what the user needs to post it: the text, the picture or video, and a way to say it is done. */
function ByHand({ post: p, onPosted }: { post: AppPost; onPosted: () => Promise<void> }) {
  const [copied, setCopied] = useState("");
  const card = (page: number) => `${API}/api/app/card?post=${encodeURIComponent(p.id)}&page=${page}&v=${p.version}`;
  const file = p.kind === "video" ? (p.media[0] ? media(p.media[0]) : null) : p.kind === "pdf" ? `${API}/api/app/card/pdf?post=${encodeURIComponent(p.id)}` : p.kind === "image" || p.kind === "carousel" || p.photo || p.byHand!.includes("instagram") ? card(0) : null;
  return (
    <div className="urowset">
      {p.byHand!.map((k) => (
        <Button
          key={k}
          action={async () => {
            await navigator.clipboard.writeText([p.title, p.text[k] ?? ""].filter(Boolean).join("\n"));
            setCopied(PLATFORMS[k]);
          }}
        >
          Copy text{p.byHand!.length > 1 ? ` for ${PLATFORMS[k]}` : ""}
        </Button>
      ))}
      {file && (
        <a className="btn" href={file} download>
          Download
        </a>
      )}
      {p.kind === "carousel" &&
        p.pages?.map((_, n) => (
          <a className="btn" href={card(n + 1)} download key={n}>
            Page {n + 2}
          </a>
        ))}
      <Button action={onPosted}>Mark as posted</Button>
      {copied && (
        <span className="small" role="status">
          Copied for {copied}
        </span>
      )}
    </div>
  );
}
