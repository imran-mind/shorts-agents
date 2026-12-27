// E51 S51.2 (#195): the draft as each platform will show it.
import { useEffect, useState } from "react";
import type { AppPost, KindRule, PlatformRules, PostPlatform } from "@contract";
import { API, get, media } from "../../api/client.ts";
import { pagesOn, postedText } from "../../lib/preview.ts";
import { PLATFORMS } from "../../lib/status.ts";
import { Button } from "../../ui/Button.tsx";

const ACTIONS: Partial<Record<PostPlatform, string>> = { linkedin: "Like · Comment · Repost · Send", x: "Reply · Repost · Like · Views" };

export function Preview({ post: p, name, kindRules }: { post: AppPost; name: string; kindRules?: KindRule | undefined }) {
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
