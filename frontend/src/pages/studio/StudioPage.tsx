// E32 (issue #16): Recording Studio. The creator uploads a recording of themselves; the server keeps their real voice,
// transcribes every word with its timing and animates scenes, captions and music over it. The result is a video like
// any other (Video drafts, approval, publishing). Upload with progress and Cancel; past projects below.
import { useRef, useState, type DragEvent } from "react";
import type { ApiMessage, EditStyleId, RecordingLanguage, RecordingLimits, VideoList } from "@contract";
import { useAppState, usePolled } from "../../api/AppState.tsx";
import { q, uploadFile } from "../../api/client.ts";
import { useFeatures } from "../../app/Features.tsx";
import { money } from "../../lib/format.ts";
import { ratioOf } from "../../lib/layout.ts";
import { fileProblem, HOW, LANGUAGES, nameOf, recordings, sizeText, typeOf } from "../../lib/studio.ts";
import { startedText } from "../../lib/videos.ts";
import { Button } from "../../ui/Button.tsx";
import type { PageProps } from "../index.ts";

export function StudioPage(_: PageProps) {
  const { state } = useAppState();
  const { visible } = useFeatures();
  const limits = usePolled<RecordingLimits>(visible("recordingStudio") ? "/api/recording/limits" : null, 60_000);
  const list = usePolled<VideoList>("/api/videos", 3000);
  const [file, setFile] = useState<File | null>(null);
  const [lang, setLang] = useState<RecordingLanguage>("auto");
  const [style, setStyle] = useState<EditStyleId | "">("");
  const [progress, setProgress] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ text: string; cls: string } | null>(null);
  const [over, setOver] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const l = limits.data;
  const styles = state?.profile.editStyles ?? [];

  if (!visible("recordingStudio")) return <section className="page band" data-page="studio"><p className="dempty">Recording Studio is turned off on this site.</p></section>;

  const choose = (f: File | null | undefined) => {
    setMsg(null);
    if (!f) return;
    const problem = l ? fileProblem(f, l) : null;
    if (problem) {
      setFile(null);
      return setMsg({ text: problem, cls: "bad" });
    }
    setFile(f);
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    choose(e.dataTransfer.files[0]);
  };
  const send = async () => {
    if (!file || !l) return;
    const type = typeOf(file.name, file.type, l.types);
    if (!type) return;
    const body = new File([file], file.name, { type });
    abort.current = new AbortController();
    setProgress(0);
    setMsg(null);
    try {
      const r = await uploadFile<ApiMessage>(`/api/recording/upload${q({ lang, name: nameOf(file.name), ...(style ? { style } : {}) })}`, body, setProgress, abort.current.signal);
      setMsg({ text: r.message, cls: "ok" });
      setFile(null);
      if (input.current) input.current.value = "";
      await list.reload();
    } catch (x) {
      setMsg({ text: (x as Error).message, cls: "bad" });
    } finally {
      setProgress(null);
      abort.current = null;
    }
  };

  const projects = recordings(list.data?.videos ?? []);
  const busy = progress !== null;
  return (
    <section className="page band" data-page="studio" id="studio">
      <div className="phead">
        <div>
          <h1>Recording Studio</h1>
          <p>Upload a video or voice recording of yourself. Your real voice stays; we animate scenes, captions and music to match every word.</p>
        </div>
      </div>

      <ol className="studio-how" id="studio-how" aria-label="How it works">
        {HOW.map((h, i) => (
          <li key={h.id}>
            <b>{i + 1}. {h.title}</b>
            <span className="small">{h.text}</span>
          </li>
        ))}
      </ol>

      <section className="panel" aria-labelledby="studio-up-h">
        <h3 id="studio-up-h">New recording</h3>
        {l && !l.ready && (
          <p className="note warn" id="studio-key" role="note">Recording Studio transcribes with OpenAI: add an OpenAI API key in <a href="/dashboard/setup">Set up</a> first.</p>
        )}
        <label
          className={`drop${over ? " over" : ""}`}
          id="studio-drop"
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={drop}
        >
          <input
            ref={input}
            type="file"
            id="studio-file"
            accept={(l?.types ?? []).join(",") + ",.mp4,.mov,.webm,.m4a,.mp3,.wav"}
            disabled={busy}
            onChange={(e) => choose(e.target.files?.[0])}
          />
          <b>{file ? file.name : "Drop your recording here, or tap to choose"}</b>
          <span className="small" id="studio-limits">
            {file ? sizeText(file.size) : l ? `MP4, MOV, WebM, M4A, MP3 or WAV · up to ${l.maxMb} MB and ${l.maxMinutes} minutes` : "…"}
          </span>
        </label>
        <dl className="facts">
          <div>
            <dt><label htmlFor="studio-lang">You speak in</label></dt>
            <dd>
              <select id="studio-lang" value={lang} disabled={busy} onChange={(e) => setLang(e.target.value as RecordingLanguage)}>
                {LANGUAGES.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            </dd>
          </div>
          {visible("editingStyle") && styles.length > 0 && (
            <div>
              <dt><label htmlFor="studio-style">Editing style</label></dt>
              <dd>
                <select id="studio-style" value={style} disabled={busy} onChange={(e) => setStyle(e.target.value as EditStyleId | "")}>
                  <option value="">My default (Video settings)</option>
                  {styles.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              </dd>
            </div>
          )}
        </dl>
        {busy && (
          <div className="upbar" id="studio-progress" role="progressbar" aria-label="Upload" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((progress ?? 0) * 100)}>
            <i style={{ width: `${Math.round((progress ?? 0) * 100)}%` }} />
          </div>
        )}
        <div className="bar" style={{ marginTop: 12 }}>
          <Button main id="studio-go" busy={busy} busyLabel={`Uploading… ${Math.round((progress ?? 0) * 100)}%`} disabled={!file || !l} action={send}>
            Upload and animate
          </Button>
          {busy && <button type="button" id="studio-cancel" onClick={() => abort.current?.abort()}>Cancel</button>}
          <span className={`small${msg ? ` ${msg.cls}` : ""}`} id="studio-msg" role="status">{msg?.text ?? ""}</span>
        </div>
      </section>

      <section className="vlist" id="studio-list" aria-labelledby="studio-list-h">
        <h2 id="studio-list-h">Your recordings</h2>
        {projects.length ? (
          <ul className="vrows">
            {projects.map((r) => (
              <li key={r.runId} className={`vrow s-${r.state}`} data-run={r.runId}>
                <a className="vopen" href={`/dashboard/runs?run=${encodeURIComponent(r.runId)}`} aria-label={`Open ${r.title}`}>
                  <span className="vtitle">{r.state === "making" && <i className="pulse" aria-hidden="true" />}{r.title}</span>
                  <span className="vmeta"><span className="tag lbadge">{ratioOf(r.layout)}</span> {startedText(r.startedAt)}{r.episode ? ` · ${r.episode}` : ""}{r.costUsd ? ` · ${money(r.costUsd)}` : ""}</span>
                  <span className="vstage">{r.state === "completed" ? "Ready: see Video drafts" : r.stage}</span>
                  {(r.state === "making" || r.state === "failed") && (
                    <span className="vbar" role="progressbar" aria-label={`${r.title}: ${r.progress}%`} aria-valuenow={r.progress} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${r.progress}%` }} /></span>
                  )}
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dempty" id="studio-empty">{list.data ? "No recordings yet. Your first one will show here while it's made." : "…"}</p>
        )}
      </section>
    </section>
  );
}
