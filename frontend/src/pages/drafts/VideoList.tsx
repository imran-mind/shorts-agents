// E25 (issue #21): "Your videos" on Video drafts: every video started lately, each with its own progress; filter
// tabs with counts; a card opens that video's workflow (/dashboard/runs?run=<runId>); a failed one can be retried
// from the step it stopped at. Polled every 3 s (the dashboard's live mechanism).
import { useState } from "react";
import type { ApiMessage, VideoRow, VideoList as VideoListData } from "@contract";
import { usePolled } from "../../api/AppState.tsx";
import { post, q } from "../../api/client.ts";
import { money } from "../../lib/format.ts";
import { ratioOf } from "../../lib/layout.ts";
import { FILTERS, filterRows, startedText, type VideoFilter } from "../../lib/videos.ts";
import { Button } from "../../ui/Button.tsx";
import { VERDICT } from "../../lib/safety.ts";

/** E28: the safety verdict on a row (the full checklist is on the draft card). */
const SafetyTag = ({ v }: { v: NonNullable<VideoRow["safety"]> }) => (
  <span className={`tag safety ${VERDICT[v].cls}`} data-verdict={v} title="Monetization safety (guidance only)">{VERDICT[v].icon} {VERDICT[v].text}</span>
);

export function VideoList({ filter, onFilter }: { filter: VideoFilter; onFilter: (f: VideoFilter) => void }) {
  const v = usePolled<VideoListData>("/api/videos", 3000);
  const [note, setNote] = useState<{ text: string; cls: string } | null>(null);
  if (!v.data) return <section className="vlist" id="vlist" aria-busy="true" />;
  const rows = filterRows(v.data.videos, filter);
  const retry = async (r: VideoRow) => {
    try {
      setNote({ text: (await post<ApiMessage>(`/api/retry${q({ run: r.runId })}`)).message, cls: "ok" });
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
              {r.state === "failed" && <Button action={() => retry(r)} aria-label={`Retry ${r.title}`}>Retry</Button>}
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
        <span className="tag lbadge">{ratioOf(r.layout)}</span> {startedText(r.startedAt)}{r.episode ? ` · ${r.episode}` : ""}{r.costUsd ? ` · ${money(r.costUsd)}` : ""}
        {r.template && <> <span className="tag tpl-label">{r.template}</span></>}
      </span>
      <span className="vstage">{r.state === "completed" ? "Completed" : r.stage}{r.safety && <> <SafetyTag v={r.safety} /></>}</span>
      {(r.state === "making" || r.state === "failed") && (
        <span className="vbar" role="progressbar" aria-label={`${r.title}: ${r.progress}%`} aria-valuenow={r.progress} aria-valuemin={0} aria-valuemax={100}>
          <i style={{ width: `${r.progress}%` }} />
        </span>
      )}
    </>
  );
}
