// Fact-check agent: web-checks every claim; major problems get the flagged lines rewritten (max N times).
import { ask } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import { factcheckSchema, revisionSchema, scriptSchema, type Factcheck } from "../lib/schemas.ts";
import { checkScript, shown, totalWords } from "../lib/scriptCheck.ts";
import { settingsOf } from "../lib/settings.ts";
import { store as defaultStore, type Run, type Store } from "../lib/store.ts";

type Flag = Factcheck["flags"][number];
type Source = Factcheck["sources"][number];

export interface Rewrite {
  round: number;
  line: number;
  before: string;
  after: string;
  why: string;
}

// ---------- Pure helpers ----------

/** Major flags that point at a real line. */
export const majorFlags = (flags: Flag[], lineCount: number) =>
  flags.filter((f) => f.severity === "major" && f.line >= 0 && f.line < lineCount);

/** Sources from every round, one per URL. */
export function mergeSources(all: Source[], more: Source[]): Source[] {
  const seen = new Set(all.map((s) => s.url));
  return [...all, ...more.filter((s) => !seen.has(s.url) && seen.add(s.url))];
}

/**
 * New lines: each flagged line takes the reviser's text, or the fact checker's fix if the reviser
 * skipped it. Every other line stays exactly as it was, whatever the reviser returned.
 */
export function applyRevision(lines: string[], flags: Flag[], revised: { line: number; text: string }[]): string[] {
  const next = [...lines];
  const fromReviser = new Map(revised.map((r) => [r.line, r.text.trim()]));
  for (const f of flags) next[f.line] = fromReviser.get(f.line) || f.fix.trim();
  return next;
}

const numbered = (lines: string[], show: (l: string) => string) => lines.map((l, i) => `${i}: ${show(l)}`).join("\n");

// ---------- The factcheck step ----------

export interface FactcheckDeps {
  store: Pick<Store, "cfg">;
  ask: typeof ask;
}

export async function run(state: Run, deps: FactcheckDeps = { store: defaultStore, ask }): Promise<void> {
  const cfg = deps.store.cfg();
  const parsedScript = scriptSchema.safeParse(state.script);
  if (!parsedScript.success) throw new Error("No script in this run yet: run `step script` first");
  let lines = parsedScript.data.lines;
  const topic = (state.topic as { topic?: string } | undefined)?.topic ?? parsedScript.data.title;
  const { language, shape: limits } = settingsOf(state, cfg);
  const maxRewrites = cfg.script.maxRewrites;

  let sources: Source[] = [];
  const rewrites: Rewrite[] = [];
  for (let round = 0; ; round++) {
    const check = await deps.ask(
      prompt("factcheck", { topic, script: numbered(lines, shown), language }),
      factcheckSchema,
      { model: cfg.models.text, tools: ["WebSearch", "WebFetch"], label: `fact-checking ${lines.length} lines on the web` },
    );
    state.addCost(check.usage.usd, check.usage.ms, "factcheck", check.usage.provider);
    sources = mergeSources(sources, check.data.sources);
    const majors = majorFlags(check.data.flags, lines.length);
    const minors = check.data.flags.filter((f) => f.severity === "minor");
    const result = { pass: majors.length === 0, rounds: round + 1, flags: check.data.flags, sources, rewrites };
    state.factcheck = result;
    state.save();

    if (majors.length === 0) {
      state.note(
        `factcheck: pass after ${round + 1} check(s), ${rewrites.length} line(s) rewritten, ${sources.length} sources` +
          (minors.length ? `; minor: ${minors.map((f) => `line ${f.line} ${f.problem}`).join("; ")}` : ""),
      );
      return;
    }
    const summary = majors.map((f) => `line ${f.line}: ${f.problem}`).join("; ");
    if (round >= maxRewrites)
      throw new Error(
        `Fact check still finds ${majors.length} major problem(s) after ${maxRewrites} rewrites (${summary}). ` +
          "Pick another topic with `step strategy`, or edit the script.",
      );
    state.note(`factcheck: ${majors.length} major problem(s), rewriting: ${summary}`);

    const revision = await deps.ask(
      prompt("revise", {
        script: numbered(lines, (l) => l),
        flags: majors.map((f) => `- line ${f.line}: "${f.claim}" — ${f.problem} Suggested: ${f.fix}`).join("\n"),
        max_words: limits.maxWords,
        language,
      }),
      revisionSchema,
      { model: cfg.models.text, label: `rewriting ${majors.length} flagged line${majors.length === 1 ? "" : "s"}` },
    );
    state.addCost(revision.usage.usd, revision.usage.ms, "factcheck", revision.usage.provider);

    let next = applyRevision(lines, majors, revision.data.lines);
    if (checkScript({ ...parsedScript.data, lines: next }, limits).length > 0) {
      // The rewrite broke a script rule (usually length): fall back to the checker's own fixes.
      next = applyRevision(lines, majors, []);
      const failures = checkScript({ ...parsedScript.data, lines: next }, limits);
      if (failures.length > 0) throw new Error(`The fact-check rewrite breaks the script rules: ${failures.join("; ")}`);
    }
    for (const f of majors) rewrites.push({ round: round + 1, line: f.line, before: lines[f.line] ?? "", after: next[f.line] ?? "", why: f.problem });
    lines = next;
    state.script = { ...(state.script as object), lines, words: totalWords(lines) };
    state.save();
  }
}
