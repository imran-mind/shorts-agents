// Comments: Claude drafts replies in your voice; nothing is posted until you press Post.
import { useState } from "react";
import type { ApiMessage, AppState, ReplyBody, ReplyDraft } from "@contract";
import { useAppState } from "../../api/AppState.tsx";
import { post, q } from "../../api/client.ts";
import { Button } from "../../ui/Button.tsx";
import type { PageProps } from "../index.ts";
import { Section } from "../../app/Features.tsx"; // E21: the reply rules show only when the config does

type Tab = "draft" | "posted" | "skip" | "failed";
const TABS: [Tab, string][] = [["draft", "Drafts"], ["posted", "Posted"], ["skip", "Skipped"], ["failed", "Failed"]];
const inTab = (d: ReplyDraft, t: Tab) => (t === "draft" ? d.status === "draft" || d.status === "approved" : d.status === t);

export function CommentsPage(_: PageProps) {
  const { state: S } = useAppState();
  const [tab, setTab] = useState<Tab>("draft");
  // What the owner typed, per comment: kept until a rewrite replaces it, never wiped by a refresh.
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const R = S?.replies ?? [];
  const shown = R.filter((d) => inTab(d, tab));

  const act = async (d: ReplyDraft, action: "post" | "rewrite" | "skip") => {
    const id = d.commentId;
    setNotes((n) => ({ ...n, [id]: action === "rewrite" ? "Asking Claude for a new draft…" : "Working…" }));
    try {
      const body: ReplyBody = action === "post" ? { text: edits[id] ?? d.draft } : {};
      const r = await post<ApiMessage>(`/api/reply${q({ id, action })}`, body);
      setNotes((n) => ({ ...n, [id]: r.message }));
      if (action === "rewrite") setEdits(({ [id]: _, ...rest }) => rest);
    } catch (x) {
      setNotes((n) => ({ ...n, [id]: (x as Error).message }));
    }
  };

  return (
    <section className="page band" data-page="comments" id="replies">
      <div className="phead">
        <div>
          <h1>Comments</h1>
          <p>Claude drafts replies in your voice. Nothing is posted until you press Post.</p>
        </div>
        <div className="seg" role="tablist" aria-label="Filter replies" id="r-tabs">
          {TABS.map(([k, t]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} data-tab={k} onClick={() => setTab(k)}>
              {t} · {R.filter((d) => inTab(d, k)).length}
            </button>
          ))}
        </div>
      </div>
      <div className="wrap">
        <div id="r-list" style={{ flex: "999 1 600px", display: "flex", flexDirection: "column", gap: 14 }}>
          {shown.length ? (
            shown.map((d, i) => {
              const editable = d.status === "draft" || d.status === "failed" || d.status === "approved";
              return (
                <article className="rcard" data-id={d.commentId} key={d.commentId}>
                  <div className="who">
                    <span>
                      <b>{d.author || "someone"}</b> <span className="small">on {d.episode || "?"}{d.at && ` · ${new Date(d.at).toLocaleString()}`}</span>
                    </span>
                    {d.kind === "guide" && <span className="tag">keyword {S!.profile.keyword} → guide link</span>}
                    {d.kind === "correction" && <span className="tag">gentle correction</span>}
                  </div>
                  <p className="c">{d.comment}</p>
                  {editable ? (
                    <>
                      <label htmlFor={`rd-${i}`}>Draft reply</label>
                      <textarea id={`rd-${i}`} value={edits[d.commentId] ?? d.draft} onChange={(e) => setEdits((x) => ({ ...x, [d.commentId]: e.target.value }))} />
                      <div className="bar" style={{ marginTop: 10 }}>
                        <Button main busyLabel="Posting…" onClick={(e) => !confirm("Post this reply publicly on YouTube?") && e.preventDefault()} action={() => act(d, "post")}>
                          {d.status === "approved" ? "Approved: posting…" : d.status === "failed" ? "Try again" : "Post reply"}
                        </Button>
                        <Button action={() => act(d, "rewrite")}>Rewrite</Button>
                        <Button action={() => act(d, "skip")}>Skip</Button>
                      </div>
                    </>
                  ) : (
                    <p>{d.draft ? `→ ${d.draft}` : <span className="small">{d.why || "skipped"}</span>}</p>
                  )}
                  {d.error && <p className="msg err">{d.error}</p>}
                  {notes[d.commentId] && <p className="msg" role="status">{notes[d.commentId]}</p>}
                </article>
              );
            })
          ) : (
            <p className="small">{tab === "draft" ? "No drafts waiting. Tick checks new comments every 30 minutes." : "Nothing here."}</p>
          )}
        </div>
        <Section id="commentReplies">
          <aside className="panel" style={{ flex: "1 1 280px", alignSelf: "flex-start" }} id="r-rules">
            {S && <Rules S={S} />}
          </aside>
        </Section>
      </div>
    </section>
  );
}

function Rules({ S }: { S: AppState }) {
  return (
    <>
      <h3 style={{ fontSize: 18 }}>Reply rules</h3>
      <dl className="facts" style={{ gridTemplateColumns: "1fr" }}>
        <div><dt>Your voice</dt><dd>{S.reply.voice}</dd></div>
        <div><dt>Keyword</dt><dd>“{S.profile.keyword}” → {S.reply.guideLink || <span className="blank">no guide link set (reply.guideLink)</span>}</dd></div>
        <div><dt>Auto-skip</dt><dd>Spam, insults and comments that need no answer</dd></div>
        <div><dt>Posting</dt><dd>{S.reply.autoPost ? "Automatic (reply.autoPost is on)" : "Only when you press Post"}</dd></div>
      </dl>
      {!S.connections.youtubeLogin && (
        <p className="small" style={{ marginTop: 12 }}>Posting needs the YouTube login: press Sign in with Google on <a href="/dashboard/setup">Set up connections</a>. Until then, approved replies wait.</p>
      )}
      <p className="small" style={{ marginTop: 12 }}>Change these in config.json → reply.</p>
    </>
  );
}
