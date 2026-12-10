// E28: the Monetization Safety badge and checklist (draft cards, the run's script step). Guidance only.
import { useState } from "react";
import type { SafetyView } from "@contract";
import { GUIDANCE, LEVEL, VERDICT, sortedFactors } from "../lib/safety.ts";

export function SafetyBadge({ s }: { s: SafetyView }) {
  const v = VERDICT[s.verdict];
  return (
    <span className={`tag safety ${v.cls}`} data-verdict={s.verdict} title="Monetization safety (guidance only)">
      {v.icon} {v.text}
    </span>
  );
}

export function SafetyCard({ s, id, open: startOpen = false }: { s: SafetyView; id: string; open?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <div className="safety-card" id={id}>
      <div className="bar">
        <span className="small">Monetization safety</span>
        <SafetyBadge s={s} />
        <button type="button" className="linkish" aria-expanded={open} aria-controls={`${id}-list`} onClick={() => setOpen((o) => !o)}>
          {open ? "Hide checklist" : "Checklist"}
        </button>
      </div>
      {open && (
        <div id={`${id}-list`}>
          <ul className="safety-list">
            {sortedFactors(s.factors).map((f) => (
              <li key={f.id} data-factor={f.id} data-level={f.level}>
                <span aria-hidden="true">{LEVEL[f.level]}</span> {f.text}
                {f.fix && f.level !== "ok" && <div className="small">Fix: {f.fix}</div>}
              </li>
            ))}
          </ul>
          {s.disclosure && (
            <p className="small" data-disclosure={s.disclosure.required ? "yes" : "no"}>
              AI disclosure: {s.disclosure.required ? "on (“altered or synthetic content”)" : "not needed"}
              {s.disclosure.reasons.length > 0 && ` · ${s.disclosure.reasons.join("; ")}`}
            </p>
          )}
          <p className="small">
            {GUIDANCE} <a href="/dashboard/guide">Monetization guide</a>
          </p>
        </div>
      )}
    </div>
  );
}
