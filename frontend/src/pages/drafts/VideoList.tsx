// E25 (issue #21): "Your videos" on Video drafts: every video started lately, each with its own progress; filter
// tabs with counts; a card opens that video's workflow (/dashboard/runs?run=<runId>); a failed one can be retried
// from the step it stopped at. Polled every 3 s (the dashboard's live mechanism).
import { useState } from "react";
import type { ApiMessage, RetryMode, RetryPreview, VideoRow, VideoList as VideoListData } from "@contract";
import { usePolled } from "../../api/AppState.tsx";
import { get, post, q } from "../../api/client.ts";
import { money } from "../../lib/format.ts";
import { ratioOf } from "../../lib/layout.ts";
import { FILTERS, filterRows, retriesNote, retryQuestion, startedText, type VideoFilter } from "../../lib/videos.ts";
import { Button } from "../../ui/Button.tsx";
import { VERDICT } from "../../lib/safety.ts";
import { DownloadButton } from "../../ui/DownloadPanel.tsx";
import { useFeatures } from "../../app/Features.tsx";

/** E28: the safety verdict on a row (the full checklist is on the draft card). */
const SafetyTag = ({ v }: { v: NonNullable<VideoRow["safety"]> }) => (
  <span className={`tag safety ${VERDICT[v].cls}`} data-verdict={v} title="Monetization safety (guidance only)">{VERDICT[v].icon} {VERDICT[v].text}</span>
);

export function VideoList({ filter, onFilter }: { filter: VideoFilter; onFilter: (f: VideoFilter) => void }) {
  const v = usePolled<VideoListData>("/api/videos", 3000);
  const { visible } = useFeatures();
  const [note, setNote] = useState<{ text: string; cls: string } | null>(null);
  if (!v.data) return <section className="vlist" id="vlist" aria-busy="true" />;
  const rows = filterRows(v.data.videos, filter);
  // E33 (issue #45): what is reused and what runs again, asked before it starts; then the run goes on from there.
  const retry = async (r: VideoRow, mode: RetryMode = "resume", step?: string) => {
    try {
      const query = q({ run: r.runId, mode, step });
      const preview = await get<RetryPreview>(`/api/retry/plan${query}`);
      if (!confirm(retryQuestion(preview, r.title))) return;
      setNote({ text: (await post<ApiMessage>(`/api/retry${query}`)).message, cls: "ok" });
      await v.reload();
    } catch (x) {
      setNote({ text: (x as Error).message, cls: "err" });
    }
  };
  return (
    <section className="vlist" id="vlist" aria-labelledby="vlist-h">
      <h2 id="vlist-h">Your videos</h2>
      <div className="vtabs" role="tablist" aria-label="Show videos">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" role="tab" aria-selected={filter === f.id} data-filter={f.id} onClick={() => onFilter(f.id)}>
            {f.label} ({v.data!.counts[f.id]})
          </button>
        ))}
      </div>
      {rows.length ? (
        <ul className="vrows">
          {rows.map((r) => (
            <li key={r.runId || "queued"} className={`vrow s-${r.state}`} data-run={r.runId}>
              {r.runId ? (
                <a className="vopen" href={`/dashboard/runs?run=${encodeURIComponent(r.runId)}`} aria-label={`Open the workflow of ${r.title}`}>
                  <VideoBody r={r} />
                </a>
              ) : (
                <div className="vopen"><VideoBody r={r} /></div>
              )}
              {r.state === "review" && (
                <a className="btn main" href={`/dashboard/runs?run=${encodeURIComponent(r.runId)}&node=script`} data-review={r.runId}>Review script</a>
              )}
              {r.state === "failed" && <RetryActions r={r} retry={retry} />}
              {r.state === "completed" && visible("downloadPack") && (
                <span className="vdl"><DownloadButton runId={r.runId} title={r.title} downloaded={r.downloaded} /></span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="dempty">No videos here.</p>
      )}
      <p className={`small${note ? ` ${note.cls}` : ""}`} id="vlist-msg" role="status">{note?.text ?? ""}</p>
    </section>
  );
}

function VideoBody({ r }: { r: VideoRow }) {
  return (
    <>
      <span className="vtitle">
        {r.state === "making" && <i className="pulse" aria-hidden="true" />}
        {r.title}
      </span>
      <span className="vmeta">
        <span className="tag lbadge">{ratioOf(r.layout)}</span> {startedText(r.startedAt)}{r.episode ? ` · ${r.episode}` : ""}{r.costUsd ? ` · ${money(r.costUsd)}${retriesNote(r.retries)}` : ""}
        {r.template && <> <span className="tag tpl-label">{r.template}</span></>}
      </span>
      <span className="vstage">{r.state === "completed" ? "Completed" : r.stage}{r.safety && <> <SafetyTag v={r.safety} /></>}</span>
      {r.state === "failed" && r.retry && <span className={`vwhy k-${r.retry.kind}`}>{r.retry.reason}</span>}
      {(r.state === "making" || r.state === "failed") && (
        <span className="vbar" role="progressbar" aria-label={`${r.title}: ${r.progress}%`} aria-valuenow={r.progress} aria-valuemin={0} aria-valuemax={100}>
          <i style={{ width: `${r.progress}%` }} />
        </span>
      )}
    </>
  );
}

/** E33: a failed video's buttons: "Retry from [step]" (reuses every finished step) and ⋯ → start over or redo from a step. */
function RetryActions({ r, retry }: { r: VideoRow; retry: (r: VideoRow, mode?: RetryMode, step?: string) => Promise<void> }) {
  const info = r.retry;
  if (info && info.retries >= info.maxRetries)
    return <span className="small err vsupport">Retried {info.retries} times: start a new video, or contact support</span>;
  const from = r.stage?.replace(/^Failed at /, "") ?? "";
  const label = r.step ? `Retry from ${STEP_NAME[r.step] ?? from}` : "Retry";
  return (
    <span className="vretry">
      <Button main action={() => retry(r)} aria-label={`Retry ${r.title}`}>{label}</Button>
      <details className="vmore">
        <summary aria-label={`More retry options for ${r.title}`}>⋯</summary>
        <div className="vmenu" role="group" aria-label="Retry options">
          <Button action={() => retry(r, "restart")} data-restart={r.runId}>Start over from the beginning</Button>
          {(info?.redo ?? []).map((s) => (
            <Button key={s} action={() => retry(r, "from", s)} data-redo={s}>Redo from {STEP_NAME[s] ?? s}</Button>
          ))}
        </div>
      </details>
    </span>
  );
}

/** The steps' short names (as the server's preview names them). */
const STEP_NAME: Record<string, string> = {
  transcribe: "Transcription", research: "Web research", hooks: "Hooks", strategy: "Topic", script: "Script", factcheck: "Fact check",
  safety: "Safety check", review: "Script review", style: "Style", video: "Video", framecheck: "Render", cover: "Cover",
};
