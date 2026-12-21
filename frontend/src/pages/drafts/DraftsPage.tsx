// Video drafts: a week strip (Mon–Sun, ‹ › a week at a time) of finished videos; pick a day to see its videos,
// play them, approve or reject.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { ApiMessage, DraftItem, DraftsMonth, InstagramPublishView, RejectBody, RelayoutBody, VideoLayoutId } from "@contract";
import { usePolled, useAppState } from "../../api/AppState.tsx";
import { media, post, q } from "../../api/client.ts";
import { useCrumb } from "../../app/Shell.tsx";
import { monthTitle, moveDay, weekDays, weekStart } from "../../lib/calendar.ts";
import { addDays, asDate, dayLabel, money, safeUrl, stepCostLine, took, ymd } from "../../lib/format.ts";
import { SafetyCard } from "../../ui/SafetyCard.tsx";
import { ViralityCard } from "../../ui/ViralityCard.tsx";
import { Button } from "../../ui/Button.tsx";
import { otherLayout, ratioOf, relayoutEstimate } from "../../lib/layout.ts";
import { useFeatures } from "../../app/Features.tsx";
import { VideoList } from "./VideoList.tsx";
import { DownloadButton } from "../../ui/DownloadPanel.tsx";
import { retriesNote } from "../../lib/videos.ts";
import { isFilter, type VideoFilter } from "../../lib/videos.ts";
import { navigate } from "../../app/router.ts";
import type { PageProps } from "../index.ts";

const STATUS: Record<DraftItem["status"], string> = {
  ready: "Being prepared", waiting: "Waiting for you", "edit-asked": "Edit asked", editing: "Being edited", retrying: "Being remade", switching: "Switching layout",
  approved: "Approved", rejected: "Rejected", private: "Private on YouTube", scheduled: "Scheduled", "on-youtube": "On YouTube",
};
type Note = { text: string; cls: "ok" | "err" } | null;

export function DraftsPage({ params }: PageProps) {
  const wantDate = params.get("date") ?? "";
  const wantEp = params.get("ep") ?? "";
  // E25: the "Your videos" tab, kept in the address so Back from a video's workflow returns to it.
  const show = params.get("show");
  const filter: VideoFilter = isFilter(show) ? show : "all";
  const pickFilter = (f: VideoFilter) => {
    const p = new URLSearchParams(params);
    if (f === "all") p.delete("show");
    else p.set("show", f);
    navigate(`/dashboard/drafts${p.size ? `?${p}` : ""}`, true);
  };
  const list = <VideoList filter={filter} onFilter={pickFilter} />;
  const [sel, setSel] = useState(""); // the picked day: its videos show below the strip
  const [week, setWeek] = useState(""); // the Monday of the shown week ("" until a day is picked)
  const [focus, setFocus] = useState(""); // the day the keyboard is on
  const [note, setNote] = useState<Note>(null);
  const strip = useRef<HTMLDivElement>(null);
  const moved = useRef(false); // a key moved the focus: focus that button once it's drawn
  const today = ymd(new Date());

  // A week can span two months: ask for the month it starts in and, when different, the one it ends in.
  // Before a day is picked: the asked-for date's month, or the server's choice (this month, or the latest with videos).
  const monthA = week ? week.slice(0, 7) : wantDate.slice(0, 7);
  const monthB = week ? addDays(week, 6).slice(0, 7) : "";
  const a = usePolled<DraftsMonth>(`/api/drafts${q({ month: monthA })}`, 5000);
  const b = usePolled<DraftsMonth>(monthB && monthB !== monthA ? `/api/drafts${q({ month: monthB })}` : null, 5000);
  const loaded = [a.data, b.data].filter((d): d is DraftsMonth => !!d && (d.month === monthA || d.month === monthB));
  const days: Record<string, number> = Object.assign({}, ...loaded.map((d) => d.days));
  const items = loaded.flatMap((d) => d.items);

  // A new ?date= / ?ep= while the page is open (a "Review in Video drafts" link) picks again.
  const firstParams = useRef(true);
  useEffect(() => {
    if (firstParams.current) return void (firstParams.current = false);
    setSel("");
    setWeek("");
  }, [wantDate, wantEp]);

  // The day to open on: the asked-for video's or date, else today if it has videos, else the latest one.
  useEffect(() => {
    const d = a.data;
    if (sel || !d || (monthA && d.month !== monthA)) return;
    const fromEp = wantEp ? d.items.find((x) => x.episode === wantEp) : undefined;
    const withVideos = Object.keys(d.days).sort();
    const pick = fromEp?.date ?? (wantDate.startsWith(d.month) ? wantDate : d.days[today] ? today : withVideos.at(-1) ?? (today.startsWith(d.month) ? today : `${d.month}-01`));
    setSel(pick);
    setFocus(pick);
    setWeek(weekStart(pick));
  }, [a.data, sel, monthA, wantDate, wantEp, today]);

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    strip.current?.querySelector<HTMLButtonElement>(`[data-day="${focus}"]`)?.focus();
  }, [focus, week]);
  useCrumb("drafts", sel ? dayLabel(sel) : "");

  if (!sel || !week) return <Shell top={list}><div className="drafts" id="drafts" /></Shell>;
  const shown = weekDays(week);
  const pickDay = (d: string) => (setSel(d), setFocus(d), setWeek(weekStart(d)), setNote(null));
  // ‹ ›: the week before or after the one on screen, on the picked day's weekday.
  const shift = (by: number) => pickDay(addDays(week, 7 * by + ((asDate(sel).getDay() + 6) % 7)));
  const keys = (e: KeyboardEvent<HTMLButtonElement>) => {
    const to = moveDay(e.currentTarget.dataset.day!, e.key);
    if (!to) return;
    e.preventDefault();
    moved.current = true;
    setFocus(to);
    setWeek(weekStart(to));
  };
  const decide = async (f: () => Promise<ApiMessage>) => {
    try {
      setNote({ text: (await f()).message, cls: "ok" });
      await Promise.all([a.reload(), b.reload()]);
    } catch (x) {
      setNote({ text: (x as Error).message, cls: "err" });
    }
  };
  // #128: Approve publishes to every connected platform. With Instagram connected, a confirm asks whether to include it.
  const { state: app } = useAppState();
  const ig = app?.instagram?.status === "connected" ? app.instagram : null;
  const approve = (ep: string) => {
    const instagram = ig ? confirm(`Approve ${ep}. Also publish it to Instagram (${ig.username ? `@${ig.username}` : "your account"})?\n\nOK: yes, publish to Instagram too · Cancel: approve for YouTube only`) : false;
    return decide(() => post<ApiMessage>(`/api/approve${q({ ep, ...(ig && !instagram ? { instagram: "off" } : {}) })}`));
  };
  const dayItems = items.filter((d) => d.date === sel);
  const focusDay = shown.includes(focus) ? focus : shown.includes(sel) ? sel : week;
  // The picked day's month; when the keyboard has moved the strip away from it, the month most of the week is in.
  const title = monthTitle(shown.includes(sel) ? sel : shown[3]!);

  return (
    <Shell top={list}>
      <div className="drafts" id="drafts">
        <section className="week" aria-label="Pick a day">
          <h2 id="cal-month">{title}</h2>
          <div className="wrow">
            <button type="button" id="week-prev" aria-label="Previous week" onClick={() => shift(-1)}>‹</button>
            <div className="wdays" role="group" aria-labelledby="cal-month" ref={strip}>
              {shown.map((day) => {
                const c = days[day] ?? 0;
                return (
                  <button
                    key={day} type="button" data-day={day} aria-pressed={day === sel} tabIndex={day === focusDay ? 0 : -1}
                    className={["wday", c ? "has" : "", day === today ? "today" : ""].filter(Boolean).join(" ")}
                    aria-label={`${dayLabel(day)}${c ? `, ${c} video${c > 1 ? "s" : ""}` : ", no videos"}${day === today ? " (today)" : ""}`}
                    onClick={() => pickDay(day)} onKeyDown={keys}
                  >
                    <small aria-hidden="true">{asDate(day).toLocaleDateString("en-GB", { weekday: "short" })}</small>
                    <span>{Number(day.slice(8))}</span>
                    {c ? <b>{c}</b> : <i aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
            <button type="button" id="week-next" aria-label="Next week" onClick={() => shift(1)}>›</button>
          </div>
          <p className="legend">A number under a day: videos made that day. ‹ › move a week; arrow keys move a day, Enter picks.</p>
        </section>
        <section className="dlist" aria-live="polite">
          <h2 id="d-day">{dayLabel(sel)}</h2>
          {dayItems.length ? (
            <div className="dcards">
              {dayItems.map((d) => (
                <Card
                  key={d.episode} d={d}
                  onApprove={() => approve(d.episode)}
                  onReject={(reason) => decide(() => post<ApiMessage>(`/api/reject${q({ ep: d.episode })}`, { reason } satisfies RejectBody))}
                  onRelayout={(layout) => decide(() => post<ApiMessage>(`/api/relayout${q({ ep: d.episode })}`, { layout } satisfies RelayoutBody))}
                />
              ))}
            </div>
          ) : (
            <p className="dempty">No videos made on this day.</p>
          )}
          <p className={`small${note ? ` ${note.cls}` : ""}`} id="d-msg" role="status">{note?.text ?? ""}</p>
        </section>
      </div>
    </Shell>
  );
}

function Shell({ children, top }: { children: React.ReactNode; top?: React.ReactNode }) {
  return (
    <section className="page band" data-page="drafts">
      <div className="phead">
        <div>
          <h1>Video drafts</h1>
          <p>Every video you started, with its progress; then every finished one by the day it was made: what it cost, how long it took, and where it is now.</p>
        </div>
      </div>
      {top}
      {children}
    </section>
  );
}

/** One video. Playing is local to the card, so the 5-second refresh never cuts a video off. */
/** #129: Instagram's state on the card: ⏳ publishing, ✅ published (opens the post), ❌ failed (why, and Retry when it can help). */
function InstagramBadge({ ig, episode }: { ig: InstagramPublishView; episode: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  const link = ig.status === "published" && ig.permalink ? safeUrl(ig.permalink) : null;
  const label = ig.status === "published" ? "✅ Instagram" : ig.status === "failed" ? "❌ Instagram" : "⏳ Instagram";
  return (
    <div className="igbadge" data-status={ig.status}>
      {link ? <a href={link} target="_blank" rel="noopener noreferrer" id={`ig-${episode}`}>{label} · open post</a> : <span id={`ig-${episode}`} title={ig.error ?? undefined}>{label} · {ig.status === "failed" ? "not published" : "publishing…"}</span>}
      {ig.status === "failed" && ig.error && <p className="small err" role="status">{ig.error}</p>}
      {ig.status === "failed" && ig.retryable && (
        <Button id={`ig-retry-${episode}`} action={async () => {
          try {
            setMsg((await post<ApiMessage>(`/api/instagram/publish${q({ ep: episode })}`)).message);
          } catch (x) {
            setMsg((x as Error).message);
          }
        }}>Retry Instagram</Button>
      )}
      {msg && <p className="small" role="status">{msg}</p>}
    </div>
  );
}

function Card({ d, onApprove, onReject, onRelayout }: { d: DraftItem; onApprove(): Promise<void>; onReject(reason: string): Promise<void>; onRelayout(layout: VideoLayoutId): Promise<void> }) {
  const { visible } = useFeatures();
  const other = otherLayout(d.layout);
  const otherName = other === "desktop" ? "Desktop 16:9" : "Reel 9:16";
  const [playing, setPlaying] = useState(false);
  const studio = d.youtubeId ? safeUrl(`https://studio.youtube.com/video/${encodeURIComponent(d.youtubeId)}/edit`) : null;
  const sched = d.postAt ? ` · goes public ${new Date(d.postAt).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "";
  const waiting = d.status === "waiting" || d.status === "edit-asked";
  return (
    <article className={`dcard${playing ? " playing" : ""} l-${d.layout}`} data-ep={d.episode} data-layout={d.layout}>
      {d.deleted ? (
        <div className="dthumb gone" title={`Deleted ${new Date(d.deleted).toLocaleString("en-GB")}`}>
          <p className="small">Video deleted 1 day after it was {d.status === "rejected" ? "rejected" : "on YouTube"}</p>
        </div>
      ) : playing ? (
        // E22: the player keeps the video's own shape: a phone-shaped frame for 9:16, wide for 16:9.
        <video controls autoPlay playsInline style={{ aspectRatio: d.layout === "desktop" ? "16 / 9" : "9 / 16" }} src={media(d.mp4)} poster={d.cover ? media(d.cover) : undefined} aria-label={d.title} onEnded={() => setPlaying(false)} />
      ) : (
        <div className="dthumb">
          {d.cover && <img src={media(d.cover)} alt="" loading="lazy" />}
          <button type="button" className="play" aria-label={`Play ${d.episode}`} onClick={() => setPlaying(true)}>▶</button>
        </div>
      )}
      <div className="dbody">
        <h3>{d.title}</h3>
        <p className="meta">
          {d.episode} · v{d.version}{d.seconds ? ` · ${Math.round(d.seconds)} s` : ""}{" "}
          <span className="tag lbadge" title={d.layout === "desktop" ? "Desktop 16:9" : "Reel 9:16"}>{ratioOf(d.layout)}</span>
          {d.template && <span className="tag tpl-label" title="The template it was made with">{d.template}</span>}
        </p>
        {d.safety && <SafetyCard s={d.safety} id={`safety-${d.episode}`} />}
        {d.virality && <ViralityCard v={d.virality} id={`virality-${d.episode}`} />}
        <dl className="dstats">
          <div><dt>Cost</dt><dd>{money(d.costUsd)}{retriesNote(d.retries)}</dd></div>
          <div><dt>Made in</dt><dd title={d.estimated ? "From the run log; newer videos are timed exactly" : undefined}>{took(d.makeMs, d.estimated)}</dd></div>
        </dl>
        {d.costs.length > 0 && (
          // E23: what each step cost, and which AI did it.
          <details className="dcosts">
            <summary>Cost by step{d.writer ? ` · written with ${d.writer}` : ""}</summary>
            <ul>
              {d.costs.map((c) => (
                <li key={c.step} className={c.fallback ? "fb" : undefined}>{stepCostLine(c)}</li>
              ))}
            </ul>
          </details>
        )}
        <span className={`dbadge s-${d.status}`}>{STATUS[d.status] ?? d.status}{sched}</span>
        <div className="dacts">
          {waiting && (
            <>
              <Button main onClick={(e) => !confirm(`Approve ${d.episode}? It goes to YouTube as a private video, and to the next free slot.`) && e.preventDefault()} action={onApprove}>Approve</Button>
              <Button
                action={() => {
                  const reason = prompt(`Reject ${d.episode}? It won't be published. Why (optional, helps next time):`, "");
                  return reason === null ? undefined : onReject(reason);
                }}
              >
                Reject
              </Button>
              {visible("videoSettings") && !d.deleted && (
                // S22.7: the same video in the other frame; asks first, with what it costs.
                <Button
                  data-relayout={other}
                  onClick={(e) =>
                    !confirm(`Make ${d.episode} in ${otherName}? Same script, voice and scenes, re-rendered for the new frame: ${relayoutEstimate(d.seconds)}. It comes back as v${d.version + 1} for your approval.`) &&
                    e.preventDefault()
                  }
                  action={() => onRelayout(other)}
                >
                  Make it {ratioOf(other)}
                </Button>
              )}
            </>
          )}
          {visible("downloadPack") && !d.deleted && <DownloadButton runId={d.runId} title={d.title} downloaded={!!d.downloaded} />}
          {studio && <a href={studio} target="_blank" rel="noopener noreferrer">Open in YouTube Studio</a>}
          {d.instagram && <InstagramBadge ig={d.instagram} episode={d.episode} />}
        </div>
      </div>
    </article>
  );
}
