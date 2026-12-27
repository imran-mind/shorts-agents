// E56 S56.1 (#230) and S56.2 (#231): the week or the month. View and day are in the address.
import { useEffect, useState } from "react";
import type { AppPost, AppSettingsView } from "@contract";
import { get } from "../../api/client.ts";
import { dashboardPath } from "../../lib/paths.ts";
import { PLATFORMS } from "../../lib/status.ts";
import { today } from "../../lib/timeplan.ts";
import { dayCards, firstTime, mondayOf, monthCell, monthDays, monthName, shift, shiftMonth, statusWord, WORDS, weekTitle } from "../../lib/unifiedcal.ts";
import { dayText, timeText } from "../../lib/when.ts";
import { LoadError, Loading } from "../../ui/states.tsx";
import type { PageProps } from "../index.ts";
import { openPost } from "./Posts.tsx";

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
  useEffect(() => void get<AppSettingsView>("/api/app/settings").then((v) => setClock(v.settings.clock), () => undefined), []);

  if (failed) return <LoadError onRetry={() => setAgain(again + 1)} />;
  if (!posts) return <Loading />;
  const to = (day: string, view: "week" | "month" = month ? "month" : "week") => dashboardPath("calendar", { ...(view === "month" ? { view } : {}), ...(day === now ? {} : { day }) });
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
      {month ? <Month posts={posts} days={days} of={chosen.slice(0, 7)} now={now} open={(d) => to(d, "week")} /> : <Week posts={posts} days={days} now={now} clock={clock} />}
    </section>
  );
}

/** #231: a day opens its week (the day list comes with S56.4). Each line says its status, so colour is never alone. */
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

function Week({ posts, days, now, clock }: { posts: AppPost[]; days: string[]; now: string; clock: "12" | "24" }) {
  return (
    <>
      {days[6]! < now && <p>This week is over.</p>}
      <ol className="ucal">
        {days.map((day) => {
          const { shown, more } = dayCards(posts, day);
          return (
            <li key={day} data-day={day} aria-current={day === now ? "date" : undefined}>
              <h2>
                {dayText(day)}
                {day === now && <span className="small"> Today</span>}
              </h2>
              <ul>
                {shown.map((p) => (
                  <li key={p.id} data-status={p.status}>
                    <a href={openPost(p)}>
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
                  <a href={dashboardPath("posts")}>+{more} more</a>
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}
