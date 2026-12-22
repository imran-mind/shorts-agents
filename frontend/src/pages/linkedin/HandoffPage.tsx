// E36 (S36.10, issue #62): an approved post goes to LinkedIn by the user's own hand: copy the text and open the
// LinkedIn composer, paste, post; then paste the post's link here to mark it On LinkedIn. The API can't put a
// draft in the member's LinkedIn (prod-vision §14), and posting for them is the next phase.
import { useState } from "react";
import type { LinkedInPost, LinkedInPosts } from "@contract";
import { ApiFailure, post } from "../../api/client.ts";
import { usePolled } from "../../api/AppState.tsx";
import { dayLabel, imageDownloadName, imageUrl } from "../../lib/linkedin.ts";
import { Button } from "../../ui/Button.tsx";
import type { PageProps } from "../index.ts";

/** LinkedIn's "Start a post" box (web; on a phone the LinkedIn app opens it if it's installed). */
export const COMPOSER = "https://www.linkedin.com/feed/?shareActive=true";
const errText = (e: unknown) => (e instanceof ApiFailure || e instanceof Error ? e.message : String(e));

export function HandoffPage({ params }: PageProps) {
  const id = params.get("post") ?? "";
  const data = usePolled<LinkedInPosts>("/api/linkedin/posts", 30_000);
  const [done, setDone] = useState<LinkedInPost | null>(null);
  const p = done ?? data.data?.posts.find((x) => x.id === id) ?? null;
  const [copied, setCopied] = useState(false);
  const [link, setLink] = useState("");
  const [msg, setMsg] = useState("");

  if (!data.data) return <section className="page band" data-page="li-handoff" aria-busy="true" />;
  if (!p)
    return (
      <section className="page band" data-page="li-handoff">
        <h1>Post it on LinkedIn</h1>
        <p className="dempty" id="li-gone">
          That post is gone. <a href="/dashboard/li-drafts">Back to drafts</a>
        </p>
      </section>
    );
  if (p.status !== "approved" && p.status !== "posted")
    return (
      <section className="page band" data-page="li-handoff">
        <h1>Post it on LinkedIn</h1>
        <p className="dempty" id="li-not-approved">
          Approve it first. <a href={`/dashboard/li-review?post=${p.id}`}>Review the post</a>
        </p>
      </section>
    );
  const v = p.versions[p.current];
  const text = v?.text ?? "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="page band" data-page="li-handoff">
      {p.status === "posted" ? (
        <>
          <h1 id="li-handoff-h">It's on LinkedIn</h1>
          <p className="lisub" id="li-posted">
            Your post for {dayLabel(p.day)} is live.{" "}
            {p.link && (
              <a href={p.link} target="_blank" rel="noopener noreferrer" id="li-posted-link">
                Open it on LinkedIn ↗
              </a>
            )}
          </p>
          <a className="btnlink" href={`/dashboard/li-post?id=${p.id}`}>
            See the post's details
          </a>
        </>
      ) : (
        <>
          <h1 id="li-handoff-h">Approved. Now put it on LinkedIn.</h1>
          <p className="lisub">Your post for {dayLabel(p.day)}. LinkedIn doesn't let apps fill your drafts, so it's three quick steps:</p>
          <ol className="listeps3" id="li-steps3">
            <li>
              <b>Copy & open LinkedIn.</b> We copy the text and open LinkedIn's "Start a post" box (the app, on a phone).
            </li>
            <li>
              <b>Paste</b> the text into the box{v?.image || v?.imageBrief ? " and add the picture (download it below)" : v?.slides?.length ? " and add the PDF" : ""}.
            </li>
            <li>
              <b>Post</b>, then paste the post's link below.
            </li>
          </ol>
          <div className="lireview">
            <div className="lireviewmain">
              <div className="licard">
                <p className="lipvtext" id="li-handoff-text">
                  {text}
                </p>
                <div className="bar">
                  <a
                    className="btnlink main"
                    id="li-copy-open"
                    href={COMPOSER}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => void copy()}
                  >
                    Copy & open LinkedIn ↗
                  </a>
                  <button type="button" id="li-copy" onClick={() => void copy()}>
                    {copied ? "Copied ✓" : "Copy the text"}
                  </button>
                </div>
                {copied && (
                  <p className="small" id="li-copied" role="status">
                    Copied. Paste it into LinkedIn's post box.
                  </p>
                )}
              </div>
              {(v?.image || v?.imageBrief || (v?.slides && v.slides.length > 0)) && (
                <div className="licard" id="li-media">
                  <h2>{v?.slides?.length ? "Your PDF carousel" : "Your picture"}</h2>
                  {v?.image ? (
                    <img className="lipvimg" id="li-handoff-image" src={imageUrl(p.id, v.n, v.image)} alt={v.imageBrief || "Your picture"} />
                  ) : (
                    v?.imageBrief && <p>Picture idea: {v.imageBrief}</p>
                  )}
                  {v?.slides && v.slides.length > 0 && (
                    <ol>
                      {v.slides.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ol>
                  )}
                  {v?.image ? (
                    <a className="btnlink" id="li-download-media" href={imageUrl(p.id, v.n, v.image)} download={imageDownloadName(p.day, v.image)}>
                      Download image
                    </a>
                  ) : v?.slides?.length ? (
                    <button type="button" disabled id="li-download-media" title="Coming soon">
                      Download the PDF (coming soon)
                    </button>
                  ) : (
                    <p className="small" id="li-no-image">
                      No picture yet: <a href={`/dashboard/li-review?post=${p.id}`}>make one or use your own photo</a> (it goes back for approval).
                    </p>
                  )}
                </div>
              )}
              {v?.poll && (
                <div className="licard" id="li-poll">
                  <h2>Your poll</h2>
                  <p>In LinkedIn's post box choose "Create a poll" and add:</p>
                  <b>{v.poll.question}</b>
                  <ul>
                    {v.poll.options.map((o) => (
                      <li key={o}>{o}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <aside className="lireviewside">
              <form
                className="licard liform"
                id="li-posted-form"
                onSubmit={(e) => {
                  e.preventDefault();
                }}
              >
                <h2>Posted it?</h2>
                <label>
                  The post's link
                  <input id="li-link" type="url" inputMode="url" value={link} placeholder="https://www.linkedin.com/posts/…" onChange={(e) => setLink(e.target.value)} />
                </label>
                {msg && (
                  <p className="small err" role="alert" id="li-msg">
                    {msg}
                  </p>
                )}
                <Button
                  main
                  id="li-mark-posted"
                  disabled={!link.trim()}
                  action={async () => {
                    setMsg("");
                    try {
                      setDone(await post<LinkedInPost>("/api/linkedin/posts/posted", { id: p.id, link }));
                      await data.reload();
                    } catch (e) {
                      setMsg(errText(e));
                    }
                  }}
                >
                  Mark as posted
                </Button>
              </form>
              <div className="licard">
                <button type="button" disabled id="li-post-for-me">
                  Post it for me
                </button>
                <p className="small">Coming next: one tap, after your approval, with LinkedIn sign-in.</p>
              </div>
            </aside>
          </div>
        </>
      )}
    </section>
  );
}
