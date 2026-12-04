// The pipeline graph: draggable nodes, SVG wires that light up as the run moves, pan / zoom / fit.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { EDGES, GROUPS, NODES, WORLD, wire, wireClass, type Dim, type NodeState, type Pos } from "../../lib/graph.ts";

export interface GraphHandle {
  fit(): void;
}
interface Props {
  st: Record<string, NodeState>;
  sub: Record<string, string>;
  selected: string | null;
  rewriting: boolean;
  onSelect(id: string): void;
}
const MARK: Record<NodeState, string> = { done: "✓", running: "running", you: "waiting", failed: "failed" };

export const Graph = forwardRef<GraphHandle, Props>(function Graph({ st, sub, selected, rewriting, onSelect }, ref) {
  const stage = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const els = useRef<Record<string, HTMLButtonElement | null>>({});
  const view = useRef({ x: 0, y: 0, s: 1 });
  const [pos, setPos] = useState<Record<string, Pos>>(() => Object.fromEntries(NODES.map((n) => [n.id, { x: n.x, y: n.y }])));
  const [dims, setDims] = useState<Record<string, Dim>>({});

  const apply = () => {
    const v = view.current;
    if (world.current) world.current.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.s})`;
  };
  const fit = useCallback(() => {
    const r = stage.current?.getBoundingClientRect();
    if (!r || !r.width) return;
    const s = Math.min(r.width / 1580, r.height / 800, 1.1);
    view.current = { s, x: (r.width - 1540 * s) / 2, y: Math.max(10, (r.height - 790 * s) / 2 + 20 * s) };
    apply();
  }, []);
  useImperativeHandle(ref, () => ({ fit }), [fit]);
  const zoomAt = (k: number, mx: number, my: number) => {
    const v = view.current;
    const s = Math.min(2.5, Math.max(0.25, v.s * k));
    k = s / v.s;
    view.current = { s, x: mx - (mx - v.x) * k, y: my - (my - v.y) * k };
    apply();
  };
  const zoomCentre = (k: number) => {
    const r = stage.current!.getBoundingClientRect();
    zoomAt(k, r.width / 2, r.height / 2);
  };

  // Fit on open and whenever the stage changes size; wheel zoom needs a non-passive listener.
  useEffect(() => {
    const el = stage.current!;
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => (ro.disconnect(), el.removeEventListener("wheel", wheel));
  }, [fit]);

  // Wires need each node's real size (text decides it).
  useLayoutEffect(() => {
    const next: Record<string, Dim> = {};
    let changed = false;
    for (const n of NODES) {
      const e = els.current[n.id];
      const d: Dim = e ? [e.offsetWidth, e.offsetHeight] : [180, 56];
      next[n.id] = d;
      if (dims[n.id]?.[0] !== d[0] || dims[n.id]?.[1] !== d[1]) changed = true;
    }
    if (changed) setDims(next);
  });

  // Pan the stage by dragging the background.
  const pan = useRef<[number, number] | null>(null);
  const stageHandlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if ((e.target as Element).closest(".node,.zoom")) return;
      pan.current = [e.clientX - view.current.x, e.clientY - view.current.y];
      stage.current!.classList.add("drag");
      stage.current!.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!pan.current) return;
      view.current = { ...view.current, x: e.clientX - pan.current[0], y: e.clientY - pan.current[1] };
      apply();
    },
    onPointerUp: () => {
      pan.current = null;
      stage.current!.classList.remove("drag");
    },
  };

  // Drag a node to move it; a click without movement selects it.
  const drag = useRef<{ id: string; sx: number; sy: number; x: number; y: number; moved: boolean } | null>(null);
  const nodeHandlers = (id: string) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      drag.current = { id, sx: e.clientX, sy: e.clientY, x: pos[id]!.x, y: pos[id]!.y, moved: false };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d || d.id !== id) return;
      const dx = (e.clientX - d.sx) / view.current.s, dy = (e.clientY - d.sy) / view.current.s;
      if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
      if (d.moved) setPos((p) => ({ ...p, [id]: { x: Math.round(d.x + dx), y: Math.round(d.y + dy) } }));
    },
    onPointerUp: () => {
      if (drag.current?.id === id && !drag.current.moved) onSelect(id);
      drag.current = null;
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") (e.preventDefault(), onSelect(id));
    },
  });

  return (
    <div className="fig" id="stage" aria-label="Pipeline graph" ref={stage} {...stageHandlers}>
      <div id="world" ref={world}>
        <svg id="wires" aria-hidden="true" width={WORLD.w} height={WORLD.h}>
          <defs>
            <marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0L10 5L0 10z" fill="currentColor" />
            </marker>
          </defs>
          {EDGES.map((e, i) => {
            const { d, lx, ly } = wire(pos[e.a]!, dims[e.a] ?? [180, 56], pos[e.b]!, dims[e.b] ?? [180, 56], e.arc);
            const { cls, live } = wireClass(st[e.a], st[e.b], e, rewriting);
            return (
              <g key={i}>
                <path className={`glow${live ? " on" : ""}`} d={d} />
                <path className={cls} d={d} style={{ color: "var(--ink)" }} markerEnd="url(#ah)" />
                {e.label && <text className="lbl" x={lx} y={ly} textAnchor="middle">{e.label}</text>}
              </g>
            );
          })}
        </svg>
        {GROUPS.map(([t, x, y, w, h]) => (
          <div key={t} className="group" style={{ left: x, top: y, width: w, height: h }}><span>{t}</span></div>
        ))}
        {NODES.map((n) => {
          const s = st[n.id];
          return (
            <button
              key={n.id} type="button" id={`n-${n.id}`} ref={(el) => void (els.current[n.id] = el)}
              className={["node", n.ai ? "ai" : "", n.kind ?? "", selected === n.id ? "sel" : ""].filter(Boolean).join(" ")}
              style={{ left: pos[n.id]!.x, top: pos[n.id]!.y }} data-s={s} title={sub[n.id] ?? ""}
              {...nodeHandlers(n.id)}
            >
              <b>{n.t}<i>{s ? MARK[s] : ""}</i></b>
              <small>{sub[n.id] ?? (n.kind ? "JSON file" : "")}</small>
            </button>
          );
        })}
      </div>
      <div className="zoom">
        <button type="button" id="zin" aria-label="Zoom in" onClick={() => zoomCentre(1.15)}>+</button>
        <button type="button" id="zout" aria-label="Zoom out" onClick={() => zoomCentre(1 / 1.15)}>−</button>
      </div>
    </div>
  );
});
