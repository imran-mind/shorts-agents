// S41.3 (E41, issue #94): the pipeline as a graph. Each step is a node that starts once every step it needs is done,
// so steps that don't depend on each other run at the same time (at most MAX_PARALLEL at once). A step's needs are
// the step before it in the pipeline unless NEEDS says otherwise. The pipeline order stays a valid order of the
// graph, so resume and "redo from a step" (E33) keep working on it. No imports: the API and tests read it too.

export interface PipeNode {
  id: string;
  /** The steps that must be done before this one starts. */
  needs: string[];
}

/** At most this many steps run at once (the render is one step, so it never runs twice). */
export const MAX_PARALLEL = 2;

/**
 * Steps whose needs aren't simply "the step before". Used only when every step named is in the pipeline (a
 * Recording Studio video has no fact check, so its video step needs the step before it).
 * - style: plain code from the settings and past posts: runs at the start, beside research.
 * - safety: reads only the script, so it runs beside the fact check; a script the fact check rewrote is checked again
 *   (`REDO_WHEN`).
 * - video: needs the checked script, its safety verdict and the style.
 */
export const NEEDS: Readonly<Record<string, readonly string[]>> = {
  style: [],
  safety: ["script"],
  video: ["factcheck", "safety", "style"],
};

/** The nodes of a pipeline (its steps in order). */
export function nodesOf(pipe: readonly string[], needs: Readonly<Record<string, readonly string[]>> = NEEDS): PipeNode[] {
  return pipe.map((id, i) => {
    const own = needs[id];
    if (own && own.every((n) => pipe.includes(n) && pipe.indexOf(n) < i)) return { id, needs: [...own] };
    return { id, needs: i > 0 ? [pipe[i - 1]!] : [] };
  });
}

/** Every step a node needs, directly or through others. */
export function ancestorsOf(nodes: readonly PipeNode[], id: string): string[] {
  const by = new Map(nodes.map((n) => [n.id, n]));
  const out = new Set<string>();
  const walk = (x: string) => {
    for (const n of by.get(x)?.needs ?? []) if (!out.has(n)) (out.add(n), walk(n));
  };
  walk(id);
  return nodes.map((n) => n.id).filter((n) => out.has(n));
}

/** Every step that needs this one, directly or through others. */
export function dependentsOf(nodes: readonly PipeNode[], id: string): string[] {
  return nodes.filter((n) => n.id !== id && ancestorsOf(nodes, n.id).includes(id)).map((n) => n.id);
}

/**
 * The nodes that can start now: not done, not running, every need done (a need outside this graph counts as done),
 * in pipeline order, up to the free slots.
 */
export function readyNodes(nodes: readonly PipeNode[], done: readonly string[], running: readonly string[], max = MAX_PARALLEL): string[] {
  const ids = new Set(nodes.map((n) => n.id));
  const free = Math.max(0, max - running.length);
  return nodes
    .filter((n) => !done.includes(n.id) && !running.includes(n.id) && n.needs.every((x) => done.includes(x) || !ids.has(x)))
    .slice(0, free)
    .map((n) => n.id);
}

/**
 * A done step to make again when what it read has changed since: the safety check reads the script, and the fact
 * check may rewrite lines while it runs. The value is what the step read (compared by JSON).
 */
export const REDO_WHEN: Readonly<Record<string, (run: Record<string, unknown>) => unknown>> = {
  safety: (run) => {
    const s = run.script as { title?: unknown; lines?: unknown } | undefined;
    return s ? { title: s.title, lines: s.lines } : null;
  },
};
