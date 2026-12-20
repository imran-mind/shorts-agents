// Hooks agent. S40.1: it no longer studies other creators' outliers, so it adds nothing to the hook bank;
// the script keeps picking from the bank (generic patterns, our own remixes) when this video has no scored hook.
// S40.2: this video's hooks are the research brief's angles. S41.7 (E41, issue #94): with a brief, three hook
// candidates are written and scored (two cheap AI calls); the best one is `run.hookPick`, which the script uses.
import { ask } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import { briefText } from "../lib/brief.ts";
import { hookCandidatesSchema, hookScoresSchema, type ContentMap } from "../lib/schemas.ts";
import { settingsOf } from "../lib/settings.ts";
import { store as defaultStore, type Run, type Store } from "../lib/store.ts";
import { normalise, sameTopic } from "../lib/text.ts";
import { briefOf } from "./strategy.ts";

// ---------- Pure helpers (tested directly) ----------

export { normalise };

export const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** True when the content map already has this topic (fuzzy, either direction). */
export const hasTopic = (map: ContentMap, topic: string) => map.some((t) => sameTopic(t.topic, topic));

// ---------- Scored hooks (S41.7) ----------

/** A hook's score: curiosity + clarity + opening, 0–30. */
export const hookTotal = (s: { curiosity: number; clarity: number; opening: number }): number => s.curiosity + s.clarity + s.opening;

/** The index of the best total; a tie goes to the earlier candidate. */
export function bestHook(totals: readonly number[]): number {
  let best = 0;
  for (let i = 1; i < totals.length; i++) if (totals[i]! > totals[best]!) best = i;
  return best;
}

/** The hook the script should open with, when this video has a scored one (else null: the script uses the bank). */
export function hookForScript(state: object): { hook: string; type: string } | null {
  const pick = (state as { hookPick?: { hook?: unknown; type?: unknown } }).hookPick;
  return typeof pick?.hook === "string" && typeof pick.type === "string" ? { hook: pick.hook, type: pick.type } : null;
}

// ---------- The hooks step ----------

export interface HooksDeps {
  store: Pick<Store, "cfg">;
  ask: typeof ask;
}

export async function run(state: Run, deps: HooksDeps = { store: defaultStore, ask }): Promise<void> {
  const brief = briefOf(state);
  if (brief?.angles.length) {
    try {
      await scoreHooks(state, brief, deps);
      return;
    } catch (e) {
      state.note(`hooks: not scored (${e instanceof Error ? e.message.slice(0, 120) : String(e)}); the brief's angles and your hook bank`);
    }
    state.hookPick = undefined;
    state.hooks = brief.angles.map((a) => ({ hook: a.hook, type: a.title }));
    state.note(`hooks: ${brief.angles.length} from the research brief's angles`);
    return;
  }
  state.hookPick = undefined;
  state.hooks ??= []; // an older run's hooks stay as they were
  state.note("hooks: no research brief; the script uses your hook bank");
}

/** S41.7: writes three candidates for the brief, scores them, keeps the best as run.hookPick. */
async function scoreHooks(state: Run, brief: NonNullable<ReturnType<typeof briefOf>>, deps: HooksDeps): Promise<void> {
  const cfg = deps.store.cfg();
  const language = settingsOf(state, cfg).language;
  const gen = await deps.ask(
    prompt("hookcandidates", { language, niche: cfg.niche, audience: cfg.audience, brief: briefText(brief) }),
    hookCandidatesSchema,
    { model: cfg.models.text, label: "writing three hooks" },
  );
  state.addCost(gen.usage.usd, gen.usage.ms, "hooks", gen.usage);
  const candidates = gen.data.hooks;

  const scored = await deps.ask(
    prompt("hookscore", { language, niche: cfg.niche, hooks: candidates.map((h, i) => `${i + 1}: ${h.hook}`).join("\n") }),
    hookScoresSchema,
    { model: cfg.models.text, label: "scoring the hooks" },
  );
  state.addCost(scored.usage.usd, scored.usage.ms, "hooks", scored.usage);
  const totals = scored.data.scores.map(hookTotal);
  const best = bestHook(totals);

  state.hooks = candidates.map((c) => ({ hook: c.hook, type: c.type }));
  state.hookPick = { hook: candidates[best]!.hook, type: candidates[best]!.type, total: totals[best]!, totals };
  state.note(`hooks: picked "${candidates[best]!.type}" (${totals[best]}/30; others ${totals.filter((_, i) => i !== best).join(", ")})`);
}
