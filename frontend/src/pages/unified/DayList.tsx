// E56 S56.4 (#233): one day's posts, over the week or month. Escape and Close go back to it.
import { useEffect, useRef } from "react";
import type { AppPost } from "@contract";
import { dashboardPath } from "../../lib/paths.ts";
import { PLATFORMS, POST_TYPES } from "../../lib/status.ts";
import { closeInDay, firstTime, statusWord } from "../../lib/unifiedcal.ts";
import { dayText, timeText } from "../../lib/when.ts";
import { openPost } from "./Posts.tsx";

export function DayList({ day, posts, now, clock, addAt, onClose }: { day: string; posts: AppPost[]; now: string; clock: "12" | "24"; addAt: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.showModal();
    return () => {
      ref.current?.close();
      before?.focus();
    };
  }, []);
  const mine = posts.filter((p) => p.day === day).sort((a, b) => firstTime(a).localeCompare(firstTime(b)));
  return (
    <dialog className="udialog" id="u-day" ref={ref} aria-labelledby="u-day-title" onCancel={(e) => (e.preventDefault(), onClose())}>
      <h2 id="u-day-title">
        {dayText(day)}, {mine.length} {mine.length === 1 ? "post" : "posts"}
      </h2>
      {closeInDay(mine).map((x, n) => (
        <p className="unote" role="status" key={n}>
          {PLATFORMS[x.platform]} gets 2 posts less than 3 hours apart, at {timeText(x.first, clock)} and {timeText(x.second, clock)}. You can keep it, or move one so each post gets more time.
        </p>
      ))}
      <ul className="ulines">
        {mine.map((p) => (
          <li key={p.id}>
            <a href={openPost(p)}>
              <span className="small">{firstTime(p) ? timeText(firstTime(p), clock) : "No time yet"}</span> <b>{p.title || "Post"}</b>{" "}
              <span className="small">
                {[POST_TYPES[p.kind === "image" ? "photo" : p.kind === "short" ? "text" : p.kind], p.platforms.map((k) => PLATFORMS[k]).join(", "), statusWord(p)].join(" · ")}
              </span>
            </a>
          </li>
        ))}
      </ul>
      <div className="uacts">
        {day >= now && (
          <a className="ulinkbtn" href={dashboardPath("create", { day, time: addAt })}>
            + Add a time
          </a>
        )}
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </dialog>
  );
}
