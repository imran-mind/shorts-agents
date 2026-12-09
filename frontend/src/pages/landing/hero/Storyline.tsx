// E20 · the hero's storyline, drawn in SVG and looped with Framer Motion, in four acts:
//   0 the grind: a stressed creator juggles five social apps; notifications pile up, the clock spins
//   1 agents take over: glowing agent orbs fly in and take each app; the creator relaxes
//   2 created & scheduled: content cards generate and drop onto a calendar, then go live
//   3 growing: a chart rises while the hours, energy and money saved count up
// Platform glyphs are generic shapes (no brand logos). Reduced motion: a still of act 3. Off screen: paused.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { animate, m, useInView, useReducedMotion, type Transition } from "motion/react";
import { ACTS, SAVINGS } from "../content.ts";

const ACT_MS = 4200;
const C = { x: 1180, y: 450 }; // the scene's center in the wide viewBox
const EASE = [0.2, 0.8, 0.2, 1] as const;
const R = 270;
const TILES = [-90, -18, 54, 126, 198].map((deg, i) => {
  const a = (deg * Math.PI) / 180;
  return { i, x: Math.round(Math.cos(a) * R), y: Math.round(Math.sin(a) * R), glyph: (["video", "camera", "note", "bubble", "case"] as const)[i]!, badge: [12, 7, 23, 4, 9][i]! };
});
const FROM = [
  { x: 520, y: -380 },
  { x: 620, y: -40 },
  { x: 560, y: 360 },
  { x: -620, y: 380 },
  { x: -640, y: -260 },
];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const CARD_FILLS = ["url(#sl-c1)", "url(#sl-c2)", "url(#sl-c3)", "url(#sl-c1)", "url(#sl-c2)", "url(#sl-c3)", "url(#sl-c1)"];

function useWide(): boolean {
  const q = "(min-width: 1100px)";
  const [wide, setWide] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const mq = matchMedia(q);
    const on = () => setWide(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return wide;
}

function Glyph({ kind }: { kind: (typeof TILES)[number]["glyph"] }): ReactNode {
  const s = { fill: "none", stroke: "currentColor", strokeWidth: 4, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  switch (kind) {
    case "video":
      return (
        <>
          <rect x="-24" y="-18" width="48" height="36" rx="10" {...s} />
          <path d="M-6 -8 L9 0 L-6 8 Z" fill="currentColor" />
        </>
      );
    case "camera":
      return (
        <>
          <rect x="-22" y="-22" width="44" height="44" rx="13" {...s} />
          <circle r="10" {...s} />
          <circle cx="13" cy="-13" r="2.6" fill="currentColor" />
        </>
      );
    case "note":
      return <path d="M-4 -22 v30 a9 9 0 1 1 -6 -8.5 M-4 -22 q8 10 20 10" {...s} />;
    case "bubble":
      return <path d="M-22 -16 h44 v26 h-24 l-12 10 v-10 h-8 z M-12 -4 h24" {...s} />;
    case "case":
      return (
        <>
          <rect x="-22" y="-12" width="44" height="32" rx="7" {...s} />
          <path d="M-8 -12 v-6 h16 v6 M-22 2 h44" {...s} />
        </>
      );
  }
}

/** A counter that counts up from 0 whenever `run` turns true (or shows the end value when still). */
function Count({ to, run, still, prefix, suffix }: { to: number; run: boolean; still: boolean; prefix: string; suffix: string }): ReactNode {
  const ref = useRef<SVGTSpanElement>(null);
  const fmt = (n: number) => `${prefix}${Math.round(n).toLocaleString("en-US")}${suffix}`;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (still) {
      el.textContent = fmt(to);
      return;
    }
    if (!run) {
      el.textContent = fmt(0);
      return;
    }
    const c = animate(0, to, { duration: 1.8, delay: 0.5, ease: "easeOut", onUpdate: (v) => (el.textContent = fmt(v)) });
    return () => c.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, still, to]);
  return <tspan ref={ref}>{fmt(still ? to : 0)}</tspan>;
}

export function Storyline(): ReactNode {
  const reduce = !!useReducedMotion();
  const wide = useWide();
  const box = useRef<HTMLDivElement>(null);
  const inView = useInView(box, { amount: 0.15 });
  const [act, setAct] = useState(reduce ? 3 : 0);

  useEffect(() => {
    if (reduce) return setAct(3);
    if (!inView) return;
    const t = setInterval(() => !document.hidden && setAct((a) => (a + 1) % ACTS.length), ACT_MS);
    return () => clearInterval(t);
  }, [reduce, inView]);

  const snap: Transition = { duration: 0 };
  const tr = (t: Transition): Transition => (act === 0 || reduce ? snap : t);
  const chaos = act === 0;
  const agents = act >= 1;

  return (
    <div className="storyline" ref={box} data-act={act}>
      <svg
        viewBox={wide ? "0 0 1600 900" : "830 60 720 720"}
        preserveAspectRatio={wide ? "xMaxYMid slice" : "xMidYMid meet"}
        role="img"
        aria-label="A stressed creator juggles many social apps; AI agents arrive and take each one over; posts are created and scheduled on a calendar and go live; growth rises while hours, energy and money are saved."
      >
        <defs>
          <linearGradient id="sl-brand" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#a78bfa" />
            <stop offset=".55" stopColor="#f472b6" />
            <stop offset="1" stopColor="#fb923c" />
          </linearGradient>
          <radialGradient id="sl-orb">
            <stop offset="0" stopColor="#fff" />
            <stop offset=".35" stopColor="#f9a8d4" />
            <stop offset=".75" stopColor="#8b5cf6" stopOpacity=".9" />
            <stop offset="1" stopColor="#8b5cf6" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="sl-halo">
            <stop offset="0" stopColor="#8b5cf6" stopOpacity=".35" />
            <stop offset=".6" stopColor="#ec4899" stopOpacity=".08" />
            <stop offset="1" stopColor="#07060d" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="sl-c1" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#8b5cf6" />
            <stop offset="1" stopColor="#ec4899" />
          </linearGradient>
          <linearGradient id="sl-c2" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ec4899" />
            <stop offset="1" stopColor="#fb923c" />
          </linearGradient>
          <linearGradient id="sl-c3" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#6366f1" />
            <stop offset="1" stopColor="#8b5cf6" />
          </linearGradient>
          <linearGradient id="sl-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#f472b6" stopOpacity=".45" />
            <stop offset="1" stopColor="#8b5cf6" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* The glow behind the scene and two slow orbit rings. */}
        <circle cx={C.x} cy={C.y} r="460" fill="url(#sl-halo)" />
        <g className="sl-rings">
          <circle cx={C.x} cy={C.y} r={R} fill="none" stroke="rgb(255 255 255 / .08)" strokeDasharray="4 10" />
          <circle cx={C.x} cy={C.y} r={R + 110} fill="none" stroke="rgb(255 255 255 / .05)" strokeDasharray="2 14" />
        </g>

        {/* Acts 0–2: the creator and their apps (shrinks to the top in act 2, gone in act 3). */}
        <g transform={`translate(${C.x} ${C.y})`}>
          <m.g
            initial={false}
            animate={act === 2 ? { scale: 0.44, y: -240, opacity: 0.95 } : act === 3 ? { scale: 0.4, y: -260, opacity: 0 } : { scale: 1, y: 0, opacity: 1 }}
            transition={tr({ duration: 0.9, ease: EASE })}
          >
            {/* Agent links from the creator to each app. */}
            {TILES.map((t) => (
              <m.path
                key={`l${t.i}`}
                d={`M0 0 L${t.x} ${t.y}`}
                stroke="url(#sl-brand)"
                strokeWidth="2.5"
                strokeDasharray="1 0"
                fill="none"
                initial={false}
                animate={{ pathLength: agents ? 1 : 0, opacity: agents ? 0.55 : 0 }}
                transition={tr({ duration: 0.8, delay: 0.6 + t.i * 0.12, ease: EASE })}
              />
            ))}

            {/* The creator. */}
            <g>
              <path d="M-82 150 C-82 70 -42 46 0 46 C42 46 82 70 82 150 Z" fill="#1c1830" stroke="rgb(255 255 255 / .14)" strokeWidth="2" />
              <circle cy="-14" r="46" fill="#2a2440" stroke="rgb(255 255 255 / .16)" strokeWidth="2" />
              <circle cx="-15" cy="-20" r="4.5" fill="#f6f4ff" />
              <circle cx="15" cy="-20" r="4.5" fill="#f6f4ff" />
              <m.path
                fill="none"
                stroke="#f6f4ff"
                strokeWidth="4"
                strokeLinecap="round"
                initial={false}
                animate={{ d: chaos ? "M-14 6 Q0 -6 14 6" : "M-15 0 Q0 14 15 0" }}
                transition={tr({ duration: 0.5, delay: 0.9 })}
              />
              {/* Sweat and stress marks while it's all on them. */}
              <m.g initial={false} animate={{ opacity: chaos ? 1 : 0 }} transition={{ duration: 0.4 }}>
                <m.path
                  d="M52 -44 q7 12 0 18 q-7 -6 0 -18 Z"
                  fill="#7dd3fc"
                  animate={chaos && !reduce ? { y: [0, 14, 0], opacity: [1, 0.3, 1] } : { y: 0 }}
                  transition={{ duration: 1.1, repeat: Infinity }}
                />
                <m.path
                  d="M-58 -36 q6 10 0 15 q-6 -5 0 -15 Z"
                  fill="#7dd3fc"
                  animate={chaos && !reduce ? { y: [0, 12, 0] } : { y: 0 }}
                  transition={{ duration: 1.4, repeat: Infinity, delay: 0.4 }}
                />
                <m.g animate={chaos && !reduce ? { rotate: [-4, 4, -4] } : { rotate: 0 }} transition={{ duration: 0.25, repeat: Infinity }}>
                  <path d="M-30 -78 l-8 -16 M0 -84 v-18 M30 -78 l8 -16" stroke="#fb7185" strokeWidth="4" strokeLinecap="round" />
                </m.g>
              </m.g>
              {/* The clock: spinning in the grind, gone once the agents work. */}
              <g transform="translate(96 -96)">
              <m.g initial={false} animate={{ opacity: chaos ? 1 : 0, scale: chaos ? 1 : 0.6 }} transition={{ duration: 0.4 }}>
                <circle r="30" fill="#140f24" stroke="#fb923c" strokeWidth="3" />
                <m.line x1="0" y1="0" x2="0" y2="-20" stroke="#f6f4ff" strokeWidth="3.5" strokeLinecap="round" style={{ originX: 0.5, originY: 1 }} animate={chaos && !reduce ? { rotate: 360 } : { rotate: 0 }} transition={chaos && !reduce ? { duration: 0.8, repeat: Infinity, ease: "linear" } : snap} />
                <m.line x1="0" y1="0" x2="13" y2="0" stroke="#fb923c" strokeWidth="3.5" strokeLinecap="round" style={{ originX: 0, originY: 0.5 }} animate={chaos && !reduce ? { rotate: 360 } : { rotate: 0 }} transition={chaos && !reduce ? { duration: 6, repeat: Infinity, ease: "linear" } : snap} />
              </m.g>
              </g>
            </g>

            {/* The apps: wobbling with unread badges, then taken by an agent. */}
            {TILES.map((t) => (
              <g key={t.i} transform={`translate(${t.x} ${t.y})`}>
                <m.g
                  animate={chaos && !reduce ? { rotate: [-5, 5, -5], y: [0, -6, 0] } : { rotate: 0, y: 0 }}
                  transition={chaos && !reduce ? { duration: 1.6 + t.i * 0.2, repeat: Infinity, ease: "easeInOut" } : { duration: 0.5 }}
                >
                  <rect x="-52" y="-52" width="104" height="104" rx="28" fill="#141026" stroke={agents ? "url(#sl-brand)" : "rgb(255 255 255 / .18)"} strokeWidth={agents ? 3 : 2} />
                  <g style={{ color: agents ? "#f6f4ff" : "#b4aecb" }}>
                    <Glyph kind={t.glyph} />
                  </g>
                  {/* Unread badge */}
                  <g transform="translate(46 -46)">
                    <m.g initial={false} animate={{ scale: chaos ? 1 : 0, opacity: chaos ? 1 : 0 }} transition={chaos ? { delay: 0.3 + t.i * 0.25, type: "spring", stiffness: 400, damping: 14 } : { duration: 0.25 }}>
                      <circle r="18" fill="#fb7185" />
                      <text className="sl-badge" textAnchor="middle" dy="6">{t.badge}</text>
                    </m.g>
                  </g>
                </m.g>
                {/* The agent orb that takes this app over. */}
                <m.g
                  initial={false}
                  animate={agents ? { x: 46, y: -46, opacity: 1, scale: 1 } : { x: FROM[t.i]!.x - t.x, y: FROM[t.i]!.y - t.y, opacity: 0, scale: 0.4 }}
                  transition={tr({ duration: 1.0, delay: 0.1 + t.i * 0.14, ease: EASE })}
                >
                  <circle r="34" fill="url(#sl-orb)" />
                  <circle r="15" fill="#fff" opacity=".9" />
                  <path d="M-6 0 l4 4 l8 -8" stroke="#7c3aed" strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                </m.g>
              </g>
            ))}
          </m.g>
        </g>

        <g transform="translate(40 0)">
        {/* Act 2: the calendar, filled by generated posts that go live. */}
        <m.g initial={false} animate={{ opacity: act === 2 ? 1 : 0, y: act === 2 ? 0 : 30 }} transition={act === 2 ? { duration: 0.6, delay: 0.2 } : { duration: 0.4 }} style={{ pointerEvents: "none" }}>
          <rect x="880" y="410" width="600" height="350" rx="26" fill="rgb(20 16 38 / .92)" stroke="rgb(255 255 255 / .14)" strokeWidth="2" />
          <text className="sl-h" x="912" y="458">This week</text>
          <rect x="1290" y="432" width="160" height="34" rx="17" fill="rgb(139 92 246 / .22)" stroke="rgb(167 139 250 / .6)" />
          <text className="sl-pill" x="1370" y="455" textAnchor="middle">Auto-scheduled</text>
          {DAYS.map((d, i) => {
            const x = 900 + i * 82;
            return (
              <g key={d}>
                <text className="sl-day" x={x + 37} y="500" textAnchor="middle">{d}</text>
                <rect x={x} y="514" width="74" height="196" rx="14" fill="rgb(255 255 255 / .04)" stroke="rgb(255 255 255 / .08)" />
                <m.g
                  initial={false}
                  animate={act === 2 ? { x: 0, y: 0, opacity: 1, scale: 1 } : { x: C.x - 40 - (x + 37), y: 240 - 612, opacity: 0, scale: 0.3 }}
                  transition={act === 2 ? { duration: 0.7, delay: 0.5 + i * 0.22, ease: EASE } : { duration: 0 }}
                  style={{ transformOrigin: `${x + 37}px 612px`, transformBox: "view-box" }}
                >
                  <rect x={x + 7} y="532" width="60" height="104" rx="11" fill={CARD_FILLS[i]} />
                  <path d={`M${x + 31} 572 l12 8 l-12 8 Z`} fill="#fff" opacity=".9" />
                  <rect x={x + 15} y="612" width="44" height="5" rx="2.5" fill="#fff" opacity=".7" />
                  <rect x={x + 15} y="622" width="30" height="5" rx="2.5" fill="#fff" opacity=".45" />
                </m.g>
                <m.g initial={false} animate={{ opacity: act === 2 ? 1 : 0, scale: act === 2 ? 1 : 0.5 }} transition={act === 2 ? { delay: 1.6 + i * 0.22, type: "spring", stiffness: 380, damping: 16 } : { duration: 0 }} style={{ transformOrigin: `${x + 37}px 672px`, transformBox: "view-box" }}>
                  <rect x={x + 9} y="658" width="56" height="28" rx="14" fill="rgb(52 211 153 / .16)" stroke="#34d399" />
                  <circle cx={x + 22} cy="672" r="4.5" fill="#34d399" />
                  <text className="sl-live" x={x + 44} y="677" textAnchor="middle">LIVE</text>
                </m.g>
              </g>
            );
          })}
          <text className="sl-sub" x="912" y="740">Posting every day at your audience's best time</text>
        </m.g>

        {/* Act 3: growth and the counters. */}
        <m.g initial={false} animate={{ opacity: act === 3 ? 1 : 0, y: act === 3 ? 0 : 30 }} transition={act === 3 ? { duration: 0.6, delay: reduce ? 0 : 0.3 } : { duration: 0.4 }}>
          <rect x="880" y="170" width="600" height="400" rx="26" fill="rgb(20 16 38 / .92)" stroke="rgb(255 255 255 / .14)" strokeWidth="2" />
          <text className="sl-h" x="912" y="218">Your growth</text>
          <g transform="translate(1418 204)">
            <circle r="18" fill="rgb(52 211 153 / .16)" />
            <path d="M-7 5 L0 -6 L7 5" stroke="#34d399" strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </g>
          {[300, 370, 440, 510].map((y) => (
            <line key={y} x1="912" x2="1448" y1={y} y2={y} stroke="rgb(255 255 255 / .07)" />
          ))}
          <m.path
            d="M912 530 C980 522 1030 510 1080 488 C1150 458 1180 470 1240 420 C1300 370 1340 360 1390 300 C1410 276 1430 262 1448 250 L1448 540 L912 540 Z"
            fill="url(#sl-area)"
            initial={false}
            animate={{ opacity: act === 3 ? 1 : 0 }}
            transition={act === 3 ? { duration: 0.8, delay: reduce ? 0 : 1.4 } : { duration: 0 }}
          />
          <m.path
            d="M912 530 C980 522 1030 510 1080 488 C1150 458 1180 470 1240 420 C1300 370 1340 360 1390 300 C1410 276 1430 262 1448 250"
            fill="none"
            stroke="url(#sl-brand)"
            strokeWidth="5"
            strokeLinecap="round"
            initial={false}
            animate={{ pathLength: act === 3 ? 1 : 0 }}
            transition={act === 3 && !reduce ? { duration: 1.8, delay: 0.5, ease: "easeInOut" } : { duration: 0 }}
          />
          <m.circle cx="1448" cy="250" r="9" fill="#fff" stroke="#f472b6" strokeWidth="4" initial={false} animate={{ opacity: act === 3 ? 1 : 0, scale: act === 3 ? 1 : 0 }} transition={act === 3 ? { delay: reduce ? 0 : 2.2, type: "spring" } : { duration: 0 }} />
          {SAVINGS.map((s, i) => {
            const x = 880 + i * 205;
            return (
              <m.g key={s.key} initial={false} animate={{ opacity: act === 3 ? 1 : 0, y: act === 3 ? 0 : 16 }} transition={act === 3 ? { delay: reduce ? 0 : 0.4 + i * 0.15, duration: 0.5 } : { duration: 0 }}>
                <rect x={x} y="600" width="190" height="96" rx="20" fill="rgb(20 16 38 / .92)" stroke="url(#sl-brand)" strokeWidth="1.6" />
                <text className="sl-icon" x={x + 20} y="644">{s.icon}</text>
                <text className="sl-count" x={x + 60} y="645">
                  <Count to={s.value} run={act === 3} still={reduce} prefix={s.prefix} suffix={s.suffix} />
                </text>
                <text className="sl-label" x={x + 20} y="676">{s.label.toLowerCase()} saved</text>
              </m.g>
            );
          })}
        </m.g>
        </g>
      </svg>

      {/* What each act means, with its progress. */}
      <ol className="acts" aria-hidden="true">
        {ACTS.map((a, i) => (
          <li key={a} className={i === act ? "on" : i < act ? "past" : ""}>
            <span className="bar"><i key={`${act}-${i}`} style={{ animationDuration: `${ACT_MS}ms` }} /></span>
            <span className="name"><b>{i + 1}</b> {a}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
