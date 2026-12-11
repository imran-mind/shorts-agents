// E34 (issue #46): "Download & Publish Manually": a finished video's file, thumbnail and ready-to-paste text for YouTube
// and Instagram, for creators who upload by hand. A modal on desktop, a bottom sheet on phones (the .sheet styles).
// The text is the creator's to edit (kept in local state; saved to the video), with live counters, Copy and Regenerate.
import { useEffect, useRef, useState } from "react";
import type { DownloadInfo, DownloadLink, DownloadMetaResult, MetaField, PlatformMetadata, UploadPlatform } from "@contract";
import { API, get, post, q } from "../api/client.ts";
import { anyOver, copyText, counter, FIELD_LABEL, fileLine, GUIDE, parseHashtags, parseTags, PLATFORM_FIELDS, recommended } from "../lib/download.ts";
import { Button } from "./Button.tsx";

type Note = { text: string; cls: "ok" | "err" } | null;

/** The Download button for a finished video; opens the panel. */
export function DownloadButton({ runId, title, ready = true, downloaded }: { runId: string; title: string; ready?: boolean; downloaded?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="dl-open" data-download={runId} disabled={!ready} title={ready ? undefined : "Available when the video is ready"} aria-label={`Download ${title}`} onClick={() => setOpen(true)}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m0 0l-5-5m5 5l5-5M4 21h16" /></svg>
        {" "}Download
      </button>
      {downloaded && <span className="tag dl-badge" title="You downloaded it">Downloaded</span>}
      {open && <DownloadPanel runId={runId} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Saves a downloaded file: the browser's download (a link with `download`). */
function saveFile(url: string, name: string): void {
  const a = document.createElement("a");
  a.href = API + url;
  a.download = name;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
}

/** The phone's share sheet takes files (save to the gallery, share to Instagram or YouTube). */
function canShareFiles(): boolean {
  try {
    return typeof navigator.share === "function" && !!navigator.canShare?.({ files: [new File([""], "v.mp4", { type: "video/mp4" })] });
  } catch {
    return false;
  }
}

export function DownloadPanel({ runId, onClose }: { runId: string; onClose(): void }) {
  const [info, setInfo] = useState<DownloadInfo | null>(null);
  const [meta, setMeta] = useState<PlatformMetadata | null>(null);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<UploadPlatform>("youtube");
  const [note, setNote] = useState<Note>(null);
  const [copied, setCopied] = useState<MetaField | null>(null);
  const [share] = useState(canShareFiles);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    get<DownloadInfo>(`/api/download/info${q({ run: runId })}`)
      .then((i) => live && (setInfo(i), setMeta(i.metadata)))
      .catch((x: Error) => live && setNote({ text: x.message, cls: "err" }));
    return () => void (live = false);
  }, [runId]);
  useEffect(() => {
    box.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const fail = (x: unknown) => setNote({ text: (x as Error).message, cls: "err" });
  const link = (kind: "video" | "cover" | "zip") => post<DownloadLink>(`/api/download/link${q({ run: runId, kind, platform: tab })}`);
  const download = async (kind: "video" | "cover" | "zip") => {
    try {
      const l = await link(kind);
      saveFile(l.url, l.fileName);
      setNote({ text: `Downloading ${l.fileName}`, cls: "ok" });
    } catch (x) {
      fail(x);
    }
  };
  const shareVideo = async () => {
    try {
      const l = await link("video");
      const blob = await (await fetch(API + l.url)).blob();
      await navigator.share({ files: [new File([blob], l.fileName, { type: "video/mp4" })], title: meta?.youtube.title });
    } catch (x) {
      if ((x as Error).name !== "AbortError") fail(x);
    }
  };
  const copy = async (field: MetaField) => {
    if (!meta) return;
    try {
      await navigator.clipboard.writeText(copyText(meta, field));
      setCopied(field);
      setTimeout(() => setCopied((f) => (f === field ? null : f)), 2000);
      void post(`/api/download/copied${q({ run: runId, field, platform: tab })}`).catch(() => {});
    } catch {
      setNote({ text: "Your browser didn't allow copying: select the text and copy it", cls: "err" });
    }
  };
  const regenerate = async (field: MetaField) => {
    try {
      const r = await post<DownloadMetaResult>(`/api/download/regenerate${q({ run: runId, field })}`);
      // Only the rewritten field changes; the creator's other unsaved edits stay.
      setMeta((m) => (m ? (field === "caption" || field === "hashtags" ? { ...m, instagram: { ...m.instagram, [field]: r.metadata.instagram[field] } } : { ...m, youtube: { ...m.youtube, [field]: r.metadata.youtube[field] } }) : r.metadata));
      setNote({ text: r.message, cls: "ok" });
    } catch (x) {
      fail(x);
    }
  };
  const save = async () => {
    if (!meta) return;
    try {
      const r = await post<DownloadMetaResult>(`/api/download/meta${q({ run: runId })}`, meta);
      setMeta(r.metadata);
      setDirty(false);
      setNote({ text: r.message, cls: "ok" });
    } catch (x) {
      fail(x);
    }
  };
  const edit = (field: MetaField, value: string) => {
    setDirty(true);
    setMeta((m) => {
      if (!m) return m;
      if (field === "tags") return { ...m, youtube: { ...m.youtube, tags: parseTags(value) } };
      if (field === "hashtags") return { ...m, instagram: { ...m.instagram, hashtags: parseHashtags(value) } };
      if (field === "caption") return { ...m, instagram: { ...m.instagram, caption: value } };
      return { ...m, youtube: { ...m.youtube, [field]: value } };
    });
  };

  return (
    <div className="sheetback" onClick={onClose}>
      <div className="sheet dlsheet" id="dl-panel" role="dialog" aria-modal="true" aria-labelledby="dl-h" tabIndex={-1} ref={box} onClick={(e) => e.stopPropagation()}>
        <span className="grab" aria-hidden="true" />
        <div className="dlhead">
          <h2 id="dl-h">Download &amp; Publish Manually</h2>
          <button type="button" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        {!info || !meta ? (
          <p className="small" role="status" aria-busy={!note}>{note?.text ?? "Getting your video ready…"}</p>
        ) : (
          <>
            <p className="dlfile"><b>{info.title}</b> <span id="dl-file">{fileLine(info)}</span></p>
            {info.disclosure.required && (
              <p className="dlnote" id="dl-disclosure">⚠ When uploading to YouTube, select 'Yes' for altered or synthetic content ({info.disclosure.reasons.join("; ")}).</p>
            )}
            <div className="dlbtns">
              <Button main action={() => download("video")} id="dl-video">Download video</Button>
              {info.coverFileName && <Button action={() => download("cover")} id="dl-cover">Download thumbnail</Button>}
              <Button action={() => download("zip")} id="dl-zip">Download all (ZIP)</Button>
              {share && <Button action={shareVideo} id="dl-share">Share…</Button>}
            </div>
            <div className="dltabs" role="tablist" aria-label="Platform">
              {(["youtube", "instagram"] as const).map((p) => (
                <button key={p} type="button" role="tab" id={`dl-tab-${p}`} aria-selected={tab === p} aria-controls="dl-fields" onClick={() => setTab(p)}>
                  {p === "youtube" ? "YouTube" : "Instagram"}
                </button>
              ))}
            </div>
            <div id="dl-fields" role="tabpanel" aria-labelledby={`dl-tab-${tab}`}>
              <p className="small">{recommended(info.layout, tab)}</p>
              {PLATFORM_FIELDS[tab].map((f) => {
                const cnt = counter(meta, f, info.limits);
                const value = f === "tags" ? meta.youtube.tags.join(", ") : f === "hashtags" ? meta.instagram.hashtags.join(" ") : f === "caption" ? meta.instagram.caption : meta.youtube[f];
                const long = f === "description" || f === "caption";
                return (
                  <div className="dlfield" key={f} data-field={f}>
                    <div className="dlrow">
                      <label htmlFor={`dl-${f}`}>{FIELD_LABEL[f]}</label>
                      <span className="dlacts">
                        <button type="button" onClick={() => copy(f)} aria-label={`Copy ${FIELD_LABEL[f].toLowerCase()}`}>{copied === f ? "Copied ✓" : "Copy"}</button>
                        <Button action={() => regenerate(f)} aria-label={`Regenerate ${FIELD_LABEL[f].toLowerCase()}`} busyLabel="Writing…">Regenerate</Button>
                      </span>
                    </div>
                    {long ? (
                      <textarea id={`dl-${f}`} rows={f === "description" ? 6 : 5} value={value} onChange={(e) => edit(f, e.target.value)} />
                    ) : (
                      <FieldInput id={`dl-${f}`} value={value} onChange={(v) => edit(f, v)} />
                    )}
                    <span className={`dlcount${cnt.over ? " over" : ""}`} aria-live="polite">{cnt.text}</span>
                  </div>
                );
              })}
              {dirty && (
                <Button main action={save} disabled={anyOver(meta, info.limits)} id="dl-save">Save changes</Button>
              )}
              <details className="dlguide">
                <summary>How to upload manually on {tab === "youtube" ? "YouTube" : "Instagram"}</summary>
                <ol>{GUIDE[tab].map((s) => <li key={s}>{s}</li>)}</ol>
              </details>
              {info.connectPrompt && tab === "youtube" && (
                <p className="small"><a href="/dashboard/profile">Connect YouTube to publish in one click</a></p>
              )}
            </div>
            <p className={`small${note ? ` ${note.cls}` : ""}`} id="dl-msg" role="status">{note?.text ?? ""}</p>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * A one-line field: tags and hashtags are typed as text and kept as lists, so the text stays as typed (a trailing comma
 * or space is kept) until it is left; then it shows the cleaned list.
 */
function FieldInput({ id, value, onChange }: { id: string; value: string; onChange(v: string): void }) {
  const [text, setText] = useState<string | null>(null);
  return <input id={id} type="text" value={text ?? value} onFocus={() => setText(value)} onBlur={() => setText(null)} onChange={(e) => (setText(e.target.value), onChange(e.target.value))} />;
}
