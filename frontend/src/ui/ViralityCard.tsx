// S41.7 (E41, issue #94): the virality score on a draft card: the total, its five parts and 1–3 fixes. Guidance only.
import type { ViralityView } from "@contract";

const PARTS: [keyof ViralityView["parts"], string][] = [
  ["hook", "Hook"],
  ["pacing", "Pacing"],
  ["clarity", "Clarity"],
  ["emotion", "Emotion"],
  ["shareability", "Shareability"],
];

export function ViralityCard({ v, id }: { v: ViralityView; id: string }) {
  return (
    <section className="card virality" id={id} aria-label="Virality score">
      <h4>
        Virality {v.total}/100 <span className="muted">(guidance only)</span>
      </h4>
      <ul className="vparts">
        {PARTS.map(([k, label]) => (
          <li key={k}>
            {label} {v.parts[k]}/20
          </li>
        ))}
      </ul>
      {v.fixes.length > 0 && (
        <>
          <p>Fixes</p>
          <ol>
            {v.fixes.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
