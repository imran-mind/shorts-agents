// What one step of the shown run produced. Text from data is rendered as text; links only when https.
import type { ReactNode } from "react";
import type { AppState, PostedView, ResearchBriefView } from "@contract";
import { media } from "../../api/client.ts";
import { fmt, safeUrl } from "../../lib/format.ts";
import { NODES, type NodeState } from "../../lib/graph.ts";
import { Button } from "../../ui/Button.tsx";
import { SafetyCard } from "../../ui/SafetyCard.tsx";
import { ReviewEditor } from "./ReviewEditor.tsx";
import { SpecReview } from "./SpecReview.tsx";

const by = Object.fromEntries(NODES.map((n) => [n.id, n]));
const STATE: Record<NodeState, string> = { done: "done", running: "running", you: "your turn", failed: "failed" };

const Link = ({ url, children }: { url?: string; children?: ReactNode }) => {
  const u = safeUrl(url);
  return u ? <a href={u} target="_blank" rel="noopener noreferrer">{children ?? url}</a> : <>{children ?? url}</>;
};
function List<T>({ items, empty = "Nothing yet.", children }: { items?: T[]; empty?: string; children(x: T): ReactNode }) {
  return items?.length ? <ul className="dl">{items.map((x, i) => <li key={i}>{children(x)}</li>)}</ul> : <p className="small">{empty}</p>;
}
const H = ({ children }: { children: ReactNode }) => <h4>{children}</h4>;
const YT = ({ id }: { id?: string }) => (id ? <Link url={`https://www.youtube.com/shorts/${id}`}>Open on YouTube</Link> : null);
/** Script lines carry scene hints as [spoken|shown]; show what's on screen. */
const shown = (l: string) => l.replace(/\[([^|\]]*)\|([^\]]*)\]/g, "$2");

export function StepPanel({ id, S, st, sub, onApprove }: { id: string; S: AppState; st: Record<string, NodeState>; sub: Record<string, string>; onApprove(ep: string): Promise<void> }) {
  const n = by[id]!;
  return (
    <>
      <h3>{n.t}</h3>
      <p style={{ margin: 0, fontSize: 15 }}>{n.d}</p>
      <dl className="kv">
        <dt>In → out</dt><dd>{n.io}</dd>
        <dt>Status</dt><dd>{st[id] ? STATE[st[id]!] : "not run yet"}{sub[id] ? ` · ${sub[id]}` : ""}</dd>
      </dl>
      {S.run && <Detail id={id} S={S} onApprove={onApprove} />}
    </>
  );
}

const TIER = ["", "official", "paper", "news", "blog"];
const CONF = { high: "High confidence", medium: "Medium confidence", low: "Low confidence: few sourced facts, so the script stays general" };

/** S40.2: the research brief: facts with their source links, angles, myths, sources ranked. */
function Brief({ b, genre }: { b: ResearchBriefView; genre?: string }) {
  const src = new Map(b.sources.map((s) => [s.id, s]));
  return (
    <div id="brief">
      <H>{b.mode === "trend" ? "Picked from fresh news" : "Researched topic"}: {b.topic}</H>
      {b.whyNow && <p className="small">{b.whyNow}</p>}
      <p>{b.summary}</p>
      <p className="small" id="brief-confidence">{CONF[b.confidence]}{b.fresh ? "" : " · some facts may be out of date"}{genre ? ` · genre: ${genre}` : ""}</p>
      <H>Facts</H>
      <List items={b.facts} empty="No sourced facts.">
        {(f) => <>{f.text} <span className="small">· {f.kind}{f.dated && " · dated"}{f.sourceIds.map((id) => { const s = src.get(id); return s ? <span key={id}> · <Link url={s.url}>{s.publisher}</Link></span> : null; })}</span></>}
      </List>
      <H>Angles</H>
      <List items={b.angles} empty="No angles.">{(a) => <><b>{a.title}</b> {a.hook}</>}</List>
      {b.myths.length > 0 && (<><H>Myths</H><List items={b.myths}>{(m) => <>{m.myth} <span className="small">→ {m.truth}</span></>}</List></>)}
      <H>Sources</H>
      <List items={b.sources} empty="No sources.">{(s) => <><Link url={s.url}>{s.title || s.publisher}</Link> <span className="small">· {s.publisher}{s.date && ` · ${s.date}`} · {TIER[s.tier] ?? ""}</span></>}</List>
    </div>
  );
}

function Detail({ id, S, onApprove }: { id: string; S: AppState; onApprove(ep: string): Promise<void> }) {
  const r = S.run!;
  const p: PostedView | undefined = S.stores.posted.find((x) => x.episode === r.episode);
  switch (id) {
    case "research":
      // S40.2: the web research brief; S40.1 runs keep only the genre; a run from before them shows its outliers.
      if (r.research) return <Brief b={r.research} genre={r.genre} />;
      if (!r.outliers) return (<><H>Your genre</H><p className="small">{r.genre ?? "Not worked out yet."} Other creators' Shorts are no longer studied.</p></>);
      return (<><H>Outliers</H><List items={r.outliers} empty="No outliers in this run.">{(o) => <><Link url={o.url}>{o.title}</Link> <span className="small">· {o.channel} · {fmt(o.views)} views · {o.multiple}×</span></>}</List></>);
    case "specs":
    case "specreview": {
      // E38: a 3D Gadget Showcase's specs: the review while it waits, then the featured list with its sources.
      const g = r.gadget;
      if (!g) return (<><H>Not a gadget showcase</H><p className="small">This step runs only for the 3D Gadget Showcase template.</p></>);
      if (g.review?.status === "waiting" && !r.failed) return <SpecReview key={r.date} runId={r.date} g={g} />;
      const list = g.featured ?? g.specs ?? [];
      return (
        <>
          <H>{g.featured ? `Featured specs of ${g.product || g.name}` : `Specs of ${g.product || g.name}`}</H>
          <List items={list} empty="No specs yet.">{(x) => <><b>{x.name}</b> {x.value}{x.source && <> <span className="small">· <Link url={x.source}>{new URL(x.source).hostname}</Link></span></>}</>}</List>
          {g.review?.status === "approved" && <p className="small" id="spec-reviewed">Reviewed by you.</p>}
        </>
      );
    }
    case "hooks":
      return (<><H>New hooks this run</H><List items={r.hooks}>{(x) => <><b>{x.type}</b> {x.hook}</>}</List></>);
    case "bank":
      return (<><H>Newest in the hook bank</H><List items={S.stores.hookBank}>{(x) => <><b>{x.type}</b> {x.hook}{x.source === "OUR HIT" && <> <span className="tag">our hit</span></>}</>}</List></>);
    case "map":
      return (<><H>Content map</H><List items={S.stores.contentMap.slice(-25).reverse()}>{(x) => <><span className="tag">{x.status}</span> {x.topic}{x.episode && <span className="small"> · {x.episode}</span>}</>}</List></>);
    case "lessons":
    case "lesson":
      return (<><H>Lessons (every script obeys them)</H><List items={S.stores.lessons} empty="No lessons yet: they come from flops.">{(x) => <>{x.lesson} <span className="small">· from {x.from}</span></>}</List></>);
    case "strategy":
      return r.topic ? (<><H>Topic</H><p>{r.topic.topic}</p><dl className="kv"><dt>Angle</dt><dd>{r.topic.angle}</dd><dt>Twist</dt><dd>{r.topic.twist}</dd><dt>Why</dt><dd>{r.topic.why}</dd></dl></>) : null;
    case "script":
      return r.script ? (
        <>
          <H>{r.script.title || "Script"}</H>
          {r.angle && <p className="small" id="run-angle">Your angle: {r.angle}</p>}
          {r.safety && <SafetyCard s={r.safety} id="run-safety" open={r.review?.status === "waiting"} />}
          {r.review?.status === "waiting" && !r.failed ? (
            <ReviewEditor key={r.date} runId={r.date} lines={r.script.lines} />
          ) : (
            <ol className="lines" start={0}>{r.script.lines.map((l, i) => <li key={i}>{shown(l)}</li>)}</ol>
          )}
          {r.review?.status === "approved" && (
            <p className="small" id="run-reviewed">Reviewed by you{r.review.editedPct ? ` (${r.review.editedPct}% changed)` : ""}.</p>
          )}
          {r.script.hook && <p className="small">Hook template ({r.script.hookType}): {r.script.hook}</p>}
        </>
      ) : null;
    case "factcheck": {
      const f = r.factcheck;
      if (!f) return null;
      return (
        <>
          <H>{f.pass ? "Passed" : "Not passed"}</H>
          {f.flags?.length ? <List items={f.flags}>{(x) => <><b>{x.severity}</b> line {x.line}: {x.problem}<br /><span className="small">Fix: {x.fix}</span></>}</List> : <p className="small">No flags.</p>}
          <H>Sources</H>
          <List items={f.sources}>{(s) => <><Link url={s.url} /><br /><span className="small">{s.supports}</span></>}</List>
        </>
      );
    }
    case "style":
      return r.style ? <p>Style: <b>{r.style}</b>{r.video?.mood && ` · mood ${r.video.mood}`}</p> : null;
    case "video": {
      const v = r.video;
      if (!v) return null;
      return (
        <>
          <dl className="kv">
            <dt>Episode</dt><dd>{r.episode} · {v.slug}</dd>
            <dt>Length</dt><dd>{Math.round(v.duration ?? 0)} s</dd>
            <dt>Music</dt><dd>{v.music || "none"}</dd>
            <dt>Scenes</dt><dd>{(v.scenes ?? []).join(", ")}</dd>
          </dl>
          {v.images && (
            <>
              <H>Pictures</H>
              {r.images && <p className="small">{r.images.mock ? "Placeholders (MOCK_IMAGE_GEN): $0.00" : `${r.images.made} drawn by fal.ai: $${r.images.usd.toFixed(2)}`}{r.images.reused.length > 0 && ` · ${r.images.reused.length} reused a neighbour's`}</p>}
              <ol className="pics">
                {v.images.map((x, i) => (
                  <li key={i}>
                    <img src={media(x.file)} alt={`Picture ${i + 1}`} loading="lazy" />
                    <span className="small"><b>{i + 1}</b> · line {x.from === x.to ? x.from : `${x.from}–${x.to}`}<br />{x.prompt}</span>
                  </li>
                ))}
              </ol>
            </>
          )}
          {v.sheet && (<><H>Contact sheet</H><a href={media(v.sheet)} target="_blank" rel="noopener noreferrer"><img className="sheet" src={media(v.sheet)} alt={`Contact sheet of ${r.episode}`} /></a></>)}
        </>
      );
    }
    case "framecheck":
      return (
        <>
          <List items={r.framecheck?.rounds} empty="No frame-check rounds.">{(x) => <>Round {x.round}: {x.verdict}</>}</List>
          {r.render?.mp4 && (<><H>Video</H><video className="player" controls playsInline preload="metadata" src={media(r.render.mp4)} /></>)}
        </>
      );
    case "cover": {
      const m = r.meta;
      if (!m) return null;
      return (
        <>
          {m.cover && <img className="cover" src={media(m.cover)} alt={`Cover of ${r.episode}`} />}
          <dl className="kv">
            <dt>Title</dt><dd>{m.title}</dd>
            <dt>Description</dt><dd style={{ whiteSpace: "pre-line" }}>{m.description}</dd>
            <dt>Hashtags</dt><dd>{(m.hashtags ?? []).join(" ")}</dd>
            <dt>Tags</dt><dd>{(m.tags ?? []).join(", ")}</dd>
            <dt>Pinned</dt><dd>{m.pinnedComment}</dd>
          </dl>
        </>
      );
    }
    case "approval": {
      const a = r.approval;
      if (!a) return null;
      const waiting = a.status === "asked" || a.status === "edit-asked";
      return (
        <>
          <dl className="kv">
            <dt>Version</dt><dd>v{a.version} · {a.channel}</dd>
            <dt>Status</dt><dd>{a.status}{a.by && ` by ${a.by}`}</dd>
            {a.editRequest && (<><dt>Edit</dt><dd>{a.editRequest}</dd></>)}
          </dl>
          <List items={a.history.slice().reverse()}>{(x) => <>v{x.version} {x.status} <span className="small">{new Date(x.at).toLocaleString()}{x.note && ` · ${x.note}`}</span></>}</List>
          {waiting && r.episode && (
            <>
              <div className="bar">
                <Button main id="p-approve" onClick={(e) => !confirm(`Approve ${r.episode} for publishing?`) && e.preventDefault()} action={() => onApprove(r.episode!)}>
                  {`Approve ${r.episode} v${a.version}`}
                </Button>
              </div>
              <p className="small">
                Approving here also runs a tick: it goes to YouTube as a private video and gets an upload pack. <a href={`/dashboard/drafts?ep=${encodeURIComponent(r.episode)}`}>Review {r.episode} in Video drafts</a>
              </p>
            </>
          )}
        </>
      );
    }
    case "publish": {
      const u = r.publish;
      if (!u) return null;
      const yt = u.youtubeId ?? p?.youtubeId;
      return (
        <>
          <dl className="kv">
            <dt>How</dt><dd>{u.mode === "pack" ? "Upload pack (upload by hand)" : "Scheduled on YouTube"}</dd>
            <dt>Post time</dt><dd>{new Date(u.postAt).toLocaleString()}</dd>
            <dt>Archive</dt><dd>{u.archive}</dd>
            {yt && (<><dt>YouTube</dt><dd><YT id={yt} /></dd></>)}
          </dl>
          {u.pack && <p><a href={media(u.pack)} target="_blank" rel="noopener noreferrer">Open upload-pack.txt</a></p>}
        </>
      );
    }
    case "analytics": {
      if (!p) return <p className="small">Not posted yet.</p>;
      const v = p.verdict;
      return (
        <>
          {v ? (
            <>
              <p><b>{v.kind}</b>{v.multiple != null && ` · ${v.multiple}× your normal (${fmt(v.median)} views)`}</p>
              <p className="small">{v.basis}</p>
            </>
          ) : <p className="small">No verdict yet.</p>}
          <H>Snapshots</H>
          <List items={p.stats} empty="No snapshots yet.">
            {(s) => <>Day {s.day}: {fmt(s.views)} views{s.likes != null && ` · ${fmt(s.likes)} likes`}{s.averageViewPercentage != null && ` · ${s.averageViewPercentage}% viewed`}{s.source === "public" && <span className="small"> (public counts)</span>}</>}
          </List>
          <YT id={p.youtubeId} />
        </>
      );
    }
    case "remix":
      return (<><H>Remix hooks from our hits</H><List items={S.stores.hookBank.filter((x) => x.source === "OUR HIT")} empty="No hits yet.">{(x) => <><b>{x.type}</b> {x.hook}</>}</List></>);
    default:
      return null;
  }
}
