// E55 S55.2 (#226): one post. A scheduled one can have its time or words changed, go back to Drafts, or be deleted.
// Once it is being sent nothing changes: the server refuses, and a save that arrives first wins over the send.
import { useEffect, useState } from "react";
import type { AppPost, AppSettingsView, PostPlatform } from "@contract";
import { get, post as send } from "../../api/client.ts";
import { navigate } from "../../app/router.ts";
import { dashboardPath } from "../../lib/paths.ts";
import { PLATFORMS } from "../../lib/status.ts";
import { dayTimeText } from "../../lib/when.ts";
import { Button } from "../../ui/Button.tsx";
import { LoadError, Loading, NotFound } from "../../ui/states.tsx";
import { useUndo } from "../../ui/undo.tsx";
import { Editor } from "./Drafts.tsx";
import { FixPost } from "./FixPost.tsx";

/** A link is shown only when it goes to the platform's own site. */
const SITES: Record<PostPlatform, string[]> = { youtube: ["youtube.com", "youtu.be"], instagram: ["instagram.com"], linkedin: ["linkedin.com"], x: ["x.com"] };
const real = (platform: PostPlatform, url: string | undefined): boolean => {
  if (!url?.startsWith("https://")) return false;
  const host = URL.canParse(url) ? new URL(url).hostname : "";
  return SITES[platform].some((s) => host === s || host.endsWith(`.${s}`));
};
const NUMBERS = [["views", "Views"], ["likes", "Likes"], ["comments", "Comments"]] as const;

function Links({ post: p }: { post: AppPost }) {
  return (
    <p>
      {p.deliveries
        .filter((d) => d.state === "posted" && real(d.platform, d.url))
        .map((d) => (
          <a key={d.platform} className="ulinkbtn" href={d.url} target="_blank" rel="noreferrer">
            See on {PLATFORMS[d.platform]}
          </a>
        ))}
    </p>
  );
}

function Posted({ post: p, clock }: { post: AppPost; clock: "12" | "24" }) {
  const sent = p.deliveries.filter((d) => d.state === "posted");
  const counted = sent.filter((d) => NUMBERS.some(([k]) => d[k] !== undefined));
  return (
    <>
      {p.day && <p>Posted {dayTimeText(p.day, p.times[p.platforms[0]!] ?? "00:00", clock)}</p>}
      <Links post={p} />
      {counted.length ? (
        <dl className="unumbers">
          {counted.map((d) => (
            <div key={d.platform}>
              <dt>{PLATFORMS[d.platform]}</dt>
              <dd>{NUMBERS.filter(([k]) => d[k] !== undefined).map(([k, label]) => `${label} ${d[k]!.toLocaleString("en")}`).join(" · ")}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="small">Numbers show here when the platform has them.</p>
      )}
    </>
  );
}

const STATUS = { draft: "Draft", scheduled: "Scheduled", posted: "Posted", failed: "Failed" } as const;

export function OnePost({ id }: { id: string }) {
  const [p, setPost] = useState<AppPost | null>(null);
  const [clock, setClock] = useState<"12" | "24">("12");
  const [open, setOpen] = useState<"" | "time" | "edit" | "delete">("");
  const [said, setSaid] = useState("");
  const [error, setError] = useState("");
  const [missing, setMissing] = useState<"" | "gone" | "failed">("");
  const undo = useUndo();
  // #228: after "Post it now", watch until it has gone (or failed again).
  const [going, setGoing] = useState(false);
  useEffect(() => {
    if (!going || p?.status !== "scheduled") return;
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [going, p?.status]);
  useEffect(() => void (p && dispatchEvent(new Event("posts-changed"))), [p?.status]);
  const load = () =>
    get<AppPost>(`/api/app/posts/one?id=${encodeURIComponent(id)}`).then(setPost, (e: { status?: number }) => setMissing(e.status === 404 ? "gone" : "failed"));
  useEffect(() => {
    void load();
    void get<AppSettingsView>("/api/app/settings").then((v) => setClock(v.settings.clock), () => undefined);
  }, [id]);
  if (missing === "gone") return <NotFound />;
  if (!p) return missing ? <LoadError onRetry={() => (setMissing(""), void load())} /> : <Loading />;

  const sending = p.deliveries.some((d) => d.state === "sending");
  const run = async (what: () => Promise<unknown>) => {
    setError("");
    setSaid("");
    try {
      await what();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      void load(); // It may be going out now.
    }
  };
  const update = async (version: number, change: object) => {
    const next = await send<AppPost>("/api/app/posts/update", { id: p.id, version, ...change });
    setPost(next);
    return next;
  };
  const toDrafts = () =>
    run(async () => {
      const draft = await update(p.version, { status: "draft" });
      setOpen("");
      setSaid("Moved to Drafts. It will not go out.");
      undo({
        text: "Moved to Drafts.",
        undo: async () => {
          const ok = await update(draft.version, { approved: true });
          await update(ok.version, { status: "scheduled" });
          setSaid("");
        },
      });
    });
  const remove = () =>
    run(async () => {
      await send("/api/app/posts/delete", { id: p.id });
      undo({
        text: "Post deleted.",
        undo: async () => {
          await send("/api/app/posts/restore", { id: p.id });
          navigate(dashboardPath("posts", { post: p.id }));
        },
      });
      navigate(dashboardPath("posts"));
    });
  const times = p.platforms.map((k) => p.times[k]);
  const at = (time: string) => dayTimeText(p.day!, time, clock);
  const when = !p.day ? "" : new Set(times).size === 1 ? at(times[0]!) : p.platforms.map((k) => `${PLATFORMS[k]} ${at(p.times[k]!)}`).join(" · ");

  return (
    <section className="page band" data-page="posts" id="u-post">
      <p>
        <a href={dashboardPath("posts")}>Back to posts</a>
      </p>
      <h1>{p.title || "Post"}</h1>
      <p className="small">
        {STATUS[p.status]} · {p.platforms.map((k) => PLATFORMS[k]).join(", ")}
      </p>
      {p.status === "scheduled" && <p>Goes out {when}</p>}
      {p.status === "failed" && (
        <>
          <FixPost post={p} onChange={(next) => (setOpen(""), setPost(next), setGoing(true))} onError={setError} />
          <Links post={p} />
          <div className="uactions">
            <Button aria-expanded={open === "edit"} onClick={() => setOpen(open === "edit" ? "" : "edit")}>
              Edit post
            </Button>
            <Button onClick={() => setOpen("delete")}>Delete</Button>
          </div>
        </>
      )}
      {going && p.status === "scheduled" && <p role="status">It goes out within a minute.</p>}
      {going && p.status === "posted" && <p role="status">Posted to {p.deliveries.filter((d) => d.state === "posted").map((d) => PLATFORMS[d.platform]).join(", ")}.</p>}
      {p.status === "posted" && (
        <>
          <Posted post={p} clock={clock} />
          <div className="uactions">
            <a className="ulinkbtn" href={dashboardPath("create", { idea: `More like ${p.title || "this post"}` })}>
              Make more like this
            </a>
            <Button onClick={() => setOpen("delete")}>Delete</Button>
          </div>
        </>
      )}
      {p.status === "scheduled" && sending && <p role="status">It is being posted now, so it cannot be changed.</p>}
      {p.status === "scheduled" && !sending && (
        <div className="uactions">
          <Button aria-expanded={open === "time"} onClick={() => setOpen(open === "time" ? "" : "time")}>
            Change time
          </Button>
          <Button aria-expanded={open === "edit"} onClick={() => setOpen(open === "edit" ? "" : "edit")}>
            Edit post
          </Button>
          <Button action={toDrafts}>Move to drafts</Button>
          <Button onClick={() => setOpen("delete")}>Delete</Button>
        </div>
      )}
      {p.status === "draft" && (
        <p>
          <a className="ulinkbtn" href={dashboardPath("create", { set: p.setId ?? "", step: p.detail === "story" ? "story" : "check" })}>
            Check this draft
          </a>
        </p>
      )}
      {open === "time" && !sending && (
        <form
          className="urowset"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void run(async () => {
              await update(p.version, { day: String(f.get("day")), times: Object.fromEntries(p.platforms.map((k) => [k, String(f.get(k))])) });
              setOpen("");
              setSaid("New time saved");
            });
          }}
        >
          <label className="udd">
            <span>Day</span>
            <input type="date" name="day" defaultValue={p.day!} required />
          </label>
          {p.platforms.map((k) => (
            <label className="udd" key={k}>
              <span>{PLATFORMS[k]}</span>
              <input type="time" name={k} defaultValue={p.times[k]} required />
            </label>
          ))}
          <button type="submit">Save time</button>
        </form>
      )}
      {open === "delete" && (
        <div role="alertdialog" aria-label="Delete this post?">
          <p>
            {p.deliveries.some((d) => d.state === "posted")
              ? `We remove it from this list. It stays on ${p.deliveries.filter((d) => d.state === "posted").map((d) => PLATFORMS[d.platform]).join(", ")}.`
              : "Delete this post? It will not go out. You can undo this right after."}
          </p>
          <Button action={remove}>Delete post</Button> <Button onClick={() => setOpen("")}>Keep it</Button>
        </div>
      )}
      {said && <p role="status">{said}</p>}
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
      {open === "edit" && !sending ? (
        <div id="u-edit">
          <h2>Edit your post</h2>
          {p.status === "scheduled" && <p className="small">It keeps its time</p>}
          <Editor post={p} onSaved={setPost} />
          <Button
            main
            onClick={() => {
              setOpen("");
              setSaid("Changes saved.");
            }}
          >
            Save changes
          </Button>
        </div>
      ) : (
        <div className="upreviewonly" inert>
          <Editor post={p} previewOnly onSaved={setPost} />
        </div>
      )}
    </section>
  );
}
