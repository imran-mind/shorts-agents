// Options of `plan` and `run`.
import { isLayoutId, LAYOUT_IDS, type LayoutId } from "./layouts.ts";
import { PROVIDERS, type Provider } from "./schemas.ts";

export type RunArgs = { fresh: boolean; topic?: string; layout?: LayoutId; writer?: { provider: Provider; model: string }; run?: string; template?: string; angle?: string; gadget?: string; ownScript?: string };

/** E23: `claude:haiku`, `gemini:gemini-3.5-flash-lite`: the AI that writes one video. */
export function parseWriter(v: string | undefined): { provider: Provider; model: string } | undefined {
  const m = /^([a-z]+):([a-z0-9][a-z0-9._:-]{1,60})$/.exec(v ?? "");
  return m && (PROVIDERS as readonly string[]).includes(m[1]!) ? { provider: m[1] as Provider, model: m[2]! } : undefined;
}

/**
 * `[--new] [--topic "<topic>"] [--layout reel|desktop]`: the run id, the owner's topic saved on a run that hasn't
 * picked one yet, (E22) this video's layout instead of the default and (E23) `--writer provider:model`, the AI that
 * writes it instead of the profile's.
 */
export function parseRunArgs(args: string[]): RunArgs {
  const out: RunArgs = { fresh: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--new") out.fresh = true;
    else if (a === "--topic" && args[i + 1]?.trim()) out.topic = args[++i]!.trim();
    else if (a === "--layout" && isLayoutId(args[i + 1])) out.layout = args[++i] as LayoutId;
    else if (a === "--writer" && parseWriter(args[i + 1])) out.writer = parseWriter(args[++i]);
    else if (a === "--angle" && args[i + 1]?.trim()) out.angle = args[++i]!.trim().replace(/\s+/g, " ").slice(0, 600); // E28: the creator's own angle
    else if (a === "--template" && /^[a-z0-9][a-z0-9-]{1,40}$/.test(args[i + 1] ?? "")) out.template = args[++i]; // E23: this video's template
    else if (a === "--gadget" && (args[i + 1] ?? "").startsWith("{") && (args[i + 1] ?? "").length <= 2000) out.gadget = args[++i]; // E38: the gadget showcase's input (JSON, checked in cli.ts)
    else if (a === "--own-script" && (args[i + 1] ?? "").startsWith("{") && (args[i + 1] ?? "").length <= 6000) out.ownScript = args[++i]; // E42: the creator's own script (JSON, checked in cli.ts)
    else if (a === "--run" && /^\d{4}-\d{2}-\d{2}(-\d+)?$/.test(args[i + 1] ?? "")) out.run = args[++i]; // E25: go on with this run (Retry)
    else throw new Error(`Unknown option "${a}": use --new, --topic "<topic>" and --layout ${LAYOUT_IDS.join("|")} --writer <provider>:<model>, --template <id>, --angle "<text>" and --run <run id>, --own-script <json>`);
  }
  return out;
}
