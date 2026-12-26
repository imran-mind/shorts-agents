// Style agent: rotates the visual styles so analytics can compare them. Plain code, no AI.
import type { Config, Posted } from "../lib/schemas.ts";
import { FACELESS, mockImages } from "../lib/looks.ts";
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
  /** Where FAL_KEY and MOCK_IMAGE_GEN are read (default: process.env). */
  env?: Record<string, string | undefined>;
}

export async function run(state: Run, deps: StyleDeps = { store: defaultStore }): Promise<void> {
  // E50 (#188): the theme picked for this video wins.
  if (state.theme) {
    state.style = state.theme;
    state.note(`style: ${state.theme} (picked for this video)`);
    return;
  }
  // E23: a template that sets a scene style wins over the rotation.
  const snap = snapshotOf(state);
  const fixed = styleOf(snap);
  if (fixed === FACELESS) {
    // E43: its pictures need fal.ai (or placeholders); without either the video still gets made, in a rotating style.
    const env = deps.env ?? process.env;
    if (env.FAL_KEY?.trim() || mockImages(env)) {
      state.style = FACELESS;
      state.visualStyle = deps.store.cfg().video.visualStyle;
      state.note(`style: ${snap!.name} (${state.visualStyle})`);
      return;
    }
    state.note(`style: ${snap!.name} needs a fal.ai key (FAL_KEY), so this video uses a rotating style`);
  } else if (fixed) {
    state.style = fixed;
    state.note(`style: ${fixed} (template ${snap!.name})`);
    return;
  }
  const styles = deps.store.cfg().styles;
  const style = pickStyle(styles, deps.store.posted.get());
  state.style = style;
  state.note(`style: ${style} (least used of ${styles.map((s) => s.name).join(", ")} in recent posts)`);
}
