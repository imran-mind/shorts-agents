// E49 S49.1 + S49.2: the drafts as written, with their three titles. The full Check screen is E50.
import { useEffect, useState } from "react";
import { dashboardPath } from "../../lib/paths.ts";
import { approvedCount, DETAIL_WORDS, openDraft } from "../../lib/checklist.ts";
import type { AppPost, IdeaSet, VideoNow } from "@contract";
import { API, get, media, post, postImage } from "../../api/client.ts";
import { Button } from "../../ui/Button.tsx";
import { PLATFORMS, POST_TYPES } from "../../lib/status.ts";
import { LoadError, Loading } from "../../ui/states.tsx";

const typeOf = (p: AppPost) => POST_TYPES[p.kind === "image" ? "photo" : p.kind === "short" ? "text" : p.kind];

/** The very picture that gets posted; a new title, look or photo draws it again. */
function Picture({ post: p, onSaved }: { post: AppPost; onSaved: (p: AppPost) => void }) {
  const [broken, setBroken] = useState(0);
  const [tries, setTries] = useState(0);
  const [error, setError] = useState("");
  const src = `${API}/api/app/card?post=${encodeURIComponent(p.id)}&v=${p.version}-${tries}`;
  const change = async (what: () => Promise<AppPost>) => {
    setError("");
    try {
      onSaved(await what());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="upicture">
      {(p.kind === "text" || p.kind === "short") && <p className="small">Instagram needs a picture, so your first line goes on one.</p>}
      {broken === p.version + tries ? (
        <p className="small err" role="alert">
          We could not make the picture. Your words are kept.{" "}
          <Button onClick={() => setTries(tries + 1)}>Try again</Button>
        </p>
      ) : (
        <img src={src} alt={`Picture: ${p.title}`} width={270} height={338} onError={() => setBroken(p.version + tries)} />
      )}
      <div className="urowset">
        <Button action={() => change(() => post<AppPost>("/api/app/posts/update", { id: p.id, version: p.version, look: ((p.look ?? 0) + 1) % 3, photo: null }))}>New picture</Button>
        <label className="ufile">
          Use my own photo
          <input
            type="file"
            accept="image/png,image/jpeg"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void change(() => postImage<AppPost>(`/api/app/card/photo?post=${encodeURIComponent(p.id)}&version=${p.version}`, f));
            }}
          />
        </label>
      </div>
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** S49.4 + S49.5: the pages exactly as they go out; a changed page is the only one drawn again. */
function Pages({ post: p, onSaved }: { post: AppPost; onSaved: (p: AppPost) => void }) {
  const [edit, setEdit] = useState<{ title: string; body: string }[] | null>(null);
  const [error, setError] = useState("");
  const count = 1 + (p.pages?.length ?? 0);
  const save = async () => {
    setError("");
    try {
      onSaved(await post<AppPost>("/api/app/posts/update", { id: p.id, version: p.version, pages: edit }));
      setEdit(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="upages">
      <ol>
        {Array.from({ length: count }, (_, i) => (
          <li key={i}>
            <img src={`${API}/api/app/card?post=${encodeURIComponent(p.id)}&page=${i}&v=${p.version}`} alt={`Page ${i + 1}: ${i ? p.pages![i - 1]!.title : p.title}`} width={162} height={203} loading="lazy" />
          </li>
        ))}
      </ol>
      {p.kind === "pdf" ? (
        <>
          <p className="small">
            LinkedIn gets the real PDF.{" "}
            <a href={`${API}/api/app/card/pdf?post=${encodeURIComponent(p.id)}&v=${p.version}`} target="_blank" rel="noopener noreferrer">
              Open the PDF
            </a>
          </p>
          {p.platforms.includes("instagram") && <p className="small">Instagram takes no PDF, so the pages go out as a carousel.</p>}
          {p.platforms.includes("x") && <p className="small">X takes no PDF and up to 4 pictures, so we send 4 pages as pictures.</p>}
        </>
      ) : (
        p.platforms.includes("x") && <p className="small">X allows 4 pictures in one post, so we make it fit in 4.</p>
      )}
      {edit ? (
        <>
          {edit.map((page, i) => (
            <fieldset key={i}>
              <legend>Page {i + 2}</legend>
              <input aria-label={`Page ${i + 2} title`} maxLength={100} value={page.title} onChange={(e) => setEdit(edit.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
              <textarea aria-label={`Page ${i + 2} words`} rows={2} maxLength={300} value={page.body} onChange={(e) => setEdit(edit.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))} />
            </fieldset>
          ))}
          <Button main action={save}>
            Save pages
          </Button>
        </>
      ) : (
        p.pages && <Button onClick={() => setEdit(p.pages!)}>Edit pages</Button>
      )}
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** E50 S50.1: the video of the approved story: its place in line, how far it is, then the video itself. */
function Video({ setId, onChange }: { setId: string; onChange: () => void }) {
  const [v, setV] = useState<VideoNow | null>(null);
  const [again, setAgain] = useState(0);
  const [failed, setFailed] = useState("");
  const waiting = !v || v.state === "queued" || v.state === "making";
  useEffect(() => {
    let off = false;
    let timer: ReturnType<typeof setTimeout>;
    const ask = async () => {
      try {
        const next = await get<VideoNow>(`/api/app/video?set=${encodeURIComponent(setId)}`);
        if (off) return;
        setV(next);
        if (next.state === "queued" || next.state === "making") timer = setTimeout(ask, 5000);
        else onChange();
      } catch {
        if (!off) timer = setTimeout(ask, 10_000);
      }
    };
    void ask();
    return () => {
      off = true;
      clearTimeout(timer);
    };
  }, [setId, again]);
  const act = async (what: "again" | "change") => {
    setFailed("");
    try {
      await post(`/api/app/sets/video/${what}`, { id: setId });
      return true;
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
      return false;
    }
  };
  const retry = async () => {
    if (await act("again")) setAgain(again + 1);
  };
  const change = async () => {
    if (await act("change")) location.assign(`${dashboardPath("create")}?set=${encodeURIComponent(setId)}&step=story`);
  };
  if (!v) return null;
  if (v.state === "ready") return <video className="uvideo" controls preload="metadata" src={media(v.mp4!)} />;
  if (v.state === "stopped")
    return (
      <p className="small err" role="alert">
        The video stopped. Your story is safe, and this did not use up a video. <Button action={retry}>Try again</Button> <Button action={change}>Change the story</Button>
        {failed && <span> {failed}</span>}
      </p>
    );
  return (
    <div className="umaking" role="status">
      <b>Your video is being made</b>
      {waiting && v.place ? <p>You are number {v.place} in line.</p> : <p>{v.minutes ? `About ${v.minutes} minutes left. ` : ""}Check the other drafts now, or leave. Your video will be here.</p>}
      <progress aria-label="Video progress" max={100} value={v.progress} />
      {v.stage && <p className="small">{v.stage}</p>}
    </div>
  );
}

/** E50 S50.6: the cover that goes with the video, and the AI label (on unless the user turns it off). */
function Cover({ post: p, onSaved }: { post: AppPost; onSaved: (p: AppPost) => void }) {
  const [error, setError] = useState("");
  const change = async (what: object) => {
    setError("");
    try {
      onSaved(await post<AppPost>("/api/app/posts/update", { id: p.id, version: p.version, ...what }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="ucover">
      <fieldset>
        <legend>Cover</legend>
        {[0, 1, 2].map((i) => (
          <label key={i}>
            <input type="radio" name={`cover-${p.id}`} checked={(p.look ?? 0) === i} onChange={() => void change({ look: i })} />
            <img src={`${API}/api/app/card?post=${encodeURIComponent(p.id)}&page=${i}&v=${encodeURIComponent(p.title)}`} alt={`Cover ${i + 1}`} width={81} height={144} loading="lazy" />
          </label>
        ))}
      </fieldset>
      <label className="uchoice">
        <input type="checkbox" checked={p.aiLabel} onChange={(e) => void change({ aiLabel: e.target.checked })} />
        Say that this video was made with AI
      </label>
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function Drafts({ set }: { set: IdeaSet }) {
  const [posts, setPosts] = useState<AppPost[] | null>(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const load = () =>
    get<{ items: AppPost[] }>("/api/app/posts").then(
      (r) => setPosts(r.items.filter((p) => p.setId === set.id)),
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
  useEffect(() => void load(), [set.id]);
  const saved = (p: AppPost) => setPosts((all) => all!.map((x) => (x.id === p.id ? p : x)));
  const pick = async (p: AppPost, title: string) => {
    setError("");
    try {
      saved(await post<AppPost>("/api/app/posts/update", { id: p.id, version: p.version, title }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  if (posts && picked === null) {
    // #194: opened once; a later change elsewhere does not move the user.
    const first = openDraft(posts, null);
    if (first) setPicked(first.id);
  }
  if (!posts) return error ? <LoadError onRetry={() => void load()} /> : <Loading />;
  const storyWaits = !!set.story && !set.videoAsked && (set.kinds.length ? set.kinds : ["video"]).includes("video") && !posts.some((p) => p.kind === "video");
  return (
    <div id="c-drafts">
      <h2>Check your drafts</h2>
      {/* #194: the video counts while its story still waits for a yes. */}
      {(posts.length > 1 || storyWaits) && (
        <>
          <p className="small">{approvedCount(posts, storyWaits ? 1 : 0)}</p>
          <ul className="udraftlist">
            {storyWaits && (
              <li>
                <a href={`${dashboardPath("create")}?set=${encodeURIComponent(set.id)}&step=story`}>
                  <b>Video</b> <span className="small">The story is ready: Read the story</span>
                </a>
              </li>
            )}
            {posts.map((p) => (
              <li key={p.id}>
                <button type="button" aria-current={p.id === picked} onClick={() => setPicked(p.id)}>
                  <b>{typeOf(p)}</b> <span className="small">{p.detail ? DETAIL_WORDS[p.detail] : ""}</span>
                  {p.detail === "approved" && <span aria-hidden="true"> ✓</span>}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {/* The others stay on the page, hidden, so nothing typed in them is lost. */}
      {posts.map((p) => (
        <section className="udraft" key={p.id} data-kind={p.kind} hidden={p.id !== picked}>
          <h3>{typeOf(p)}</h3>
          {p.titleOptions.map((t) => (
            <label key={t}>
              <input type="radio" name={`title-${p.id}`} checked={p.title === t} onChange={() => void pick(p, t)} />
              {t}
            </label>
          ))}
          {p.kind === "video" && <Cover post={p} onSaved={saved} />}
          {p.kind === "video" && <Video setId={set.id} onChange={() => void load()} />}
          {(p.kind === "carousel" || p.kind === "pdf") && <Pages post={p} onSaved={saved} />}
          {(p.kind === "image" || ((p.kind === "text" || p.kind === "short") && p.platforms.includes("instagram"))) && <Picture post={p} onSaved={saved} />}
          {p.platforms.map(
            (x) =>
              p.text[x] && (
                <div key={x}>
                  <b>{PLATFORMS[x]}</b>
                  <p>{p.text[x]}</p>
                </div>
              ),
          )}
        </section>
      ))}
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
