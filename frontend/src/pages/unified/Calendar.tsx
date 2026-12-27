// E56 S56.1 (#230): the week. View and day are in the address.
import { useEffect, useState } from "react";
import type { AppPost, AppSettingsView } from "@contract";
import { get } from "../../api/client.ts";
import { dashboardPath } from "../../lib/paths.ts";
import { PLATFORMS } from "../../lib/status.ts";
import { today } from "../../lib/timeplan.ts";
import { dayCards, firstTime, mondayOf, shift, statusWord, weekTitle } from "../../lib/unifiedcal.ts";
import { dayText, timeText } from "../../lib/when.ts";
import { LoadError, Loading } from "../../ui/states.tsx";
import type { PageProps } from "../index.ts";
import { openPost } from "./Posts.tsx";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function Calendar({ params }: PageProps) {
  const now = today();
  const asked = params.get("day");
  const monday = mondayOf(asked && DAY.test(asked) && !Number.isNaN(Date.parse(asked)) ? asked : now);
  const [posts, setPosts] = useState<AppPost[] | null>(null);
  const [clock, setClock] = useState<"12" | "24">("12");
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    get<{ items: AppPost[] }>(`/api/app/posts/range?from=${monday}&to=${shift(monday, 6)}`).then(
      (r) => live && setPosts(r.items),
      () => live && setFailed(true),
    );
    return () => void (live = false);
  }, [monday, again]);
  useEffect(() => void get<AppSettingsView>("/api/app/settings").then((v) => setClock(v.settings.clock), () => undefined), []);

  if (failed) return <LoadError onRetry={() => setAgain(again + 1)} />;
  if (!posts) return <Loading />;
  const to = (day: string) => dashboardPath("calendar", day === now ? {} : { day });
  return (
    <section className="page band" data-page="calendar" id="u-calendar">
      <h1>{weekTitle(monday)}</h1>
      <nav aria-label="Weeks" className="utabs">
        <a href={to(shift(monday, -7))} aria-label="Previous week">‹</a>
        <a href={to(now)}>Today</a>
        <a href={to(shift(monday, 7))} aria-label="Next week">›</a>
      </nav>
      {shift(monday, 6) < now && <p>This week is over.</p>}
      <ol className="ucal">
        {[0, 1, 2, 3, 4, 5, 6].map((i) => {
          const day = shift(monday, i);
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
    </section>
  );
}
