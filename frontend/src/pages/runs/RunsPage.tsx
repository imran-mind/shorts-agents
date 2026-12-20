// Video generation: every step of the latest run as a graph; click a step to see what it made; Plan / Run / Tick;
// the run log and the live terminal.
import { useEffect, useRef, useState } from "react";
import type { ApiMessage, ApproveResult, CommandStarted } from "@contract";
import { useAppState } from "../../api/AppState.tsx";
import { post, q } from "../../api/client.ts";
import { NODES, restartQuestion, restartTopic, statusOf } from "../../lib/graph.ts";
import { Button } from "../../ui/Button.tsx";
import type { PageProps } from "../index.ts";
import { Graph, type GraphHandle } from "./Graph.tsx";
import { StepPanel } from "./StepPanel.tsx";
import { StepList } from "./StepList.tsx";
import { Terminal } from "./Terminal.tsx";
import { ordinal } from "../../lib/format.ts";

const ids = new Set(NODES.map((n) => n.id));

export function RunsPage({ params }: PageProps) {
  const { state: S } = useAppState();
  const want = params.get("node");
  const runId = params.get("run"); // E25: this video's own workflow (from a Video drafts card)
  const [sel, setSel] = useState<string | null>(want && ids.has(want) ? want : null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const graph = useRef<GraphHandle>(null);
  const logEl = useRef<HTMLOListElement>(null);
  const { st, sub } = S ? statusOf(S) : { st: {}, sub: {} };
  const busy = !!S?.job;
  const again = restartTopic(S?.run);

  const cmd = async (c: "plan" | "run" | "tick") => {
    try {
      const r = await post<CommandStarted>(`/api/cmd${q({ c })}`);
      setNote({ text: r.queued ? `${c} is waiting in line (${ordinal(r.queued)}): it starts by itself` : `${c} started` });
    } catch (x) {
      setNote({ text: (x as Error).message, bad: true });
    }
  };
  const approve = async (ep: string) => {
    try {
      const r = await post<ApproveResult>(`/api/approve${q({ ep })}`);
      setNote({ text: `${r.message} Tick ${r.tick}.` });
    } catch (x) {
      setNote({ text: (x as Error).message, bad: true });
    }
  };
  /** Restart: a new run from the first step, on the same topic (S10.18). The old run's file stays. */
  const restart = async () => {
    try {
      const r = await post<ApiMessage>("/api/generate", { prompt: again ?? "" });
      reset();
      setNote({ text: r.message });
    } catch (x) {
      setNote({ text: (x as Error).message, bad: true });
    }
  };
  /** Back to how the page opens: no step selected, the graph fitted, the terminal at its end. */
  const reset = () => {
    setSel(null);
    setNote(null);
    if (location.pathname + location.search !== "/dashboard/runs") history.replaceState(null, "", "/dashboard/runs");
    graph.current?.fit();
    const t = document.getElementById("term-out");
    if (t) t.scrollTop = t.scrollHeight;
  };

  // The status line: a running job first, then what this page just did, then how the last job ended.
  // S41.6: about how long the video has left, from recent runs' step times.
  const left = S?.timeLeft ? ` · about ${S.timeLeft.minutes} min left` : "";
  const status = S?.job
    ? { text: `${S.job.cmd} is running (since ${new Date(S.job.started).toLocaleTimeString()})${left}` }
    : note ?? (S?.last ? { text: `last: ${S.last.cmd} ${S.last.code === 0 ? "finished" : `stopped (exit ${S.last.code})`} at ${new Date(S.last.ended).toLocaleTimeString()}` } : null);
  const log = S?.run?.log ?? [];
  const rewriting = !!S?.run?.factcheck?.rewrites?.length;
  // The run log shows its newest line.
  useEffect(() => {
    if (logEl.current) logEl.current.scrollTop = logEl.current.scrollHeight;
  }, [log.length]);

  return (
    <section className="page band" data-page="runs">
      <div className="phead">
        <div>
          <h1>Video generation</h1>
          {runId ? (
            <p id="run-of">
              The workflow of <b>{S?.run?.date === runId ? (S.run.topic?.topic ?? S.run.requestedTopic ?? runId) : "…"}</b> ({runId}). <a href="/dashboard/drafts?show=making">All your videos</a>
            </p>
          ) : (
            <p>Every step of a run. Click a step to see what it made.</p>
          )}
        </div>
      </div>
      <div className="bar">
        <Button main id="b-plan" disabled={busy} action={() => cmd("plan")}>Plan</Button>
        <Button id="b-run" disabled={busy} onClick={(e) => !confirm("Run the full pipeline? It makes a video and costs a few dollars of Claude usage.") && e.preventDefault()} action={() => cmd("run")}>Run</Button>
        <Button
          id="b-restart"
          disabled={busy || !!S?.autorun}
          title="Start a new run from the first step, on the same topic"
          onClick={(e) => !confirm(restartQuestion(again)) && e.preventDefault()}
          action={restart}
        >
          Restart
        </Button>
        <Button id="b-tick" disabled={busy} action={() => cmd("tick")}>Tick</Button>
        <button id="reset" type="button" title="Fit the graph, clear the selected step, show the latest run" onClick={reset}>Reset view</button>
        <span className="job" id="job" role="status" aria-live="polite">
          {status && (status.bad ? <span className="err">{status.text}</span> : status.text)}
        </span>
      </div>
      <div className="wrap">
        <Graph ref={graph} st={st} sub={sub} selected={sel} rewriting={rewriting} onSelect={setSel} />
        <StepList
          st={st}
          sub={sub}
          selected={sel}
          onSelect={(id) => {
            setSel(id);
            // #17: on a phone the step's details are below the list: bring them into view.
            requestAnimationFrame(() => document.getElementById("info")?.scrollIntoView({ block: "start", behavior: "smooth" }));
          }}
        />
        <div className="side">
          <div className="panel" id="info">
            {sel && S ? (
              <StepPanel id={sel} S={S} st={st} sub={sub} onApprove={approve} />
            ) : (
              <><h3>Click any node</h3><p className="small">See what the step did in this run.</p></>
            )}
          </div>
          <div className="panel">
            <h3>Run log</h3>
            <ol id="log" ref={logEl}>
              {log.length ? (
                log.slice(-60).map((l, i) => {
                  const m = /^(\d\d:\d\d(?::\d\d)?) (.*)$/.exec(l);
                  return <li key={i}>{m ? (<><span>{m[1]}</span>{m[2]}</>) : l}</li>;
                })
              ) : (
                <li><span>—</span>No run yet. Press Plan or Run.</li>
              )}
            </ol>
          </div>
        </div>
      </div>
      <Terminal jobKey={JSON.stringify([S?.job?.started ?? null, S?.autorun?.pid ?? null])} />
    </section>
  );
}
