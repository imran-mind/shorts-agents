// E55 S55.1 (#225): every post, with tabs, search and pages. Tab, search and page are in the address.
import { useEffect, useState } from "react";
import type { AppPost, AppSettingsView, IdeaSet, PostList, PostsTab } from "@contract";
import { get } from "../../api/client.ts";
import { navigate } from "../../app/router.ts";
import { dashboardPath } from "../../lib/paths.ts";
import { stopped } from "../../lib/home.ts";
import { PLATFORMS, POST_TYPES } from "../../lib/status.ts";
import { dayTimeText } from "../../lib/when.ts";
import { LoadError, Loading } from "../../ui/states.tsx";
import type { PageProps } from "../index.ts";
import { OnePost } from "./OnePost.tsx";

const TABS: [PostsTab, string][] = [["all", "All"], ["draft", "Drafts"], ["scheduled", "Scheduled"], ["posted", "Posted"], ["failed", "Failed"]];
const typeOf = (p: AppPost) => POST_TYPES[p.kind === "image" ? "photo" : p.kind === "short" ? "text" : p.kind];
const needsCheck = (p: AppPost) => p.status === "draft" && (p.detail === "check" || p.detail === "story");

/** Where a row goes: a draft to its check step, any other to its own page. */
export const openPost = (p: AppPost) => (p.status === "draft" ? dashboardPath("create", { set: p.setId ?? "", step: p.detail === "story" ? "story" : "check" }) : dashboardPath("posts", { post: p.id }));

export function Posts({ params }: PageProps) {
  const one = params.get("post");
  return one ? <OnePost key={one} id={one} /> : <List params={params} />;
}

function List({ params }: PageProps) {
  const tab = (TABS.find(([id]) => id === params.get("tab"))?.[0] ?? "all") as PostsTab;
  const q = params.get("q") ?? "";
  const page = Number(params.get("page")) || 1;
  const [list, setList] = useState<PostList | null>(null);
  const [top, setTop] = useState<{ set: string; step: string; idea: string; note: string } | null>(null);
  const [clock, setClock] = useState<"12" | "24">("12");
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);

  const address = (change: { tab?: PostsTab; q?: string; page?: number }) => {
    const next = { tab, q, page, ...change };
    return dashboardPath("posts", { ...(next.tab !== "all" ? { tab: next.tab } : {}), ...(next.q ? { q: next.q } : {}), ...(next.page > 1 ? { page: String(next.page) } : {}) });
  };
  useEffect(() => {
    let live = true;
    setFailed(false);
    get<PostList>(`/api/app/posts/list?tab=${tab}&page=${page}&q=${encodeURIComponent(q)}`).then(
      (l) => live && setList(l),
      () => live && setFailed(true),
    );
    return () => void (live = false);
  }, [tab, q, page, again]);
  useEffect(() => {
    let live = true;
    Promise.all([get<{ items: IdeaSet[] }>("/api/app/sets"), get<{ items: AppPost[] }>("/api/app/posts"), get<AppSettingsView>("/api/app/settings")]).then(
      ([sets, posts, view]) => {
        if (!live) return;
        setClock(view.settings.clock);
        const last = stopped(sets.items, posts.items);
        // Only a plan not finished: an idea whose posts are not made yet.
        if (last && !posts.items.some((p) => p.setId === last.set.id)) setTop({ set: last.set.id, step: last.step, idea: last.set.idea || last.set.sources[0]?.name || "", note: last.note });
      },
      () => undefined,
    );
    return () => void (live = false);
  }, []);

  if (failed) return <LoadError onRetry={() => setAgain(again + 1)} />;
  if (!list) return <Loading />;
  const shown = list.items.length ? `Showing ${(list.page - 1) * 8 + 1} to ${(list.page - 1) * 8 + list.items.length} of ${list.total} posts` : "";
  const first = Math.max(1, Math.min(list.page - 2, list.pages - 4));
  const numbers = Array.from({ length: Math.min(5, list.pages) }, (_, i) => first + i);
  return (
    <section className="page band" data-page="posts" id="u-posts">
      <h1>Posts</h1>
      {top && (
        <p id="p-plan">
          <b>{top.idea.slice(0, 80)}</b> · {top.note} <a className="ulinkbtn" href={dashboardPath("create", { set: top.set, step: top.step })}>Continue</a>
        </p>
      )}
      {!list.any ? (
        <>
          <p>Your first post will show here. Type one idea and we make the drafts.</p>
          <a className="btn" href={dashboardPath("create")}>
            Make my first post
          </a>
        </>
      ) : (
        <>
          <nav aria-label="Posts by status" className="utabs">
            {TABS.map(([id, label]) => (
              <a key={id} href={address({ tab: id, page: 1 })} aria-current={id === tab ? "page" : undefined}>
                {label}
              </a>
            ))}
          </nav>
          <form
            role="search"
            key={q}
            onSubmit={(e) => {
              e.preventDefault();
              navigate(address({ q: String(new FormData(e.currentTarget).get("q")).trim(), page: 1 }));
            }}
          >
            <input type="search" name="q" defaultValue={q} aria-label="Search posts" placeholder="Search posts" />
          </form>
          {!list.items.length ? (
            <p>
              Nothing found here. <a href={dashboardPath("posts")}>Show all posts</a>
            </p>
          ) : (
            <>
              <ul className="ulines" id="p-list">
                {list.items.map((p, i) => {
                  const idea = p.setId ? list.ideas[p.setId] : undefined;
                  const before = list.items[i - 1];
                  const newBlock = !before || (idea ? before.setId !== p.setId : !!(before.setId && list.ideas[before.setId]));
                  return (
                    <li key={p.id}>
                      {newBlock && (
                        <h2 className="ublock">
                          {idea ? (
                            <>
                              {idea.title} <span className="small">{idea.count} posts from one idea</span> {idea.drafts && <a href={dashboardPath("create", { set: p.setId!, step: "check" })}>Continue</a>}
                            </>
                          ) : (
                            "Other posts"
                          )}
                        </h2>
                      )}
                      <span>
                        <b>{p.title || typeOf(p)}</b>{" "}
                        <span className="small">
                          {[typeOf(p), p.day ? dayTimeText(p.day, p.times[p.platforms[0]!] ?? "00:00", clock) : "No time yet", p.platforms.map((k) => PLATFORMS[k]).join(", ")].join(" · ")}
                        </span>
                      </span>
                      {p.status === "failed" || needsCheck(p) ? (
                        <a className="ulinkbtn" href={openPost(p)}>
                          {p.status === "failed" ? "Fix" : "Check"}
                        </a>
                      ) : (
                        <a href={openPost(p)} aria-label={`Open ${p.title || typeOf(p)}`}>
                          ›
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
              <p className="small">{shown}</p>
              {list.pages > 1 && (
                <nav aria-label="Pages" className="utabs">
                  {list.page > 1 && <a href={address({ page: list.page - 1 })} aria-label="Previous page">‹</a>}
                  {numbers.map((n) => (
                    <a key={n} href={address({ page: n })} aria-current={n === list.page ? "page" : undefined}>
                      {n}
                    </a>
                  ))}
                  {list.page < list.pages && <a href={address({ page: list.page + 1 })} aria-label="Next page">›</a>}
                </nav>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
