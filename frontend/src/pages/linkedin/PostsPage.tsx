// E44 (issue #150): the LinkedIn posts as cards, replacing the content calendar (S36.5). Each card shows its title,
// picture and status; filter chips by status (#147); a page at a time, the page and filter in the address (#149);
// a card opens the post's details (#148). New post adds an idea for a day; the AI drafts it the evening before.
import { useEffect, useRef, useState } from "react";
import type { LinkedInPost, LinkedInProfile, LiPostPage } from "@contract";
import { ApiFailure, get, post } from "../../api/client.ts";
import { useAppState, usePolled } from "../../api/AppState.tsx";
import { go, navigate } from "../../app/router.ts";
import { dashboardPath } from "../../lib/paths.ts";
import { costText, dayLabel, imageUrl, listParams, listQuery, nextFreeDay, postTitle, STATUS, STATUS_FILTERS, STATUS_SIGN, typeName, wantsImage, type PostStatus, type StatusFilter } from "../../lib/linkedin.ts";
import { Button } from "../../ui/Button.tsx";
import { IdeaForm } from "./IdeaForm.tsx";
import type { PageProps } from "../index.ts";

const SCROLL_KEY = "li-posts-scroll";
const errText = (e: unknown) => (e instanceof ApiFailure || e instanceof Error ? e.message : String(e));

/** The status badge: its sign and name, never colour alone. */
export function StatusBadge({ status, id }: { status: PostStatus; id?: string }) {
  return (
    <span className={`lipill listatus st-${status}`} id={id}>
      <span aria-hidden="true">{STATUS_SIGN[status]} </span>
      {STATUS[status]}
    </span>
  );
}

/** The post's picture, or a clear placeholder when it has none (never a broken image). */
export function Thumb({ p, big = false, id }: { p: LinkedInPost; big?: boolean; id?: string }) {
  const v = p.versions[p.current];
  if (v?.image) return <img className={big ? "lifull" : "lithumb"} id={id} src={imageUrl(p.id, v.n, v.image)} alt={big ? "The post's picture" : ""} loading="lazy" />;
  const why = p.status === "drafting" ? "Being made…" : wantsImage(p.type) ? "No picture yet" : p.type === "auto" ? "Type not picked yet" : `${typeName(p.type)}: no picture`;
  return (
    <div className={`${big ? "lifull" : "lithumb"} linoimg`} id={id} role="img" aria-label={why}>
      <span aria-hidden="true">{p.type === "poll" ? "▤" : p.type === "carousel" ? "❐" : "¶"}</span>
      <small>{why}</small>
    </div>
  );
}

/** Retry a failed draft (the same as Draft it now). */
export function RetryButton({ id, onDone }: { id: string; onDone: () => Promise<void> }) {
  const [msg, setMsg] = useState("");
  return (
    <>
      <Button
        id={`li-retry-${id}`}
        className="liretry"
        action={async () => {
          setMsg("");
          try {
            await post("/api/linkedin/posts/draft", { id });
          } catch (e) {
            setMsg(errText(e));
          }
          await onDone();
        }}
      >
        Retry
      </Button>
      {msg && (
        <span className="small err" role="alert">
          {msg}
        </span>
      )}
    </>
  );
}

function Card({ p, from, onChange }: { p: LinkedInPost; from: Record<string, string>; onChange: () => Promise<void> }) {
  const href = dashboardPath("li-post", { id: p.id, ...from });
  return (
    <li className={`licardpost st-${p.status}`} data-post={p.id} data-status={p.status}>
      <a className="licardlink" href={href} onClick={() => sessionStorage.setItem(SCROLL_KEY, String(scrollY))}>
        <Thumb p={p} />
        <span className="licardbody">
          <StatusBadge status={p.status} />
          <b className="licardtitle">{postTitle(p)}</b>
          <span className="small">
            {dayLabel(p.day)} · {typeName(p.type)}
            {p.costUsd > 0 ? ` · ${costText(p.costUsd)}` : ""}
          </span>
        </span>
      </a>
      {p.status === "failed" && (
        <div className="lifail">
          <span className="small" id={`li-reason-${p.id}`}>
            {p.error || "Drafting failed"}
          </span>
          <RetryButton id={p.id} onDone={onChange} />
        </div>
      )}
    </li>
  );
}

export function PostsPage({ params }: PageProps) {
  const { state } = useAppState();
  const today = state?.today ?? new Date().toISOString().slice(0, 10);
  const at = listParams(params);
  const from = listQuery(at);
  // Old calendar links: ?post=<id> opens the post, ?add=<day> the New post form.
  const oldPost = params.get("post");
  useEffect(() => {
    if (oldPost && /^[0-9a-f]{16}$/.test(oldPost)) navigate(dashboardPath("li-post", { id: oldPost }), true);
  }, [oldPost]);
  const addDay = params.get("add");
  const [adding, setAdding] = useState<string | null>(addDay && /^\d{4}-\d{2}-\d{2}$/.test(addDay) ? addDay : null);
  const [profile, setProfile] = useState<LinkedInProfile | null>(null);
  useEffect(() => void get<LinkedInProfile>("/api/linkedin/profile").then(setProfile, () => undefined), []);
  const [fast, setFast] = useState(false);
  const data = usePolled<LiPostPage>(`/api/linkedin/posts/list?page=${at.page}&status=${at.status}`, fast ? 4000 : 15000);
  const list = data.data;
  useEffect(() => setFast(!!list?.posts.some((p) => p.status === "drafting")), [list]);
  // Past the last page (a delete emptied it): the address follows to the last page. (Not on stale data of a page change.)
  useEffect(() => {
    if (list && at.page > list.pages) navigate(dashboardPath("li-calendar", listQuery({ ...at, page: list.page })), true);
  }, [list, at.page, at.status]);
  // Back from a post's details: the list where it was.
  const restored = useRef(false);
  useEffect(() => {
    if (!list || restored.current) return;
    restored.current = true;
    const y = Number(sessionStorage.getItem(SCROLL_KEY));
    sessionStorage.removeItem(SCROLL_KEY);
    if (y > 0) requestAnimationFrame(() => scrollTo(0, y));
  }, [list]);
  const show = (next: { page: number; status: StatusFilter }) => go("li-calendar", listQuery(next));

  if (profile && profile.step !== "done")
    return (
      <section className="page band" data-page="li-calendar">
        <h1>Posts</h1>
        <p className="dempty" id="li-finish-setup">
          Finish setting up first: it takes about 3 minutes. <a href={profile.source ? "/dashboard/li-profile?setup=1" : "/dashboard/li-setup"}>Continue setup →</a>
        </p>
      </section>
    );

  return (
    <section className="page band" data-page="li-calendar">
      <div className="lihead">
        <h1>Posts</h1>
        <button type="button" className="main" id="li-add" onClick={() => setAdding(nextFreeDay(today, profile?.rhythm.days ?? [], []))}>
          New post
        </button>
      </div>
      <p className="lisub">Every post, newest first. Add what you want to say on a day: the AI drafts it the evening before, then waits for your approval.</p>
      {adding && (
        <div className="licard" aria-live="polite">
          <IdeaForm
            key={adding}
            day={adding}
            edit={null}
            types={profile?.postTypes ?? ["text"]}
            onCancel={() => setAdding(null)}
            onDone={async () => {
              setAdding(null);
              await data.reload();
            }}
          />
        </div>
      )}
      <div className="chips lifilters" role="group" aria-label="Show posts by status" id="li-filters">
        {STATUS_FILTERS.map((s) => (
          <button key={s} type="button" className="chip" id={`li-filter-${s}`} aria-pressed={at.status === s} onClick={() => show({ page: 1, status: s })}>
            {s === "all" ? "All" : STATUS[s]} <span className="licount">{list?.counts[s] ?? 0}</span>
          </button>
        ))}
      </div>
      {!list ? (
        <p className="small" role="status">
          Loading your posts…
        </p>
      ) : list.posts.length === 0 ? (
        <p className="dempty" id="li-empty">
          {at.status === "all" ? "No posts yet. Add one with New post, or wait for the AI to draft your next posting day." : `No posts are ${STATUS[at.status].toLowerCase()} right now.`}
        </p>
      ) : (
        <ul className="liposts" id="li-posts" aria-label="Posts">
          {list.posts.map((p) => (
            <Card key={p.id} p={p} from={from} onChange={data.reload} />
          ))}
        </ul>
      )}
      {list && list.total > 0 && (
        <nav className="lipager" aria-label="Pages">
          <button type="button" id="li-page-prev" disabled={list.page <= 1} onClick={() => show({ ...at, page: list.page - 1 })}>
            ‹ Previous
          </button>
          <span id="li-page" role="status">
            Page {list.page} of {list.pages} · {list.total} {list.total === 1 ? "post" : "posts"}
          </span>
          <button type="button" id="li-page-next" disabled={list.page >= list.pages} onClick={() => show({ ...at, page: list.page + 1 })}>
            Next ›
          </button>
        </nav>
      )}
    </section>
  );
}
