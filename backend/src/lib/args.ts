// Options of `plan` and `run`.
import { isLayoutId, LAYOUT_IDS, type LayoutId } from "./layouts.ts";

export type RunArgs = { fresh: boolean; topic?: string; layout?: LayoutId };

/**
 * `[--new] [--topic "<topic>"] [--layout reel|desktop]`: the run id, the owner's topic saved on a run that hasn't
 * picked one yet, and (E22) this video's layout instead of the default.
 */
export function parseRunArgs(args: string[]): RunArgs {
  const out: RunArgs = { fresh: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--new") out.fresh = true;
    else if (a === "--topic" && args[i + 1]?.trim()) out.topic = args[++i]!.trim();
    else if (a === "--layout" && isLayoutId(args[i + 1])) out.layout = args[++i] as LayoutId;
    else throw new Error(`Unknown option "${a}": use --new, --topic "<topic>" and --layout ${LAYOUT_IDS.join("|")}`);
  }
  return out;
}
