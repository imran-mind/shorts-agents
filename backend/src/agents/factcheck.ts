// Fact-check agent: web-checks every claim; major problems get the flagged lines rewritten (max N times).
import { briefText } from "../lib/brief.ts";
import { applyFactDecisions, flaggedLines, type FactDecision, type FlagLike } from "../lib/ownscript.ts";
import { Paused } from "../pipeline.ts";
import { ask } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import { factcheckSchema, revisionSchema, scriptSchema, type Factcheck } from "../lib/schemas.ts";
import { checkScript, shown, totalWords } from "../lib/scriptCheck.ts";
import { settingsOf } from "../lib/settings.ts";
import { store as defaultStore, type Run, type Store } from "../lib/store.ts";
import { briefOf } from "./strategy.ts";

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

/** S40.2: the research brief for the fact check, or what to do without one. */
export const briefBlock = (state: object) => {
  const brief = briefOf(state);
  return brief
    ? `${briefText(brief)}\n\nCheck each claim against these facts and their sources first. Search the web only for claims they don't cover, or when a fact is marked dated.`
    : "(no research brief for this run: check every claim on the web)";
};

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
  const brief = briefBlock(state);

  // E42 Phase 2 (S42.3): the creator's decisions on the flagged claims are in; apply them. No web check again.
  const review = state.factReview as { status?: string; decisions?: FactDecision[] } | undefined;
  if (state.ownScript && review?.status === "decided") {
    const flags = ((state.factcheck as { flags?: FlagLike[] } | undefined)?.flags ?? []) as FlagLike[];
    const applied = applyFactDecisions(lines, flags, review.decisions ?? []);
    state.script = { ...(state.script as object), lines: applied.lines, words: totalWords(applied.lines) };
    state.factcheck = {
      ...(state.factcheck as object),
      pass: true,
      rewrites: applied.changes.map((c) => ({ round: 0, line: c.line, before: c.before, after: c.after, why: `your choice: ${c.choice}` })),
    };
    state.factReview = { status: "applied", at: new Date().toISOString(), changes: applied.changes };
    state.note(`factcheck: your decisions on ${(review.decisions ?? []).length} claim(s): ${applied.changes.length} line(s) changed`);
    return;
  }

  let sources: Source[] = [];
  const rewrites: Rewrite[] = [];
  for (let round = 0; ; round++) {
    const check = await deps.ask(
      prompt("factcheck", { topic, script: numbered(lines, shown), language, brief }),
      factcheckSchema,
      { model: cfg.models.text, tools: ["WebSearch", "WebFetch"], label: `fact-checking ${lines.length} lines on the web` },
    );
    state.addCost(check.usage.usd, check.usage.ms, "factcheck", check.usage);
    sources = mergeSources(sources, check.data.sources);
    const majors = majorFlags(check.data.flags, lines.length);
    const minors = check.data.flags.filter((f) => f.severity === "minor");
    // E42 (issue #112): the creator's own script is never rewritten. Its flags are a report, and the run goes on.
    const reportOnly = !!state.ownScript;
    const result = { pass: reportOnly || majors.length === 0, reported: reportOnly && majors.length > 0, rounds: round + 1, flags: check.data.flags, sources, rewrites };
    state.factcheck = result;
    state.save();

    if (reportOnly) {
      // Phase 2: with pause on, the run waits for the creator to decide on every flagged claim (POST /api/factcheck/review).
      const flagged = flaggedLines(check.data.flags, lines.length);
      if (flagged.length && state.ownScript && (state.ownScript as { pauseForReview?: boolean }).pauseForReview !== false) {
        state.factReview = { status: "waiting", at: new Date().toISOString() };
        state.save();
        throw new Paused(`your fact-check review: ${flagged.length} claim(s) to decide on (Video drafts → Your videos)`);
      }
      state.note(flagged.length ? `factcheck: ${flagged.length} line(s) reported on the draft (your words are not changed)` : "factcheck: no issues");
      return;
    }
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
    state.addCost(revision.usage.usd, revision.usage.ms, "factcheck", revision.usage);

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
