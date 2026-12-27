// E56 S56.1-S56.3 (#230-#232): the week or the month; in the week a post is dragged to a new day and keeps its time.
// Keyboard and phone use Change time on the post. View and day are in the address.
import { useEffect, useState } from "react";
import type { AppPost, AppSettings, AppSettingsView } from "@contract";
import { get, post as send } from "../../api/client.ts";
import { navigate } from "../../app/router.ts";
import { dashboardPath } from "../../lib/paths.ts";
import { PLATFORMS } from "../../lib/status.ts";
import { today } from "../../lib/timeplan.ts";
import { dayCards, firstTime, mondayOf, monthCell, monthDays, monthName, shift, shiftMonth, statusWord, WORDS, weekTitle } from "../../lib/unifiedcal.ts";
import { dayText, timeText } from "../../lib/when.ts";
import { useUndo } from "../../ui/undo.tsx";
import { LoadError, Loading } from "../../ui/states.tsx";
import type { PageProps } from "../index.ts";
import { DayList } from "./DayList.tsx";
import { PostingPlan } from "./PostingPlan.tsx";
import { openPost } from "./Posts.tsx";

const fill = (day: string, time: string) => dashboardPath("create", { day, time });
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function Calendar({ params }: PageProps) {
  const now = today();
  const asked = params.get("day");
  const chosen = asked && DAY.test(asked) && !Number.isNaN(Date.parse(asked)) ? asked : now;
  const month = params.get("view") === "month";
  const monday = mondayOf(chosen);
  const days = month ? monthDays(chosen) : [0, 1, 2, 3, 4, 5, 6].map((i) => shift(monday, i));
  const [from, until] = [days[0]!, days.at(-1)!];
  const [posts, setPosts] = useState<AppPost[] | null>(null);
  const [clock, setClock] = useState<"12" | "24">("12");
  const [plan, setPlan] = useState<AppSettings["plan"] | null>(null);
  const usual = plan?.time ?? "19:00";
  const [said, setSaid] = useState("");
  /** A move to today at a time already gone: it needs a new one. */
  const [late, setLate] = useState<{ post: AppPost; day: string } | null>(null);
  const undo = useUndo();
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    get<{ items: AppPost[] }>(`/api/app/posts/range?from=${from}&to=${until}`).then(
      (r) => live && setPosts(r.items),
      () => live && setFailed(true),
    );
    return () => void (live = false);
  }, [from, until, again]);
  useEffect(() => void get<AppSettingsView>("/api/app/settings").then((v) => (setClock(v.settings.clock), setPlan(v.settings.plan)), () => undefined), []);

  if (failed) return <LoadError onRetry={() => setAgain(again + 1)} />;
  if (!posts) return <Loading />;
  const update = async (p: AppPost, change: object) => {
    const next = await send<AppPost>("/api/app/posts/update", { id: p.id, version: p.version, ...change });
    setPosts((all) => all!.map((x) => (x.id === next.id ? next : x)));
    return next;
  };
  const move = async (id: string, day: string, time?: string) => {
    const p = posts.find((x) => x.id === id);
    if (!p || p.day === day || !movable(p) || day < now) return;
    setSaid("");
    setLate(null);
    const times = time ? Object.fromEntries(p.platforms.map((k) => [k, time])) : p.times;
    if (day === now && Object.values(times).some((t) => t! <= new Date().toTimeString().slice(0, 5))) return setLate({ post: p, day });
    try {
      const next = await update(p, { day, ...(time ? { times } : {}) });
      const words = `Moved to ${dayText(day)}.`;
      setSaid(words);
      undo({ text: words, undo: async () => (await update(next, { day: p.day, times: p.times }), setSaid("")) });
    } catch (e) {
      setSaid(e instanceof Error ? e.message : String(e));
    }
  };
  const to = (day: string, view: "week" | "month" = month ? "month" : "week") => dashboardPath("calendar", { ...(view === "month" ? { view } : {}), ...(day === now ? {} : { day }) });
  const opened = days.find((d) => d === params.get("open"));
  const here = to(chosen);
  const openDay = (day: string) => `${here}${here.includes("?") ? "&" : "?"}open=${day}`;
  const step = (n: 1 | -1) => (month ? shiftMonth(chosen, n) : shift(monday, 7 * n));
  const unit = month ? "month" : "week";
  return (
    <section className="page band" data-page="calendar" id="u-calendar">
      <h1>{month ? monthName(chosen) : weekTitle(monday)}</h1>
      <nav aria-label="Calendar" className="utabs">
        <a href={to(step(-1))} aria-label={`Previous ${unit}`}>‹</a>
        <a href={to(now)}>Today</a>
        <a href={to(step(1))} aria-label={`Next ${unit}`}>›</a>
        <a href={to(chosen, "week")} aria-current={month ? undefined : "page"}>Week</a>
        <a href={to(chosen, "month")} aria-current={month ? "page" : undefined}>Month</a>
      </nav>
      {month ? <Month posts={posts} days={days} of={chosen.slice(0, 7)} now={now} open={(d) => (posts.some((p) => p.day === d) ? openDay(d) : to(d, "week"))} /> : (
        <>
          <p className="small">Drag a post to a new day, or click an empty time to fill it.</p>
          {said && <p role="status">{said}</p>}
          {late && (
            <form
              className="urowset"
              onSubmit={(e) => {
                e.preventDefault();
                void move(late.post.id, late.day, String(new FormData(e.currentTarget).get("time")));
              }}
            >
              <p role="alert">That time has passed today. Pick a new time.</p>
              <input type="time" name="time" required aria-label="New time" />
              <button type="submit">Save time</button>
            </form>
          )}
          <Week posts={posts} days={days} now={now} clock={clock} usual={usual} onMove={move} openDay={openDay} />
        </>
      )}
      {plan && <PostingPlan plan={plan} clock={clock} onSaved={setPlan} />}
      {opened && <DayList key={opened} day={opened} posts={posts} now={now} clock={clock} addAt={usual} onClose={() => navigate(here, true)} />}
    </section>
  );
}

/** #231: a day with posts opens its list, an empty one its week. Each line says its status, so colour is never alone. */
function Month({ posts, days, of, now, open }: { posts: AppPost[]; days: string[]; of: string; now: string; open: (day: string) => string }) {
  return (
    <>
      <ol className="ucal umonth">
        {days.map((day) => {
          const cell = monthCell(posts, day);
          return (
            <li key={day} data-day={day} data-out={day.slice(0, 7) !== of || undefined} aria-current={day === now ? "date" : undefined}>
              <a href={open(day)} aria-label={`${dayText(day)}, ${cell.all} ${cell.all === 1 ? "post" : "posts"}${cell.needs ? ", needs you" : ""}`}>
                <b>{Number(day.slice(8))}</b>
                <ul>
                  {cell.shown.map((p) => (
                    <li key={p.id} data-status={p.status}>
                      <span className="small">{statusWord(p)}: {p.title || "Post"}</span>
                    </li>
                  ))}
                </ul>
                {cell.more > 0 && <span className="small umore">+{cell.more} more</span>}
                {cell.all > 0 && (
                  <span className="small ucount">
                    {cell.all}
                    {cell.needs && " !"}
                  </span>
                )}
              </a>
            </li>
          );
        })}
      </ol>
      <ul className="ukey" aria-label="Colour key">
        {(Object.keys(WORDS) as (keyof typeof WORDS)[]).map((k) => (
          <li key={k} data-status={k}>
            {WORDS[k]}
          </li>
        ))}
      </ul>
    </>
  );
}

const movable = (p: AppPost) => (p.status === "scheduled" || p.status === "draft") && !p.deliveries.some((d) => d.state === "sending");

function Week({ posts, days, now, clock, usual, onMove, openDay }: { posts: AppPost[]; days: string[]; now: string; clock: "12" | "24"; usual: string; onMove: (id: string, day: string) => void; openDay: (day: string) => string }) {
  return (
    <>
      {days[6]! < now && <p>This week is over.</p>}
      <ol className="ucal">
        {days.map((day) => {
          const { shown, more } = dayCards(posts, day);
          return (
            <li
              key={day}
              data-day={day}
              aria-current={day === now ? "date" : undefined}
              onDragOver={day < now ? undefined : (e) => e.preventDefault()}
              onDrop={
                day < now
                  ? undefined
                  : (e) => {
                      e.preventDefault();
                      onMove(e.dataTransfer.getData("text/post"), day);
                    }
              }
            >
              <h2>
                {shown.length ? <a href={openDay(day)}>{dayText(day)}</a> : dayText(day)}
                {day === now && <span className="small"> Today</span>}
              </h2>
              <ul>
                {shown.map((p) => (
                  <li key={p.id} data-status={p.status} draggable={movable(p)} onDragStart={(e) => e.dataTransfer.setData("text/post", p.id)}>
                    <a href={openPost(p)} draggable={false}>
                      <span className="small">{firstTime(p) ? timeText(firstTime(p), clock) : "No time yet"}</span>
                      <b>{p.title || "Post"}</b>
                      <span className="small">{p.platforms.map((k) => PLATFORMS[k]).join(", ")}</span>
                      <span className="small ustatus">{statusWord(p)}</span>
                    </a>
                  </li>
                ))}
              </ul>
              {more > 0 && (
                <p className="small">
                  <a href={openDay(day)}>+{more} more</a>
                </p>
              )}
              {day >= now && (
                <p className="small">
                  {shown.length ? (
                    <a className="uplus" href={fill(day, usual)} aria-label={`Add a post on ${dayText(day)}`}>
                      +
                    </a>
                  ) : (
                    <a href={fill(day, usual)} aria-label={`Fill this day, ${dayText(day)}`}>
                      {timeText(usual, clock)} Fill this time
                    </a>
                  )}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}
