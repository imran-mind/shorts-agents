// Analytics: KPIs, views per Short against your normal, what's working, every Short, and what needs you.
// Read from saved snapshots; this page (and the API) never calls YouTube.
import { useEffect, useRef, useState } from "react";
import type { AppState, ChannelHealth, Kpis, ShortRow } from "@contract";
import { useAppState, usePolled } from "../../api/AppState.tsx";
import { chartLayout } from "../../lib/chart.ts";
import { fmt, safeUrl } from "../../lib/format.ts";
import type { PageProps } from "../index.ts";

const RES: Record<ShortRow["result"], string> = {
  hit: "Hit → remake", flop: "Flop → lesson", normal: "Normal", unknown: "No history yet", pending: "Waiting for day 3",
  scheduled: "Scheduled", pack: "Upload pack", before: "Before Shorts Agent",
};
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function AnalyticsPage(_: PageProps) {
  const { state: S } = useAppState();
  const n = S?.channel.normal;
  return (
    <section className="page band" data-page="analytics" id="channel">
      <div className="phead">
        <div>
          <h1>Analytics</h1>
          <p id="ch-lede">
            {!S ? "" : n ? `Views per Short against your normal of ${fmt(n)} (dashed line) and the 3× hit line.${S.channel.measured ? ` Channel stats measured ${S.channel.measured}.` : ""}` : "No views measured yet."}
          </p>
        </div>
      </div>
      {S && (
        <>
          <KpiRow K={S.kpis} />
          <ChannelHealthPanel />
          <div className="chgrid">
            <div className="panel">
              <h3>Views per Short</h3>
              <Bars rows={S.channel.rows} normal={S.channel.normal ?? 0} />
              <div className="legend">
                <span><i className="sw hit" />Hit</span><span><i className="sw norm" />Normal</span><span><i className="sw flop" />Flop</span>
                <span><i className="sw pend" />Day 3 not reached</span><span><i className="sw before" />Before Shorts Agent</span>
              </div>
            </div>
            <div className="panel">
              <h3>What's working</h3>
              <p className="small">Average × your normal at day 3. The count is shown because one video proves little.</p>
              <Working S={S} />
            </div>
          </div>
          <div className="panel" style={{ marginTop: 16 }}>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
              <h3>Every Short</h3>
              <span className="small">Views are the latest saved snapshot; × is taken at day 3</span>
            </div>
            <div className="scroll">
              <table className="vt">
                <thead><tr><th>Video</th><th>Posted</th><th>Hook</th><th>Style</th><th className="num">Views</th><th className="num">× normal</th><th>Result</th></tr></thead>
                <tbody id="rows"><Rows rows={S.channel.rows} /></tbody>
              </table>
            </div>
          </div>
          <div className="panel" style={{ marginTop: 16 }}>
            <h3>Needs you</h3>
            <ul className="needs" id="needs">
              {S.needs.length ? (
                S.needs.map((t, i) => {
                  const m = /^(e\d+) v\d+ is waiting/.exec(t);
                  return <li key={i}>{t}{m && <> · <a href={`/dashboard/drafts?ep=${m[1]}`}>Review in Video drafts</a></>}</li>;
                })
              ) : (
                <li>Nothing: all caught up.</li>
              )}
            </ul>
          </div>
          <p className="small" style={{ marginTop: 10 }}>Read from saved snapshots in data/ (the tick job saves them); this page never calls YouTube.</p>
        </>
      )}
    </section>
  );
}

function KpiRow({ K }: { K: Kpis }) {
  const c = K.checked;
  return (
    <div className="kpis" id="kpis">
      <div className="kpi lead"><span>Your normal</span><b>{K.normal.views == null ? "—" : `${fmt(K.normal.views)} views`}</b><small>{K.normal.views == null ? "no history yet" : `median: ${K.normal.basis}`}</small></div>
      <div className="kpi"><span>Subscribers, last 28 days</span><b>{K.subscribers28 == null ? "—" : `${K.subscribers28 >= 0 ? "+" : ""}${fmt(K.subscribers28)}`}</b><small>{K.subscribers28 == null ? "needs the YouTube login and a snapshot" : "gained on videos posted in the last 28 days"}</small></div>
      <div className="kpi"><span>{c.n ? `Last ${c.n} checked at day 3` : "Checked at day 3"}</span><b>{c.n ? `${plural(c.hits, "hit")} · ${plural(c.flops, "flop")}` : "none yet"}</b><small>{c.n ? `${c.normal} normal` : "results come 3 days after posting"}</small></div>
      <div className="kpi"><span>Next upload</span><b>{K.next?.label ?? "—"}</b><small>{K.next?.note ?? "nothing waiting"}</small></div>
    </div>
  );
}

/** The chart sizes itself to its box. */
function Bars({ rows, normal }: { rows: ShortRow[]; normal: number }) {
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState<[number, number]>([0, 0]);
  useEffect(() => {
    const el = svg.current!;
    const ro = new ResizeObserver(() => setSize([el.clientWidth, el.clientHeight]));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [W, H] = size;
  const c = W && H && rows.length ? chartLayout(rows, normal, W, H) : null;
  return (
    <div className="fig2">
      <svg id="bars" role="img" aria-label="Views per Short compared with your normal" ref={svg}>
        {W > 0 && !rows.length && <text x={W / 2} y={H / 2} textAnchor="middle" className="t-soft" fontSize={14}>No Shorts measured yet: run `seed` or wait for the first snapshot</text>}
        {c && (
          <>
            {c.grid.map((g, i) => (
              <g key={`g${i}`}>
                <line x1={g.x1} x2={g.x2} y1={g.y} y2={g.y} className="g-line" />
                <text x={g.x1 - 6} y={g.y + 4} textAnchor="end" fontSize={11} className="t-soft">{g.label}</text>
              </g>
            ))}
            {c.bars.map((b, i) => (
              <g key={`b${i}`}>
                <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={3} className={b.cls}><title>{b.title}</title></rect>
                {b.mult && <text x={b.x + b.w / 2} y={b.y - 6} textAnchor="middle" fontSize={12} fontWeight={600} className="t-ink">{b.mult}</text>}
              </g>
            ))}
            {c.soon.map((s, i) => <text key={`s${i}`} x={s.x} y={s.y} textAnchor="middle" fontSize={11} className="t-soft">{s.text}</text>)}
            {c.labels.map((l, i) => <text key={`l${i}`} x={l.x} y={l.y} textAnchor="middle" fontSize={11} className="t-soft">{l.text}</text>)}
            {c.normal && (
              <>
                <line x1={c.normal.x1} x2={c.normal.x2} y1={c.normal.y} y2={c.normal.y} className="l-norm" />
                <line x1={c.normal.x1} x2={c.normal.x2} y1={c.normal.hitY} y2={c.normal.hitY} className="l-hit" />
                {!c.narrow && (
                  <>
                    <text x={c.normal.x2 + 6} y={c.normal.y + 4} fontSize={12} className="t-ink">normal</text>
                    <text x={c.normal.x2 + 6} y={c.normal.hitY + 4} fontSize={12} className="t-soft">3× hit</text>
                  </>
                )}
              </>
            )}
          </>
        )}
      </svg>
    </div>
  );
}

function Working({ S }: { S: AppState }) {
  const MAXX = 3.5;
  const rows = (g: { k: string; avg: number; n: number }[]) =>
    g.length ? (
      g.map((r) => (
        <div className="wrow" key={r.k}>
          <span>{r.k}</span>
          <div className="tr">
            <i className={r.avg >= S.rules.hit ? "hi" : undefined} style={{ width: `${Math.min(r.avg / MAXX, 1) * 100}%` }} />
            <span className="one" style={{ left: `${100 / MAXX}%` }} />
          </div>
          <em>{r.avg.toFixed(1)}× · {r.n}</em>
        </div>
      ))
    ) : (
      <p className="small">No day-3 results yet.</p>
    );
  return (
    <div id="work">
      <p className="wh">By hook type</p>
      {rows(S.channel.byHook)}
      <p className="wh">By style</p>
      {rows(S.channel.byStyle)}
      <p className="small" style={{ marginTop: 12 }}>Dashed line = your normal (1×). Last number = how many videos.</p>
    </div>
  );
}

function Rows({ rows }: { rows: ShortRow[] }) {
  if (!rows.length) return <tr><td colSpan={7} className="small">No Shorts yet.</td></tr>;
  const day = (d?: string) => (d ? new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "—");
  return (
    <>
      {rows.slice().reverse().map((v, i) => {
        const cls = v.result === "hit" ? "hit" : v.result === "flop" ? "flop" : v.result === "normal" || v.result === "unknown" ? "" : "pend";
        const url = v.youtubeId ? safeUrl(`https://www.youtube.com/shorts/${encodeURIComponent(v.youtubeId)}`) : null;
        return (
          <tr key={i}>
            <td><b>{url ? <a href={url} target="_blank" rel="noopener noreferrer">{v.title}</a> : v.title}</b><br /><span className="small">{v.episode ?? "earlier Short"}</span></td>
            <td style={{ whiteSpace: "nowrap" }}>{day(v.postAt)}</td>
            <td style={{ whiteSpace: "nowrap" }}>{v.hookType ?? "—"}</td>
            <td style={{ whiteSpace: "nowrap" }}>{v.style ?? "—"}</td>
            <td className="num">{fmt(v.views)}</td>
            <td className="num">{v.multiple == null ? "—" : `${v.multiple.toFixed(1)}×`}</td>
            <td><span className={`res${cls ? ` ${cls}` : ""}`}>{RES[v.result] ?? v.result}</span></td>
          </tr>
        );
      })}
    </>
  );
}

/** E28: the channel as YouTube's reviewers see it: how often, how similar, how much is the creator's own (guidance only). */
function ChannelHealthPanel() {
  const h = usePolled<ChannelHealth>("/api/health", 60_000).data;
  if (!h) return null;
  const tile = (id: string, label: string, value: string, cls = "") => (
    <div className={`kpi ${cls}`} id={id}><span className="small">{label}</span><b>{value}</b></div>
  );
  return (
    <section className="panel" id="health" aria-labelledby="health-h">
      <h3 id="health-h">Channel health (last {h.days} days)</h3>
      {h.videos === 0 ? (
        <p className="small">No videos in the last {h.days} days yet.</p>
      ) : (
        <>
          <div className="health-tiles">
            {tile("h-perday", "Videos a day", String(h.perDay), h.perDay >= 3 ? "warn" : "")}
            {tile("h-sim", "Average similarity", h.avgSimilarity === null ? "—" : `${h.avgSimilarity}/100`, (h.avgSimilarity ?? 0) >= 60 ? "warn" : "")}
            {tile("h-human", "With your own input", `${h.humanInputPct}%`, h.humanInputPct < 50 ? "warn" : "")}
            {tile("h-high", "High risk", `${h.highRiskPct}%`, h.highRiskPct > 0 ? "bad" : "")}
          </div>
          {h.warnings.length > 0 && (
            <ul className="health-warn" id="h-warnings">
              {h.warnings.map((w, i) => <li key={i} className="warn">⚠️ {w}</li>)}
            </ul>
          )}
          {h.topRisks.length > 0 && (
            <>
              <h4>Most common issues</h4>
              <ul id="h-risks">{h.topRisks.map((r) => <li key={r.text}>{r.text} <span className="small">· {r.count}</span></li>)}</ul>
            </>
          )}
        </>
      )}
      <p className="small">Guidance only: YouTube decides monetization. <a href="/dashboard/guide">Monetization guide</a></p>
    </section>
  );
}
