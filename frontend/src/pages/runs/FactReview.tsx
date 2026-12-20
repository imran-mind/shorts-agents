// E42 Phase 2 (S42.3): the fact-check review of the creator's own script. Each flagged claim: the line, what's wrong,
// the suggested fix, and the creator's choice: accept the fix, keep their version or edit it. The video goes on
// once every flagged claim has a choice. Nothing in their script changes without that choice.
import { useState } from "react";
import type { ApiMessage, FactReviewBody } from "@contract";
import { post, q } from "../../api/client.ts";
import { Button } from "../../ui/Button.tsx";
import { decisionsBody, decisionsReady, verdictLabel, type FactChoice, type FactRow } from "../../lib/factReview.ts";

type Flag = { line: number; claim: string; problem: string; fix: string; severity: "major" | "minor" };

export function FactReview({ runId, flags, lines }: { runId: string; flags: Flag[]; lines: string[] }) {
  const [rows, setRows] = useState<(FactRow & { claim: string; problem: string; fix: string; severity: Flag["severity"] })[]>(() =>
    [...flags]
      .sort((a, b) => a.line - b.line)
      .map((f) => ({ line: f.line, text: lines[f.line] ?? "", canFix: !!f.fix?.trim(), claim: f.claim, problem: f.problem, fix: f.fix, severity: f.severity })),
  );
  const [note, setNote] = useState<{ text: string; cls: string } | null>(null);
  const ready = decisionsReady(rows);
  const set = (line: number, patch: Partial<FactRow>) => setRows((rs) => rs.map((r) => (r.line === line ? { ...r, ...patch } : r)));
  const send = async () => {
    try {
      const body: FactReviewBody = decisionsBody(rows);
      setNote({ text: (await post<ApiMessage>(`/api/factcheck/review${q({ run: runId })}`, body)).message, cls: "ok" });
    } catch (x) {
      setNote({ text: (x as Error).message, cls: "err" });
    }
  };
  return (
    <div id="fact-review">
      <h4>Your script: {rows.length} claim{rows.length === 1 ? "" : "s"} to check</h4>
      <p className="small">Nothing in your script changes unless you choose it. Pick one option for each claim, then continue.</p>
      {rows.map((r) => {
        const name = `fr-${r.line}`;
        const pick = (c: FactChoice) => set(r.line, { choice: c });
        return (
          <fieldset key={r.line} className="fr-row" id={`fr-${r.line}`} style={{ marginTop: 10 }}>
            <legend>
              Line {r.line + 1} · {verdictLabel(r.severity)}
            </legend>
            <p style={{ margin: "0 0 4px" }}>“{r.text}”</p>
            <p className="small" style={{ margin: 0 }}>
              <b>Claim:</b> {r.claim}. {r.problem}
            </p>
            {r.canFix && (
              <p className="small" style={{ margin: 0 }}>
                <b>Suggested fix:</b> {r.fix}
              </p>
            )}
            <div className="bar" style={{ flexWrap: "wrap", gap: 8, marginTop: 6 }} role="radiogroup" aria-label={`Your choice for line ${r.line + 1}`}>
              <label>
                <input type="radio" name={name} checked={r.choice === "fix"} disabled={!r.canFix} onChange={() => pick("fix")} /> Accept suggested fix
              </label>
              <label>
                <input type="radio" name={name} checked={r.choice === "keep"} onChange={() => pick("keep")} /> Keep my version
              </label>
              <label>
                <input type="radio" name={name} checked={r.choice === "edit"} onChange={() => pick("edit")} /> Edit
              </label>
            </div>
            {r.choice === "edit" && (
              <textarea aria-label={`Your version of line ${r.line + 1}`} rows={2} maxLength={600} value={r.text} onChange={(e) => set(r.line, { text: e.target.value })} style={{ width: "100%", marginTop: 6 }} />
            )}
          </fieldset>
        );
      })}
      <div className="bar" style={{ marginTop: 12 }}>
        <Button main id="fact-go" disabled={!ready} action={send}>Continue with my choices</Button>
        <span className={note?.cls ?? "small"} id="fact-msg" role="status">{note?.text ?? (ready ? "" : "Choose an option for every claim.")}</span>
      </div>
    </div>
  );
}
