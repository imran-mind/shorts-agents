// E36 (S36.8, issue #60): review one draft: a preview as it will look on LinkedIn, edit the text, refine it with your
// thoughts (a new version each time), restore any version, change its type or day, approve or delete it.
// Nothing reaches LinkedIn from here: approval only unlocks the hand-off (S36.10).
import { useEffect, useRef, useState } from "react";
import type { LinkedInPost, LinkedInPosts, LinkedInProfile } from "@contract";
import { ApiFailure, get, post, postImage } from "../../api/client.ts";
import { usePolled } from "../../api/AppState.tsx";
import { go } from "../../app/router.ts";
import { dayLabel, foldAt, imageUrl, photoProblem, POST_TYPES, REFINE_CHIPS, STATUS, versionName, wantsImage } from "../../lib/linkedin.ts";
import { Button } from "../../ui/Button.tsx";
import type { PageProps } from "../index.ts";

const errText = (e: unknown) => (e instanceof ApiFailure || e instanceof Error ? e.message : String(e));

/** The post as LinkedIn will show it. */
function Preview({ p, profile }: { p: LinkedInPost; profile: LinkedInProfile | null }) {
  const v = p.versions[p.current];
  const [open, setOpen] = useState(false);
  if (!v) return null;
  const fold = foldAt(v.text);
  const name = profile?.captured.name || "You";
  return (
    <article className="licard lipreview" id="li-preview" aria-label="Preview on LinkedIn">
      <header className="lipvhead">
        <span className="lipvavatar" aria-hidden="true">
          {name.slice(0, 1).toUpperCase()}
        </span>
        <span>
          <b>{name}</b>
          <span className="small">{profile?.captured.headline || "Your headline"}</span>
        </span>
      </header>
      <p className="lipvtext" id="li-preview-text">
        {open || !fold.more ? v.text : fold.head}
        {fold.more && !open && (
          <button type="button" className="linklike" id="li-seemore" onClick={() => setOpen(true)}>
            …see more
          </button>
        )}
      </p>
      {v.image ? (
        <img className="lipvimg" id="li-preview-image" src={imageUrl(p.id, v.n, v.image)} alt={v.imageBrief || "Your picture"} />
      ) : (
        v.imageBrief && (
          <p className="lipvmedia" id="li-preview-image">
            Picture: {v.imageBrief}
          </p>
        )
      )}
      {v.slides && v.slides.length > 0 && (
        <ol className="lipvmedia" id="li-preview-slides">
          {v.slides.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      )}
      {v.poll && (
        <div className="lipvmedia" id="li-preview-poll">
          <b>{v.poll.question}</b>
          <ul>
            {v.poll.options.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

export function ReviewPage({ params }: PageProps) {
  const id = params.get("post") ?? "";
  const data = usePolled<LinkedInPosts>("/api/linkedin/posts", 30_000);
  const [profile, setProfile] = useState<LinkedInProfile | null>(null);
  useEffect(() => void get<LinkedInProfile>("/api/linkedin/profile").then(setProfile, () => undefined), []);
  const found = data.data?.posts.find((x) => x.id === id) ?? null;
  const [p, setP] = useState<LinkedInPost | null>(null);
  useEffect(() => {
    if (found && (!p || found.updatedAt > p.updatedAt)) setP(found);
  }, [found, p]);
  const [editing, setEditing] = useState<string | null>(null);
  const [thoughts, setThoughts] = useState("");
  const [type, setType] = useState("");
  const [day, setDay] = useState("");
  const [msg, setMsg] = useState("");
  const photo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (p) {
      setType(p.type);
      setDay(p.day);
    }
  }, [p?.id, p?.type, p?.day]);

  if (data.data && !found && !p)
    return (
      <section className="page band" data-page="li-review">
        <h1>Review a post</h1>
        <p className="dempty" id="li-gone">
          That post is gone. <a href="/dashboard/li-drafts">Back to drafts</a>
        </p>
      </section>
    );
  if (!p) return <section className="page band" data-page="li-review" aria-busy="true" />;

  const act = async (path: string, body: Record<string, unknown>) => {
    setMsg("");
    try {
      const next = await post<LinkedInPost>(path, { id: p.id, ...body });
      setP(next);
      await data.reload();
      return next;
    } catch (e) {
      setMsg(errText(e));
      return null;
    }
  };
  const v = p.versions[p.current];
  const posted = p.status === "posted";

  return (
    <section className="page band" data-page="li-review">
      <div className="lihead">
        <h1 id="li-review-h">Review your post for {dayLabel(p.day)}</h1>
        <span className={`lipill st-${p.status}`} id="li-status">
          {STATUS[p.status]}
        </span>
      </div>
      <p className="lisub">Nobody sees this until you approve it and post it yourself.</p>
      {msg && (
        <p className="small err" role="alert" id="li-msg">
          {msg}
        </p>
      )}
      {!v ? (
        <p className="dempty">
          This is still an idea. <a href={`/dashboard/li-calendar?post=${p.id}&day=${p.day}`}>Draft it from the calendar</a>
        </p>
      ) : (
        <div className="lireview">
          <div className="lireviewmain">
            {editing === null ? (
              <>
                <Preview key={`${p.id}-${p.current}`} p={p} profile={profile} />
                {!posted && (
                  <div className="bar">
                    <button type="button" id="li-edit" onClick={() => setEditing(v.text)}>
                      Edit the text
                    </button>
                  </div>
                )}
                {!posted && wantsImage(p.type) && (
                  <div className="licard" id="li-picture">
                    <h2>The picture</h2>
                    <p className="small">
                      {v.imageBy === "upload" ? "Your own photo." : v.image ? "Drawn by the AI from the picture idea." : v.imageBrief ? "No picture yet." : "Add a picture idea with Edit the text, or use your own photo."}
                      {v.imageBrief && <> Idea: {v.imageBrief}</>}
                    </p>
                    {v.imageError && (
                      <p className="small err" id="li-image-error">
                        The AI couldn't draw it: {v.imageError}
                      </p>
                    )}
                    <div className="bar">
                      <Button id="li-make-image" disabled={!v.imageBrief} busyLabel="Drawing…" action={() => act("/api/linkedin/posts/image", {})}>
                        {v.image ? "Make a new image" : "Make the image"}
                      </Button>
                      <Button id="li-use-photo" action={() => photo.current?.click()}>
                        Use my own photo
                      </Button>
                      <input
                        ref={photo}
                        type="file"
                        hidden
                        id="li-photo"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          const problem = photoProblem(file);
                          if (problem) return setMsg(problem);
                          setMsg("");
                          try {
                            setP(await postImage<LinkedInPost>(`/api/linkedin/posts/photo?id=${p.id}`, file));
                            await data.reload();
                          } catch (err) {
                            setMsg(errText(err));
                          }
                        }}
                      />
                    </div>
                  </div>
                )}
              </>
            ) : (
              <form
                className="liform"
                id="li-editform"
                onSubmit={(e) => {
                  e.preventDefault();
                }}
              >
                <label>
                  The post
                  <textarea id="li-edit-text" rows={12} maxLength={3000} value={editing} onChange={(e) => setEditing(e.target.value)} />
                </label>
                <span className="small" id="li-edit-count">
                  {editing.length.toLocaleString("en-IN")} / 3,000
                </span>
                <div className="bar">
                  <Button
                    main
                    id="li-edit-save"
                    disabled={!editing.trim()}
                    action={async () => {
                      if (await act("/api/linkedin/posts/text", { text: editing })) setEditing(null);
                    }}
                  >
                    Save as a new version
                  </Button>
                  <button type="button" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}
            {!posted && (
              <form
                className="licard liform"
                id="li-refine-form"
                onSubmit={(e) => {
                  e.preventDefault();
                }}
              >
                <h2>Refine with your thoughts</h2>
                <p className="small">Tell the AI what to change or add: a story, a number, a different ending. It writes a new version; the old ones stay below.</p>
                <div className="chips" id="li-refine-chips">
                  {REFINE_CHIPS.map((c) => (
                    <button key={c} type="button" className="chip" onClick={() => setThoughts((t) => (t.trim() ? `${t.trim()}. ${c}` : c))}>
                      {c}
                    </button>
                  ))}
                </div>
                <textarea id="li-thoughts" autoFocus={params.get("refine") === "1"} rows={3} maxLength={1000} value={thoughts} placeholder="Add that we cut costs by half, and end with a question" onChange={(e) => setThoughts(e.target.value)} />
                <div className="bar">
                  <Button
                    id="li-refine"
                    disabled={thoughts.trim().length < 3}
                    busyLabel="Rewriting…"
                    action={async () => {
                      if (await act("/api/linkedin/posts/refine", { thoughts })) setThoughts("");
                    }}
                  >
                    Rewrite with my thoughts
                  </Button>
                </div>
              </form>
            )}
          </div>
          <aside className="lireviewside">
            {!posted && (
              <div className="licard">
                {p.status === "approved" ? (
                  <>
                    <p id="li-approved">Approved{p.approvedAt ? ` ${new Date(p.approvedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : ""}. It's ready to post.</p>
                    <a className="btnlink main" id="li-to-handoff" href={`/dashboard/li-handoff?post=${p.id}`}>
                      Post it on LinkedIn →
                    </a>
                  </>
                ) : (
                  <Button main id="li-approve" disabled={wantsImage(p.type) && !v?.image} action={() => act("/api/linkedin/posts/approve", {})}>
                    Approve post
                  </Button>
                )}
                <label>
                  Post type
                  <select id="li-type" value={type} onChange={(e) => setType(e.target.value)}>
                    {POST_TYPES.map(([tid, name]) => (
                      <option key={tid} value={tid}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Day
                  <input id="li-day" type="date" value={day} onChange={(e) => setDay(e.target.value || day)} />
                </label>
                <Button id="li-move" disabled={type === p.type && day === p.day} action={() => act("/api/linkedin/posts/edit", { ...(type !== p.type ? { type } : {}), ...(day !== p.day ? { day } : {}) })}>
                  Save type and day
                </Button>
                <Button
                  id="li-delete"
                  className="danger"
                  action={async () => {
                    if (!confirm("Delete this draft?")) return;
                    try {
                      await post("/api/linkedin/posts/delete", { id: p.id });
                      go("li-drafts");
                    } catch (e) {
                      setMsg(errText(e));
                    }
                  }}
                >
                  Delete draft
                </Button>
              </div>
            )}
            <div className="licard">
              <h2>Versions</h2>
              <ol className="liversions" id="li-versions">
                {[...p.versions].reverse().map((x) => {
                  const i = p.versions.indexOf(x);
                  return (
                    <li key={x.n} data-n={x.n} aria-current={i === p.current ? "true" : undefined}>
                      <b>{versionName(x)}</b>
                      {x.note && <span className="small">“{x.note}”</span>}
                      {i === p.current ? (
                        <span className="small">Shown now</span>
                      ) : (
                        !posted && (
                          <Button aria-label={`Restore v${x.n}`} action={() => act("/api/linkedin/posts/restore", { n: x.n })}>
                            Restore
                          </Button>
                        )
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
