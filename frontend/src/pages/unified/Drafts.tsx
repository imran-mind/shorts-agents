// E49 S49.1 + S49.2: the drafts as written, with their three titles. The full Check screen is E50.
import { SavedPhotos } from "./SavedPhotos.tsx";
import { useEffect, useState } from "react";
import { dashboardPath } from "../../lib/paths.ts";
import { approvedCount, canApprove, DETAIL_WORDS, openDraft } from "../../lib/checklist.ts";
import { Preview, usePreviewInfo } from "./Preview.tsx";
import { savePost } from "./savepost.ts";
import { useUndo } from "../../ui/undo.tsx";
import type { KindRule, AppPost, IdeaSet, VideoNow } from "@contract";
import { API, get, media, post, postImage } from "../../api/client.ts";
import { Button } from "../../ui/Button.tsx";
import { PLATFORMS, POST_TYPES } from "../../lib/status.ts";
import { LoadError, Loading } from "../../ui/states.tsx";

const typeOf = (p: AppPost) => POST_TYPES[p.kind === "image" ? "photo" : p.kind === "short" ? "text" : p.kind];

/** The very picture that gets posted; a new title, look or photo draws it again. */
function Picture({ post: p, onSaved }: { post: AppPost; onSaved: (p: AppPost) => void }) {
  const [error, setError] = useState("");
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
      <div className="urowset">
        <Button action={() => change(() => post<AppPost>("/api/app/posts/update", { id: p.id, version: p.version, look: ((p.look ?? 0) + 1) % 3, photo: null }))}>New picture</Button>
        <SavedPhotos onPick={(id) => void change(() => post<AppPost>(`/api/app/card/photo?post=${encodeURIComponent(p.id)}&version=${p.version}&saved=${id}`))} />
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
  const save = async () => {
    setError("");
    try {
      await savePost(p, () => ({ pages: edit }), onSaved);
      setEdit(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="upages">
      {p.kind === "pdf" && (
        <p className="small">
          LinkedIn gets the real PDF.{" "}
          <a href={`${API}/api/app/card/pdf?post=${encodeURIComponent(p.id)}&v=${p.version}`} target="_blank" rel="noopener noreferrer">
            Open the PDF
          </a>
        </p>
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
  const act = async (what: "again" | "change" | "cancel") => {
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
  const [asking, setAsking] = useState(false);
  const cancel = async () => {
    if (await act("cancel")) location.assign(`${dashboardPath("create")}?set=${encodeURIComponent(setId)}&step=story`);
  };
  const change = async () => {
    if (await act("change")) location.assign(`${dashboardPath("create")}?set=${encodeURIComponent(setId)}&step=story`);
  };
  if (!v) return null;
  if (v.state === "ready") return <video className="uvideo" controls preload="metadata" src={media(v.mp4!)} />;
  if (v.state === "stopped")
    return (
      <p className="small err" role="alert">
        The video stopped{v.part ? ` while ${v.part}` : ""}. Your story is safe, and this did not use up a video. <Button action={retry}>Try again</Button> <Button action={change}>Change the story</Button>
        {failed && <span> {failed}</span>}
      </p>
    );
  return (
    <div className="umaking" role="status">
      <b>Your video is being made</b>
      {waiting && v.place ? <p>You are number {v.place} in line.</p> : <p>{v.minutes ? `About ${v.minutes} minutes left. ` : ""}Check the other drafts now, or leave. Your video will be here.</p>}
      <progress aria-label="Video progress" max={100} value={v.progress} />
      {v.stage && <p className="small">{v.stage}</p>}
      {asking ? (
        <p>
          Cancel this video? The work so far is lost. <Button action={cancel}>Yes, cancel it</Button> <Button onClick={() => setAsking(false)}>Keep making it</Button>
        </p>
      ) : (
        <Button onClick={() => setAsking(true)}>Cancel video</Button>
      )}
      {failed && (
        <p className="small err" role="alert">
          {failed}
        </p>
      )}
    </div>
  );
}

/** E50 S50.6: the cover that goes with the video, and the AI label (on unless the user turns it off). */
function Cover({ post: p, onSaved }: { post: AppPost; onSaved: (p: AppPost) => void }) {
  const [error, setError] = useState("");
  const change = async (what: object) => {
    setError("");
    try {
      await savePost(p, () => what, onSaved);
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
        Show the made with AI label. Platforms ask for it when a video or picture looks real
      </label>
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const TITLE_USE = { video: "YouTube shows it as the title.", text: "It is the first line of your post.", short: "It is the first line of your post.", image: "It is written on the picture.", carousel: "It is written on the first page.", pdf: "It is written on the first page." } as const;
const ALL_PLATFORMS = ["youtube", "instagram", "linkedin", "x"] as const;

/** E51 S51.4 (#197): the title (three choices, or your own) and where the draft goes. */
function Choices({ post: p, kindRules, onPickTitle, onSaved }: { post: AppPost; kindRules?: KindRule | undefined; onPickTitle: (t: string) => void; onSaved: (p: AppPost) => void }) {
  const [own, setOwn] = useState<string | null>(null);
  const [error, setError] = useState("");
  const change = async (what: object) => {
    setError("");
    try {
      await savePost(p, typeof what === "function" ? (what as (now: AppPost) => object) : () => what, onSaved);
      setOwn(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const value = own ?? (p.titleOptions.includes(p.title) ? "" : p.title);
  const offered = kindRules?.platforms ?? p.platforms;
  const usual = kindRules?.ticked;
  const changed = !!usual && [...usual].sort().join() !== [...p.platforms].sort().join();
  return (
    <div className="uchoices">
      <fieldset>
        <legend>Title</legend>
        {p.titleOptions.map((t) => (
          <label key={t}>
            <input type="radio" name={`title-${p.id}`} checked={p.title === t} onChange={() => onPickTitle(t)} />
            {t}
          </label>
        ))}
        <label className="uown">
          Or write your own
          <input maxLength={100} value={value} onChange={(e) => setOwn(e.target.value)} onBlur={() => void (own?.trim() && own.trim() !== p.title && change({ title: own.trim() }))} />
          <span className="small">{value.length} of 100</span>
        </label>
        <p className="small">{TITLE_USE[p.kind]}</p>
      </fieldset>
      <fieldset>
        <legend>{p.kind === "video" ? "Where will this video go?" : "Where will this post go?"}</legend>
        {ALL_PLATFORMS.filter((x) => offered.includes(x)).map((x) => (
          <label key={x}>
            <input type="checkbox" checked={p.platforms.includes(x)} onChange={(e) => {
              const on = e.target.checked;
              void change((now: AppPost) => ({ platforms: ALL_PLATFORMS.filter((y) => (y === x ? on : now.platforms.includes(y))) }));
            }} />
            {PLATFORMS[x]}
          </label>
        ))}
        {p.kind === "video" && <p className="small">{changed ? "Changed only for this video." : "From your Video settings. A change here is only for this video."}</p>}
        {kindRules && !offered.includes("youtube") && <p className="small">YouTube takes only videos from us for now.</p>}
        {!p.platforms.length && <p className="small err">Pick at least one to approve.</p>}
      </fieldset>
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** E51 S51.5 (#198): a video's details stay closed; nothing in them must be changed to approve. */
function Details({ post: p, onSaved }: { post: AppPost; onSaved: (p: AppPost) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="udetails">
      {!open && <p className="small">{p.platforms.includes("youtube") ? "Description, hashtags, cover and AI label are ready." : "Text and AI label are ready."}</p>}
      <Button onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? "Show less" : p.platforms.includes("youtube") ? "Details for YouTube: Change" : "Details: Change"}
      </Button>
      {/* Kept on the page when closed, so the covers are ready when opened. */}
      <div hidden={!open}>
        <Cover post={p} onSaved={onSaved} />
      </div>
    </div>
  );
}

/** E51 S51.7: change this draft by saying what you want. It can never approve or post. */
function Chat({ post: p, onSaved, onClose }: { post: AppPost; onSaved: (p: AppPost) => void; onClose: () => void }) {
  const [message, setMessage] = useState("");
  const [before, setBefore] = useState<Pick<AppPost, "title" | "text" | "pages"> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = async (words: string) => {
    if (!words.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await post<AppPost>("/api/app/posts/chat", { id: p.id, version: p.version, message: words });
      const changed = next.title !== p.title || JSON.stringify([next.text, next.pages]) !== JSON.stringify([p.text, p.pages]);
      setBefore(changed ? { title: p.title, text: p.text, ...(p.pages ? { pages: p.pages } : {}) } : null);
      onSaved(next);
      setMessage("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <div className="uchat" role="dialog" aria-label="Chat to change">
      <p>What should I change in this {POST_TYPES[p.kind === "image" ? "photo" : p.kind === "short" ? "text" : p.kind].toLowerCase()}?</p>
      {p.chat.slice(-6).map((m, i) => (
        <p key={i} className={m.role === "user" ? "uchat-me" : "small"}>
          {m.text}
        </p>
      ))}
      <div className="urowset">
        {["Shorten the post text", "Change to Spanish", "Stronger first line"].map((s) => (
          <Button key={s} disabled={busy} onClick={() => void send(s)}>
            {s}
          </Button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(message);
        }}
      >
        <input aria-label="What to change" placeholder="Write in any language" maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} />
        <Button type="submit" busy={busy}>
          Send
        </Button>
      </form>
      {before && (
        <Button
          action={async () => {
            await savePost(p, () => before, onSaved);
            setBefore(null);
          }}
        >
          Undo the change
        </Button>
      )}
      <Button onClick={onClose}>Close chat</Button>
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** E55 (#226): the same editor, for one post outside the drafts list. */
export function Editor({ post: p, previewOnly, onSaved }: { post: AppPost; previewOnly?: boolean; onSaved: (p: AppPost) => void }) {
  const info = usePreviewInfo();
  const [error, setError] = useState("");
  const preview = <Preview post={p} name={info.name} kindRules={info.kinds?.[p.kind]} onSaved={onSaved} />;
  if (previewOnly) return preview;
  return (
    <section className="udraft" data-kind={p.kind}>
      <Choices post={p} kindRules={info.kinds?.[p.kind]} onPickTitle={(title) => void savePost(p, () => ({ title }), onSaved).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))} onSaved={onSaved} />
      {preview}
      {p.kind === "video" && <Details post={p} onSaved={onSaved} />}
      {(p.kind === "carousel" || p.kind === "pdf") && <Pages post={p} onSaved={onSaved} />}
      {(p.kind === "image" || ((p.kind === "text" || p.kind === "short") && p.platforms.includes("instagram"))) && <Picture post={p} onSaved={onSaved} />}
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

export function Drafts({ set, onTime }: { set: IdeaSet; onTime: () => void }) {
  const [posts, setPosts] = useState<AppPost[] | null>(null);
  const [error, setError] = useState("");
  const info = usePreviewInfo();
  const [picked, setPicked] = useState<string | null>(null);
  const load = () =>
    get<{ items: AppPost[] }>("/api/app/posts").then(
      (r) => setPosts(r.items.filter((p) => p.setId === set.id && p.status === "draft")),
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
  useEffect(() => void load(), [set.id]);
  const saved = (p: AppPost) => setPosts((all) => all!.map((x) => (x.id === p.id ? p : x)));
  const pick = async (p: AppPost, title: string) => {
    setError("");
    try {
      await savePost(p, () => ({ title }), saved);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  if (posts && picked === null) {
    // #194: opened once; a later change elsewhere does not move the user.
    const first = openDraft(posts, null);
    if (first) setPicked(first.id);
  }
  const undo = useUndo();
  const [chatting, setChatting] = useState(false);
  const run = async (what: () => Promise<unknown>) => {
    setError("");
    try {
      await what();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const approve = (p: AppPost, approved: boolean) => savePost(p, () => ({ approved }), saved);
  const writeAgain = (p: AppPost) =>
    run(async () => {
      const before = { title: p.title, titleOptions: p.titleOptions, text: p.text, ...(p.pages ? { pages: p.pages } : {}) };
      const next = await post<AppPost>("/api/app/posts/again", { id: p.id, version: p.version });
      saved(next);
      undo({ text: "We wrote it again.", undo: async () => void (await savePost(next, () => before, saved)) });
    });
  const remove = (p: AppPost) =>
    run(async () => {
      await post("/api/app/posts/delete", { id: p.id });
      setPicked(null);
      await load();
      undo({
        text: "Draft removed.",
        undo: async () => {
          await post("/api/app/posts/restore", { id: p.id });
          await load();
          setPicked(p.id);
        },
      });
    });
  if (!posts) return error ? <LoadError onRetry={() => void load()} /> : <Loading />;
  const storyWaits = !!set.story && !set.videoAsked && (set.kinds.length ? set.kinds : ["video"]).includes("video") && !posts.some((p) => p.kind === "video");
  const open = posts.find((p) => p.id === picked) ?? null;
  const ready = posts.filter((p) => p.detail === "check" && canApprove(p));
  const approved = posts.filter((p) => p.detail === "approved").length;
  const approveAndNext = (p: AppPost) =>
    run(async () => {
      await approve(p, true);
      const next = posts.find((x) => x.id !== p.id && x.detail === "check");
      if (next) setPicked(next.id);
      else onTime();
    });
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
          <Choices post={p} kindRules={info.kinds?.[p.kind]} onPickTitle={(t) => void pick(p, t)} onSaved={saved} />
          <Preview post={p} name={info.name} kindRules={info.kinds?.[p.kind]} onSaved={saved} />
          {p.kind === "video" && <Details post={p} onSaved={saved} />}
          {p.kind === "video" && <Video setId={set.id} onChange={() => void load()} />}
          {(p.kind === "carousel" || p.kind === "pdf") && <Pages post={p} onSaved={saved} />}
          {(p.kind === "image" || ((p.kind === "text" || p.kind === "short") && p.platforms.includes("instagram"))) && <Picture post={p} onSaved={saved} />}
        </section>
      ))}
      {chatting && open && <Chat key={open.id} post={open} onSaved={saved} onClose={() => setChatting(false)} />}
      <div className="uactions">
        {open &&
          (open.detail === "approved" ? (
            <Button className="uapproved" action={() => run(() => approve(open, false))} aria-pressed>
              Approved ✓
            </Button>
          ) : (
            <Button main disabled={!canApprove(open)} action={() => approveAndNext(open)}>
              {posts.some((p) => p.id !== open.id && p.detail === "check") ? "Approve and see next" : "Approve and pick time"}
            </Button>
          ))}
        {ready.length > 1 && (
          <Button
            action={() =>
              run(async () => {
                for (const p of ready) await approve(p, true);
              })
            }
          >
            Approve all {ready.length}
          </Button>
        )}
        {approved > 0 && (
          <Button onClick={onTime}>
            Pick time for {approved} {approved === 1 ? "post" : "posts"}
          </Button>
        )}
        {open && open.kind !== "video" && <Button action={() => writeAgain(open)}>Write again</Button>}
        {open && <Button action={() => remove(open)}>Remove</Button>}
        {open && !chatting && <Button onClick={() => setChatting(true)}>Chat to change</Button>}
      </div>
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
