// E36: the three setup steps (Your profile → Review → Post types), shown on top of each setup screen.
import { SETUP_STEPS } from "../../lib/linkedin.ts";

export function Steps({ at }: { at: (typeof SETUP_STEPS)[number][0] }) {
  const i = SETUP_STEPS.findIndex(([id]) => id === at);
  return (
    <ol className="listeps" id="li-steps" aria-label="Setup steps">
      {SETUP_STEPS.map(([id, name], n) => (
        <li key={id} className={n < i ? "done" : n === i ? "now" : ""} aria-current={n === i ? "step" : undefined}>
          {n < i ? "✓ " : `${n + 1} · `}
          {name}
        </li>
      ))}
    </ol>
  );
}
