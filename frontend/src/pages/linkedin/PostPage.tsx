// E44 (issue #148): one post's details: the full text and picture, type, status and its history, what each AI step
// cost and the total, and the metadata that's safe to show (models, times, hashtags, notes). Never ids, prompts or keys.
import { useEffect, useState } from "react";
import type { LinkedInPost, LinkedInProfile } from "@contract";
import { ApiFailure, get } from "../../api/client.ts";
import { usePolled } from "../../api/AppState.tsx";
import { go } from "../../app/router.ts";
import { dashboardPath } from "../../lib/paths.ts";
import { safeUrl } from "../../lib/format.ts";
import { costSummary, costText, dayLabel, hashtags, historyOf, listParams, listQuery, modelsUsed, STATUS, typeName, when } from "../../lib/linkedin.ts";
import { IdeaForm } from "./IdeaForm.tsx";
import { RetryButton, StatusBadge, Thumb } from "./PostsPage.tsx";
import type { PageProps } from "../index.ts";

const NONE = <span className="linone">Not yet</span>;

function Meta({ label, children, id }: { label: string; children: React.ReactNode; id?: string }) {
  return (
    <>
      <dt>{label}</dt>
      <dd id={id}>{children}</dd>
    </>
  );
}

export function PostPage({ params }: PageProps) {
  const id = params.get("id") ?? "";
  const back = dashboardPath("li-calendar", listQuery(listParams(params)));
  const [fast, setFast] = useState(false);
  const [gone, setGone] = useState(false);
  const data = usePolled<LinkedInPost>(/^[0-9a-f]{16}$/.test(id) ? `/api/linkedin/posts/one?id=${id}` : null, fast ? 4000 : 15000);
  const p = data.data;
  useEffect(() => setFast(p?.status === "drafting"), [p?.status]);
  useEffect(() => {
    // usePolled keeps the last data on an error: ask once to tell a missing post from a slow one.
    if (!/^[0-9a-f]{16}$/.test(id)) return setGone(true);
    get(`/api/linkedin/posts/one?id=${id}`).then(
      () => setGone(false),
      (e) => setGone(e instanceof ApiFailure && e.status === 404),
    );
  }, [id]);
  const [profile, setProfile] = useState<LinkedInProfile | null>(null);
  useEffect(() => void get<LinkedInProfile>("/api/linkedin/profile").then(setProfile, () => undefined), []);
  const [editing, setEditing] = useState(params.get("edit") === "1");

  const backLink = (
    <a className="liback" id="li-back" href={back}>
      ‹ Back to posts
    </a>
  );
  if (!p)
    return (
      <section className="page band" data-page="li-post">
        {backLink}
        <p className={gone ? "dempty" : "small"} role="status" id="li-post-missing">
          {gone ? "That post is gone." : "Loading the post…"}
        </p>
      </section>
    );

  const v = p.versions[p.current];
  const cost = costSummary(p);
  const tags = hashtags(v?.text ?? "");
  const models = modelsUsed(p);
  const link = safeUrl(p.link);
  return (
    <section className="page band" data-page="li-post">
      {backLink}
      <div className="lihead">
        <h1 id="li-post-title">{p.about.trim() || "A post from your content pillars"}</h1>
        <StatusBadge status={p.status} id="li-post-status" />
      </div>
      <p className="lisub">
        {dayLabel(p.day)} · <span id="li-post-type">{typeName(p.type)}</span>
      </p>
      {p.status === "failed" && (
        <div className="lifail licard" role="alert">
          <b>Drafting failed</b>
          <span id="li-post-reason">{p.error || "The AI stopped before it finished."}</span>
          <RetryButton id={p.id} onDone={data.reload} />
        </div>
      )}
      <div className="bar">
        {p.versions.length > 0 && p.status !== "drafting" && p.status !== "failed" && (
          <a className="btnlink main" id="li-post-review" href={`/dashboard/li-review?post=${p.id}`}>
            {p.status === "review" ? "Review and approve" : "Open the draft"}
          </a>
        )}
        {(p.status === "approved" || p.status === "posted") && (
          <a className="btnlink" id="li-post-handoff" href={`/dashboard/li-handoff?post=${p.id}`}>
            {p.status === "posted" ? "On LinkedIn" : "Post it on LinkedIn"}
          </a>
        )}
        {p.status !== "drafting" && !editing && (
          <button type="button" id="li-post-edit" onClick={() => setEditing(true)}>
            Edit details
          </button>
        )}
      </div>
      {editing && (
        <div className="licard">
          <IdeaForm
            day={p.day}
            edit={p}
            types={profile?.postTypes ?? ["text"]}
            onCancel={() => setEditing(false)}
            onDone={async (what) => {
              setEditing(false);
              if (what === "deleted") go("li-calendar", listQuery(listParams(params)));
              else await data.reload();
            }}
          />
        </div>
      )}
      <div className="lidetail">
        <div className="licard">
          <h2>The post</h2>
          <Thumb p={p} big id="li-post-image" />
          {v ? (
            <p className="lipvtext" id="li-post-text">
              {v.text}
            </p>
          ) : (
            <p className="linone" id="li-post-text">
              {p.status === "drafting" ? "The AI is writing it now…" : "Not drafted yet: the AI drafts it the evening before its day."}
            </p>
          )}
          {v?.slides && v.slides.length > 0 && (
            <ol className="small" aria-label="Slides">
              {v.slides.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          )}
          {v?.poll && (
            <p className="small">
              Poll: {v.poll.question} ({v.poll.options.join(" / ")})
            </p>
          )}
        </div>
        <div className="licard">
          <h2>Cost</h2>
          <table className="licost" id="li-post-cost">
            <tbody>
              {(p.costs ?? []).map((c, i) => (
                <tr key={i}>
                  <th scope="row">
                    {c.step === "text" ? "Text" : "Image"} · {c.what}
                    {c.model ? <span className="small"> ({c.model})</span> : null}
                  </th>
                  <td>{costText(c.usd)}</td>
                </tr>
              ))}
              {!cost.known && (
                <tr>
                  <th scope="row" className="small">
                    Made before costs were kept per step
                  </th>
                  <td>—</td>
                </tr>
              )}
              {cost.known && (p.costs ?? []).length === 0 && (
                <tr>
                  <th scope="row" className="small">
                    No AI work yet
                  </th>
                  <td>$0.00</td>
                </tr>
              )}
            </tbody>
            <tfoot>
              {cost.known && (p.costs ?? []).length > 0 && (
                <>
                  <tr className="small">
                    <th scope="row">Text</th>
                    <td>{costText(cost.text)}</td>
                  </tr>
                  <tr className="small">
                    <th scope="row">Image</th>
                    <td>{costText(cost.image)}</td>
                  </tr>
                </>
              )}
              <tr>
                <th scope="row">Total</th>
                <td id="li-post-total">{costText(cost.total)}</td>
              </tr>
            </tfoot>
          </table>
          <h2>Status history</h2>
          <ol className="lihistory" id="li-post-history">
            {historyOf(p).map((h, i) => (
              <li key={i}>
                <b>{STATUS[h.status]}</b> <span className="small">{h.at ? when(h.at) : "time not kept"}</span>
              </li>
            ))}
          </ol>
          <h2>Details</h2>
          <dl className="limeta" id="li-post-meta">
            <Meta label="Model used" id="li-meta-model">
              {models.length ? models.join(", ") : NONE}
            </Meta>
            <Meta label="Created">{when(p.createdAt)}</Meta>
            <Meta label="Approved" id="li-meta-approved">
              {p.approvedAt ? when(p.approvedAt) : NONE}
            </Meta>
            <Meta label="Posted">{p.postedAt ? when(p.postedAt) : NONE}</Meta>
            {link && (
              <Meta label="On LinkedIn">
                <a href={link} target="_blank" rel="noopener noreferrer">
                  Open the post
                </a>
              </Meta>
            )}
            <Meta label="Hashtags" id="li-meta-tags">
              {tags.length ? tags.join(" ") : <span className="linone">None</span>}
            </Meta>
            <Meta label="Your notes" id="li-meta-notes">
              {p.thoughts.trim() || <span className="linone">None</span>}
            </Meta>
            <Meta label="Topic from">{p.source === "pillar" ? "Your content pillars" : "Your idea"}</Meta>
            <Meta label="Versions">{p.versions.length || NONE}</Meta>
          </dl>
        </div>
      </div>
    </section>
  );
}
