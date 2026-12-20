// E42 Phase 2 (S42.3): the fact-check review of the creator's own script: verdict labels and the rule that every
// flagged claim needs one choice before the video goes on. Pure: the Runs page renders it, the API checks it again.
export type FactChoice = "fix" | "keep" | "edit";

export interface FactRow {
  line: number;
  choice?: FactChoice;
  text: string;
  /** Whether the flag has a suggested fix to accept. */
  canFix: boolean;
}

/** ❌ Likely incorrect (a major flag), ⚠️ Needs a source (a minor one). */
export const verdictLabel = (severity: "major" | "minor") => (severity === "major" ? "❌ Likely incorrect" : "⚠️ Needs a source");

/** Every row has a choice that can be made: fix needs a suggested fix, edit needs some text. */
export function decisionsReady(rows: readonly FactRow[]): boolean {
  return rows.every((r) => (r.choice === "fix" ? r.canFix : r.choice === "edit" ? r.text.trim().length > 0 : r.choice === "keep"));
}

/** The request body: one decision per row, in line order. */
export function decisionsBody(rows: readonly FactRow[]) {
  return {
    decisions: [...rows]
      .sort((a, b) => a.line - b.line)
      .map((r) => (r.choice === "edit" ? { line: r.line, choice: "edit" as const, text: r.text.trim() } : { line: r.line, choice: r.choice! })),
  };
}
