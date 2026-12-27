// E47 S47.7 (#173): under the idea box: Continue where you stopped, This week, Waiting for you.
import { useEffect, useState } from "react";
import type { AppPost, IdeaSet } from "@contract";
import { get } from "../../api/client.ts";
import { dashboardPath } from "../../lib/paths.ts";
import { stopped, waiting, week } from "../../lib/home.ts";
import { Failure } from "./Failure.tsx";
import { POST_TYPES } from "../../lib/status.ts";
import { dayText } from "../../lib/when.ts";

const nameOf = (p: AppPost) => p.title || POST_TYPES[p.kind === "image" ? "photo" : p.kind === "short" ? "text" : p.kind];
const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

export function Home() {
  const [data, setData] = useState<{ sets: IdeaSet[]; posts: AppPost[] } | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([get<{ items: IdeaSet[] }>("/api/app/sets"), get<{ items: AppPost[] }>("/api/app/posts")]).then(
      ([sets, posts]) => live && setData({ sets: sets.items, posts: posts.items }),
      () => undefined, // Create still works without it
    );
    return () => void (live = false);
  }, []);
  if (!data) return null;
  const last = stopped(data.sets, data.posts);
  const rows = waiting(data.posts, last?.set.id);
  return (
    <div id="c-home">
      {last && (
        <div id="c-continue">
          <h3>Continue where you stopped</h3>
          <p>
            <b>{last.set.idea.slice(0, 80) || last.set.sources[0]?.name}</b> · {last.note}
          </p>
          <a className="ulinkbtn" href={dashboardPath("create", { set: last.set.id, step: last.step })}>
            Continue
          </a>
        </div>
      )}
      <h3>This week</h3>
      <ol className="uweek">
        {week(today(), data.posts).map((d) => (
          <li key={d.day} aria-current={d.today ? "date" : undefined}>
            <b>{dayText(d.day)}</b>
            {d.posts.length ? d.posts.map((p) => <span key={p.id}>{nameOf(p)}</span>) : <span>Free</span>}
            {d.failed && <span className="err">Failed</span>}
          </li>
        ))}
      </ol>
      <p>
        <a href={dashboardPath("calendar")}>Open calendar</a>
      </p>
      <h3>Waiting for you</h3>
      {rows.length ? (
        <ul className="ulines">
          {rows.map((r) => (
            <li key={r.post.id}>
              <span>
                {nameOf(r.post)} · {r.note}
              </span>
              <a href={dashboardPath("posts", { post: r.post.id })}>{r.action}</a>
              {r.post.status === "failed" && <Failure post={r.post} onChange={(next) => setData({ ...data, posts: data.posts.map((p) => (p.id === next.id ? next : p)) })} />}
            </li>
          ))}
        </ul>
      ) : (
        <p>Nothing is waiting. Your drafts will show here.</p>
      )}
      <p>
        <a href={dashboardPath("posts")}>All drafts</a>
      </p>
    </div>
  );
}
