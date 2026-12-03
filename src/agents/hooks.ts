// Hooks agent: turns how today's outliers open into reusable hook templates for my niche.
import { z } from "zod";
import { ask } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import {
  hooksSchema,
  outlierSchema,
  type ContentMap,
  type HookBank,
  type Hooks,
  type Outlier,
} from "../lib/schemas.ts";
import { store as defaultStore, type Run, type Store } from "../lib/store.ts";
import { matchesTopic, words } from "../lib/text.ts";

const MAX_WORDS = 17; // "under 18 words"
const RECENT_HOOKS = 40;

// ---------- Pure helpers (tested directly) ----------

/** Text for duplicate checks: lower case, letters/digits only, single spaces. */
export const normalise = (text: string) =>
  text.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** True when most of the hook's content words come straight from the original title. */
export const isCopy = (hook: string, title: string) => words(hook).size >= 3 && matchesTopic(title, hook, 0.7);

type Proposed = Hooks["hooks"][number];

/** Keeps the hooks that pass every rule, and says why each other one was dropped. */
export function vetHooks(
  proposed: Proposed[],
  outliers: Outlier[],
  bank: HookBank,
): { accepted: (Proposed & { source: Outlier })[]; rejected: { hook: string; why: string }[] } {
  const byId = new Map(outliers.map((o) => [o.id, o]));
  const seen = new Set(bank.map((h) => normalise(h.hook)));
  const accepted: (Proposed & { source: Outlier })[] = [];
  const rejected: { hook: string; why: string }[] = [];
  for (const p of proposed) {
    const source = byId.get(p.sourceId);
    const key = normalise(p.hook);
    const why = !source
      ? "unknown source"
      : !key
        ? "empty"
        : wordCount(p.hook) > MAX_WORDS
          ? `${wordCount(p.hook)} words`
          : seen.has(key)
            ? "duplicate"
            : isCopy(p.hook, source.title)
              ? "too close to the original title"
              : null;
    if (why || !source) rejected.push({ hook: p.hook, why: why ?? "unknown source" });
    else {
      seen.add(key);
      accepted.push({ ...p, hook: p.hook.trim(), topic: p.topic.trim(), source });
    }
  }
  return { accepted, rejected };
}

/** True when the content map already has this topic (fuzzy, either direction). */
export const hasTopic = (map: ContentMap, topic: string) =>
  map.some((t) => normalise(t.topic) === normalise(topic) || matchesTopic(t.topic, topic, 0.8) || matchesTopic(topic, t.topic, 0.8));

export const outlierLines = (outliers: Outlier[]) =>
  outliers
    .map((o) => `${o.id} | ${o.channel} | ${o.views} | ${o.multiple}× | ${o.title}`.replace(/[\r\n]+/g, " "))
    .join("\n");

// ---------- The hooks step ----------

export interface HooksDeps {
  store: Pick<Store, "cfg" | "hookBank" | "contentMap" | "today">;
  ask: typeof ask;
}

export async function run(state: Run, deps: HooksDeps = { store: defaultStore, ask }): Promise<void> {
  const { store } = deps;
  const outliers = z.array(outlierSchema).parse(state.outliers ?? []);
  const bank = store.hookBank.get();

  // Outliers already in the bank were handled by an earlier run, so re-running is safe.
  const done = new Set(bank.flatMap((h) => (h.sourceId ? [h.sourceId] : [])));
  const fresh = outliers.filter((o) => !done.has(o.id));
  if (fresh.length === 0) {
    state.hooks ??= []; // a re-run with nothing new keeps the earlier run's list
    state.note(outliers.length === 0 ? "hooks: no outliers today, no new hooks" : "hooks: every outlier already has hooks");
    return;
  }

  const recent = bank.slice(-RECENT_HOOKS).toReversed();
  const { data, usage } = await deps.ask(
    prompt("hooks", {
      outliers: outlierLines(fresh),
      recent_hooks: recent.length ? recent.map((h) => `- (${h.type}) ${h.hook}`).join("\n") : "(none yet)",
    }),
    hooksSchema,
    { model: store.cfg().models.text },
  );
  state.addCost(usage.usd, usage.ms, "hooks");

  const today = store.today();
  const { accepted, rejected } = vetHooks(data.hooks, fresh, bank);
  const added: HookBank = accepted.map((h) => ({
    hook: h.hook,
    type: h.type,
    source: `${h.source.channel}: ${h.source.title}`,
    sourceId: h.source.id,
    topic: h.topic,
    views: h.source.views,
    multiple: h.source.multiple,
    added: today,
  }));
  store.hookBank.set([...bank, ...added]);

  const map = store.contentMap.get();
  let newTopics = 0;
  for (const h of accepted) {
    if (hasTopic(map, h.topic)) continue;
    map.push({
      topic: h.topic,
      status: "proven",
      proof: `${h.source.multiple}× its channel's normal: "${h.source.title}" (${h.source.channel}) ${h.source.url}`,
      added: today,
    });
    newTopics++;
  }
  store.contentMap.set(map);

  state.hooks = added;
  state.note(
    `hooks: ${added.length} new hooks, ${newTopics} new proven topics` +
      (rejected.length ? ` (dropped ${rejected.length}: ${rejected.map((r) => r.why).join(", ")})` : ""),
  );
}
