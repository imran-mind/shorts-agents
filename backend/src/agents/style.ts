// Style agent: rotates the visual styles so analytics can compare them. Plain code, no AI.
import type { Config, Posted } from "../lib/schemas.ts";
import { snapshotOf, styleOf } from "../lib/templates.ts";
import { store as defaultStore, type Run, type Store } from "../lib/store.ts";

/**
 * The configured style used least in my last `styles.length` posts.
 * Ties go to the style listed first in config.json.
 */
export function pickStyle(styles: Config["styles"], posted: Posted): string {
  const recent = posted.slice(-styles.length);
  const uses = (name: string) => recent.filter((p) => p.style === name).length;
  const first = styles[0];
  if (!first) throw new Error('config.json has no "styles"');
  return styles.reduce((best, s) => (uses(s.name) < uses(best.name) ? s : best), first).name;
}

export interface StyleDeps {
  store: Pick<Store, "cfg" | "posted">;
}

export async function run(state: Run, deps: StyleDeps = { store: defaultStore }): Promise<void> {
  // E23: a template that sets a scene style wins over the rotation.
  const snap = snapshotOf(state);
  const fixed = styleOf(snap);
  if (fixed) {
    state.style = fixed;
    state.note(`style: ${fixed} (template ${snap!.name})`);
    return;
  }
  const styles = deps.store.cfg().styles;
  const style = pickStyle(styles, deps.store.posted.get());
  state.style = style;
  state.note(`style: ${style} (least used of ${styles.map((s) => s.name).join(", ")} in recent posts)`);
}
