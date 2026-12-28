// E60 S60.2 (#258): the owner's page, for the owner's login only: no link to it anywhere. Others see Not found.
import { useEffect, useState } from "react";
import type { OwnerAi } from "@contract";
import { get, post } from "../../api/client.ts";
import { Loading, NotFound } from "../../ui/states.tsx";

const usd = (n: number) => `$${n < 0.1 ? n.toFixed(4) : n.toFixed(2)}`;

export function Owner() {
  const [d, setD] = useState<OwnerAi | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => void get<OwnerAi>("/api/owner/ai").then(setD, () => setMissing(true)), []);
  if (missing) return <NotFound />;
  if (!d) return <Loading />;
  return (
    <section className="page band" data-page="owner" id="u-owner">
      <h1>Models and AI cost</h1>
      <p>A separate page for your login only. It is not in the app that customers use.</p>
      <h2>Stop posting</h2>
      <p className="small">Ticked: nothing is sent there. Posts stay scheduled.</p>
      {["all", "youtube", "instagram", "linkedin", "x"].map((s) => (
        <label key={s}>
          <input type="checkbox" checked={d.stopped.includes(s)} onChange={(e) => void post<OwnerAi>("/api/owner/ai", { stop: s, on: e.target.checked }).then(setD)} /> {s}
        </label>
      ))}
      <h2>Real cost</h2>
      <p>
        This month {usd(d.monthUsd)}, today {usd(d.todayUsd)}. These are measured.
      </p>
      <h2>Estimate for 10 videos and 30 posts</h2>
      <ul className="ulines">
        {d.quick.map((q) => (
          <li key={q.name}>
            <b>{q.name}</b>: posts {q.writer}, voice {q.voice}, pictures {q.image}, video {q.video}. One post {usd(q.postUsd)}, one video {usd(q.videoUsd)}, month {usd(q.month)} (estimate)
          </li>
        ))}
      </ul>
      <p className="small">Good, great and best follow the price level. They are not test results. Check the prices on the provider's own page.</p>
      <h2>Offered to customers</h2>
      <ul className="ulines">
        {d.models.map((m) => (
          <li key={m.id}>
            <label>
              <input type="checkbox" checked={m.on} onChange={(e) => void post<OwnerAi>("/api/owner/ai", { id: m.id, on: e.target.checked }).then(setD)} /> {m.id}: {m.label}
            </label>
          </li>
        ))}
      </ul>
      {d.changes.length > 0 && (
        <>
          <h2>Changes</h2>
          <ul className="ulines">
            {d.changes.slice(0, 20).map((c) => (
              <li key={c.at + c.id}>
                {c.at.slice(0, 16).replace("T", " ")} {c.by} turned {c.id} {c.on ? "on" : "off"}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
