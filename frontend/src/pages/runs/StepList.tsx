// #17: on phones the pipeline graph becomes a vertical list of the steps in their order, each with its state and
// what it made; tapping one shows it, like a node in the graph. The stores (hook bank, …) stay in the graph only.
import type { NodeState } from "../../lib/graph.ts";
import { NODES } from "../../lib/graph.ts";

const STATE: Record<NodeState, string> = { done: "Done", running: "Running", you: "Waiting for you", failed: "Failed" };
const STEPS = NODES.filter((n) => !n.kind);
/** E38: steps only a 3D Gadget Showcase has: listed once that run reaches them. */
const GADGET_ONLY = ["specs", "specreview"];

export function StepList({ st, sub, selected, onSelect }: { st: Partial<Record<string, NodeState>>; sub: Partial<Record<string, string>>; selected: string | null; onSelect(id: string): void }) {
  return (
    <ol className="msteps" id="msteps" aria-label="Steps of this run">
      {STEPS.filter((n) => !GADGET_ONLY.includes(n.id) || st[n.id]).map((n) => {
        const s = st[n.id];
        return (
          <li key={n.id} data-s={s}>
            <button type="button" id={`m-${n.id}`} aria-pressed={selected === n.id} onClick={() => onSelect(n.id)}>
              <i className="mdot" aria-hidden="true" />
              <span className="mname">{n.t}</span>
              <span className="mstate">{s ? STATE[s] : "Not yet"}</span>
              {sub[n.id] && <span className="msub">{sub[n.id]}</span>}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
