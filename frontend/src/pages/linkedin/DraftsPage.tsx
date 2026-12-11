// E36 (S36.7, issue #59): every LinkedIn post in one list, by status, with Review, Edit and Delete.
import { useEffect, useState } from "react";
import type { LinkedInPost, LinkedInPosts, LinkedInProfile } from "@contract";
import { get, post } from "../../api/client.ts";
import { useAppState, usePolled } from "../../api/AppState.tsx";
import { DRAFT_TABS, dayLabel, firstLines, inTab, nextFreeDay, POST_TYPES, STATUS, tabCounts, type DraftTab } from "../../lib/linkedin.ts";
import { Button } from "../../ui/Button.tsx";
import type { PageProps } from "../index.ts";

const typeName = (t: LinkedInPost["type"]) => (t === "auto" ? "AI picks" : (POST_TYPES.find(([id]) => id === t)?.[1] ?? t));
const origin = (p: LinkedInPost) => (p.source === "pillar" ? "From your content pillars" : "Your calendar idea");

export function DraftsPage({ params }: PageProps) {
  const { state } = useAppState();
  const today = state?.today ?? new Date().toISOString().slice(0, 10);
  const first = params.get("tab");
  const [tab, setTab] = useState<DraftTab>(DRAFT_TABS.some(([id]) => id === first) ? (first as DraftTab) : "review");
  const [profile, setProfile] = useState<LinkedInProfile | null>(null);
  useEffect(() => void get<LinkedInProfile>("/api/linkedin/profile").then(setProfile, () => undefined), []);
  const data = usePolled<LinkedInPosts>("/api/linkedin/posts", 30_000);
  const posts = data.data?.posts ?? [];
  const counts = tabCounts(posts);
  const rows = inTab(posts, tab);
  const next = nextFreeDay(today, profile?.rhythm.days ?? [], posts);

  return (
    <section className="page band" data-page="li-drafts">
      <div className="lihead">
        <h1>Drafts</h1>
        <a className="btnlink main" id="li-new" href={`/dashboard/li-calendar?add=${next}`}>
          + New post idea
        </a>
      </div>
      <p className="lisub">Nothing reaches LinkedIn until you approve it and post it yourself.</p>
      <div className="vtabs" role="tablist" aria-label="Show posts" id="li-tabs">
        {DRAFT_TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} data-tab={id} onClick={() => setTab(id)}>
            {label} ({counts[id]})
          </button>
        ))}
      </div>
      {data.data && rows.length === 0 && (
        <p className="dempty" id="li-empty">
          Nothing here. New drafts appear each morning.
        </p>
      )}
      <ul className="lidrafts" id="li-list">
        {rows.map((p) => (
          <li key={p.id} className="licard" data-post={p.id}>
            <div className="lidmeta">
              <b>{dayLabel(p.day)}</b>
              <span className={`lipill st-${p.status}`}>{STATUS[p.status]}</span>
              <span className="small">{typeName(p.type)}</span>
              <span className="small">· {origin(p)}</span>
            </div>
            <p className="lidtext">{firstLines(p)}</p>
            <div className="bar">
              {p.versions.length > 0 && (
                <a className="btnlink main" href={`/dashboard/li-review?post=${p.id}`} aria-label={`Review the post for ${dayLabel(p.day)}`}>
                  Review
                </a>
              )}
              <a className="btnlink" href={`/dashboard/li-calendar?post=${p.id}&day=${p.day}`} aria-label={`Edit the post for ${dayLabel(p.day)}`}>
                Edit
              </a>
              <Button
                aria-label={`Delete the post for ${dayLabel(p.day)}`}
                action={async () => {
                  if (!confirm(`Delete the post for ${dayLabel(p.day)}?`)) return;
                  await post("/api/linkedin/posts/delete", { id: p.id });
                  await data.reload();
                }}
              >
                Delete
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
