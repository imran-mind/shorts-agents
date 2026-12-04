// The live terminal: streams the running job's output (or the last one) from /api/log, green on black.
import { useEffect, useRef, useState } from "react";
import type { LogChunk } from "@contract";
import { get, q } from "../../api/client.ts";
import { append, classify, type Line } from "../../lib/terminal.ts";

/** `jobKey` changes when a job starts or ends, so the terminal checks at once instead of at its next idle poll. */
export function Terminal({ jobKey }: { jobKey: string }) {
  const [text, setText] = useState<{ lines: Line[]; open: string }>({ lines: [], open: "" });
  const [head, setHead] = useState<Pick<LogChunk, "live" | "title" | "started" | "source"> | null>(null);
  const [stuck, setStuck] = useState(true);
  const [copied, setCopied] = useState("Copy");
  const out = useRef<HTMLPreElement>(null);
  const cursor = useRef({ source: "", next: 0 });
  const kick = useRef<() => void>(() => {});

  useEffect(() => {
    let timer = 0;
    let stop = false;
    let busy = false;
    const tick = async () => {
      if (busy || stop) return;
      busy = true;
      let live = false;
      try {
        const b = await get<LogChunk>(`/api/log${q({ since: cursor.current.next, source: cursor.current.source })}`);
        const reset = b.reset || b.source !== cursor.current.source;
        setText((t) => append(reset ? { lines: [], open: "" } : t, b.text));
        cursor.current = { source: b.source, next: b.next };
        live = b.live;
        setHead({ live: b.live, title: b.title, started: b.started, source: b.source });
      } catch {
        /* the state poll already says when the server is gone */
      } finally {
        busy = false;
        if (!stop) timer = window.setTimeout(tick, live ? 1000 : 4000);
      }
    };
    kick.current = () => (clearTimeout(timer), void tick());
    void tick();
    return () => ((stop = true), clearTimeout(timer));
  }, []);
  useEffect(() => kick.current(), [jobKey]);
  useEffect(() => {
    if (stuck && out.current) out.current.scrollTop = out.current.scrollHeight;
  }, [text, stuck]);

  const lines = text.open ? [...text.lines, classify(text.open)] : text.lines;
  const t = head?.started ? new Date(head.started) : null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(out.current?.innerText ?? "");
      setCopied("Copied");
    } catch {
      setCopied("Copy failed");
    }
    setTimeout(() => setCopied("Copy"), 1500);
  };
  return (
    <section className={`term${head?.live ? " live" : ""}`} id="term" aria-labelledby="term-h">
      <header>
        <i className="led" aria-hidden="true" />
        <b id="term-h"><span id="term-state">{head?.live ? "LIVE" : "idle"}</span></b>
        <span id="term-title">{head?.title ?? ""}</span>
        <span id="term-meta">{t ? `${head?.live ? "since " : "at "}${t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : ""}</span>
        <span className="tbtns">
          <button type="button" id="term-jump" hidden={stuck} onClick={() => setStuck(true)}>Jump to latest ↓</button>
          <button type="button" id="term-copy" onClick={() => void copy()}>{copied}</button>
        </span>
      </header>
      <pre
        id="term-out" tabIndex={0} aria-label="Live output of the agent" ref={out}
        onScroll={(e) => {
          const o = e.currentTarget;
          setStuck(o.scrollTop + o.clientHeight >= o.scrollHeight - 24);
        }}
      >
        {lines.length ? (
          lines.map((l, i) => <span key={i} className={`ln${l.cls ? ` ${l.cls}` : ""}`}>{l.text || " "}</span>)
        ) : head ? (
          <span className="ln dim ph">{head.source ? "No output yet." : "Nothing has run yet. Press Run, or Generate on Create videos."}</span>
        ) : null}
      </pre>
    </section>
  );
}
