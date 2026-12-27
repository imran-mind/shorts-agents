// E51 S51.2 (#195): the draft as each platform will show it.
import { useEffect, useState } from "react";
import type { AppPost, KindRule, PlatformRules, PostPlatform } from "@contract";
import { API, get, media, post } from "../../api/client.ts";
import { pagesOn, postedText, xLength } from "../../lib/preview.ts";
import { PLATFORMS } from "../../lib/status.ts";
import { Button } from "../../ui/Button.tsx";

const ACTIONS: Partial<Record<PostPlatform, string>> = { linkedin: "Like · Comment · Repost · Send", x: "Reply · Repost · Like · Views" };

export function Preview({ post: p, name, kindRules, onSaved }: { post: AppPost; name: string; kindRules?: KindRule | undefined; onSaved: (p: AppPost) => void }) {
  const [on, setOn] = useState<PostPlatform>(p.platforms[0]!);
  const [page, setPage] = useState(0);
  const [tries, setTries] = useState(0);
  const [broken, setBroken] = useState("");
  const platform = p.platforms.includes(on) ? on : p.platforms[0];
  if (!platform) return null;
  const paged = p.kind === "carousel" || p.kind === "pdf";
  const hasPicture = paged || p.kind === "image" || ((p.kind === "text" || p.kind === "short") && platform === "instagram");
  const pages = hasPicture ? pagesOn(platform, paged ? 1 + (p.pages?.length ?? 0) : 1) : [];
  const at = Math.min(page, pages.length - 1);
  const card = (n: number) => `${API}/api/app/card?post=${encodeURIComponent(p.id)}&page=${n}&v=${p.version}-${tries}`;
  const text = <p className="upost-text">{postedText(p, platform)}</p>;
  const src = pages.length ? card(pages[at]!) : "";
  const picture = pages.length > 0 && (
    <div>
      {broken === src ? (
        <p className="small err" role="alert">
          We could not make the picture. Your words are kept. <Button onClick={() => setTries(tries + 1)}>Try again</Button>
        </p>
      ) : (
        <img src={src} alt={paged ? `Page ${pages[at]! + 1}: ${pages[at] ? p.pages![pages[at]! - 1]!.title : p.title}` : `Picture: ${p.title}`} width={270} height={338} onError={() => setBroken(src)} />
      )}
      {pages.length > 1 && (
        <div className="upager">
          <Button onClick={() => setPage(at - 1)} disabled={at === 0}>
            Previous page
          </Button>
          <span role="status">
            {at + 1} of {pages.length}
          </span>
          <Button onClick={() => setPage(at + 1)} disabled={at === pages.length - 1}>
            Next page
          </Button>
          <span aria-hidden="true">{pages.map((_, i) => (i === at ? "●" : "○")).join(" ")}</span>
        </div>
      )}
    </div>
  );
  const note = kindRules?.notes[platform];
  return (
    <div className="upreview">
      {p.platforms.length > 1 && (
        <div className="utabs" role="tablist" aria-label="Preview on">
          {p.platforms.map((x) => (
            <button key={x} type="button" role="tab" aria-selected={x === platform} onClick={() => (setOn(x), setPage(0))}>
              {PLATFORMS[x]}
            </button>
          ))}
        </div>
      )}
      <div className="upost" data-on={platform} role="tabpanel" aria-label={PLATFORMS[platform]}>
        <b>{name}</b>
        {p.kind === "video" ? (
          <>
            {p.media[0] ? <video className="uvideo" controls preload="metadata" src={media(p.media[0])} /> : <img src={card(p.look ?? 0)} alt={`Picture: ${p.title}`} width={162} height={288} />}
            {platform === "youtube" && <b>{p.title}</b>}
            {text}
            {p.aiLabel && <p className="small">Made with AI</p>}
          </>
        ) : platform === "instagram" ? (
          <>
            {picture}
            {text}
          </>
        ) : (
          <>
            {text}
            {picture}
          </>
        )}
        {ACTIONS[platform] && (
          <p className="small" aria-hidden="true">
            {ACTIONS[platform]}
          </p>
        )}
      </div>
      {note && <p className="small">{note}</p>}
      <EditText key={platform} post={p} on={platform} onSaved={onSaved} />
    </div>
  );
}

/** The user's name on the previews and the notes of each kind, loaded once for the screen. */
export function usePreviewInfo() {
  const [info, setInfo] = useState<{ name: string; kinds?: PlatformRules["kinds"] }>({ name: "You" });
  useEffect(() => {
    void Promise.all([get<{ settings: { name: string } }>("/api/app/settings"), get<PlatformRules>("/api/app/rules")]).then(
      ([s, r]) => setInfo({ name: s.settings.name || "You", kinds: r.kinds }),
      () => undefined, // the preview works without them
    );
  }, []);
  return info;
}

const saving = new Map<string, Promise<AppPost | null>>();

/** E51 S51.3 (#196): the words of the open platform. Saved when the box is left; X is counted as you type. */
function EditText({ post: p, on, onSaved }: { post: AppPost; on: PostPlatform; onSaved: (p: AppPost) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<AppPost["text"] | null>(null);
  const value = text ?? p.text[on] ?? "";
  const count = xLength(postedText({ ...p, text: { x: value } }, "x"));
  // One save at a time for a post, each on top of the one before (leaving the box and pressing a button happen together).
  const save = (change: (now: AppPost["text"]) => AppPost["text"]) => {
    const run = (saving.get(p.id) ?? Promise.resolve(null)).then(async (last) => {
      const base = last && last.version > p.version ? last : p;
      const saved = await post<AppPost>("/api/app/posts/update", { id: p.id, version: base.version, text: change(base.text) });
      onSaved(saved);
      return saved;
    });
    saving.set(p.id, run.catch(() => null));
    setError("");
    return run.then(
      () => (setText(null), true),
      (e: unknown) => (setError(e instanceof Error ? e.message : String(e)), false),
    );
  };
  const everywhere = async () => {
    let before = p.text;
    const done = await save((t) => {
      before = { ...t, [on]: value };
      return Object.fromEntries(p.platforms.map((x) => [x, value]));
    });
    if (done) setCopied(before);
  };
  return (
    <div className="uedit">
      <label>
        {on === "youtube" ? "Description for YouTube" : `Text for ${PLATFORMS[on]}`}
        <textarea rows={4} maxLength={5000} value={value} onChange={(e) => setText(e.target.value)} onBlur={() => void (value !== (p.text[on] ?? "") && save((t) => ({ ...t, [on]: value })))} />
      </label>
      {on === "x" && (
        <p className="small" role="status">
          {count} of 280 characters{count > 280 && ". Too long for X. Please make it shorter."}
        </p>
      )}
      {p.platforms.length > 1 && <Button onClick={() => void everywhere()}>Use this text everywhere</Button>}
      {copied && (
        <p className="small" role="status">
          Every platform now has this text.{" "}
          <Button
            onClick={() => {
              void save(() => copied);
              setCopied(null);
            }}
          >
            Undo
          </Button>
        </p>
      )}
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
