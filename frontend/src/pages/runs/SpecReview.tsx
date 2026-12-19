// E38 (issue #89): the spec review of a 3D Gadget Showcase: every spec found (name, value, source), editable,
// removable and in order; the creator ticks the 4–8 to feature (or adds their own when none were found) and approves.
// No video is written or rendered from specs nobody reviewed. Module level, so the 2 s state poll never remounts it.
import { useState } from "react";
import type { ApiMessage, GadgetSpecView, GadgetView, SpecArea, SpecReviewBody } from "@contract";
import { post, q } from "../../api/client.ts";
import { Button } from "../../ui/Button.tsx";

const AREAS: SpecArea[] = ["camera", "display", "battery", "chip", "body", "ports", "audio", "other"];
const MIN = 4;
const MAX = 8;

type Row = GadgetSpecView & { key: number; on: boolean };

/** The rows the review starts with: every spec found, the first 6 ticked. */
export function startRows(g: GadgetView): Row[] {
  return (g.specs ?? []).map((s, i) => ({ ...s, key: i, on: i < 6 }));
}

export function SpecReview({ runId, g }: { runId: string; g: GadgetView }) {
  const [rows, setRows] = useState<Row[]>(() => startRows(g));
  const [note, setNote] = useState<{ text: string; cls: string } | null>(null);
  const picked = rows.filter((r) => r.on && r.name.trim() && r.value.trim());
  const ok = picked.length >= MIN && picked.length <= MAX;
  const change = (key: number, patch: Partial<Row>) => (setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r))), setNote(null));
  const move = (i: number, by: -1 | 1) =>
    setRows((rs) => {
      const j = i + by;
      if (j < 0 || j >= rs.length) return rs;
      const out = [...rs];
      [out[i], out[j]] = [out[j]!, out[i]!];
      return out;
    });
  const add = () => setRows((rs) => [...rs, { key: Math.max(-1, ...rs.map((r) => r.key)) + 1, name: "", value: "", area: "other", source: "", on: true }]);
  const approve = async () => {
    try {
      const body: SpecReviewBody = { featured: picked.map(({ name, value, area, source }) => ({ name: name.trim(), value: value.trim(), area, source })) };
      setNote({ text: (await post<ApiMessage>(`/api/specs/review${q({ run: runId })}`, body)).message, cls: "ok" });
    } catch (x) {
      setNote({ text: (x as Error).message, cls: "err" });
    }
  };
  return (
    <div className="review" id="spec-review">
      <p className="note warn" role="status">
        {g.found === false
          ? `We couldn't find reliable specs for "${g.name}"${g.note ? ` (${g.note})` : ""}. Add the specs yourself: we never make them up.`
          : `Check the specs of ${g.product || g.name}: fix anything that's off, put them in the order you want, and tick ${MIN} to ${MAX} to feature.${g.note ? ` Note: ${g.note}` : ""}`}
      </p>
      <div className="admin-wrap">
        <table className="specs-table" id="spec-rows">
          <thead>
            <tr><th>Feature</th><th>Spec</th><th>Value</th><th>Part</th><th className="src">Source</th><th>Order</th></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.key} data-spec={i}>
                <td><input type="checkbox" aria-label={`Feature spec ${i + 1}`} checked={r.on} onChange={(e) => change(r.key, { on: e.target.checked })} /></td>
                <td><input type="text" aria-label={`Spec ${i + 1} name`} maxLength={40} value={r.name} onChange={(e) => change(r.key, { name: e.target.value })} /></td>
                <td><input type="text" aria-label={`Spec ${i + 1} value`} maxLength={60} value={r.value} onChange={(e) => change(r.key, { value: e.target.value })} /></td>
                <td>
                  <select aria-label={`Spec ${i + 1} part`} value={r.area} onChange={(e) => change(r.key, { area: e.target.value as SpecArea })}>
                    {AREAS.map((a) => <option key={a} value={a}>{a}</option>)}
                  </select>
                </td>
                <td className="src">{r.source ? <a href={r.source} target="_blank" rel="noreferrer noopener">{new URL(r.source).hostname}</a> : <span className="small">yours</span>}</td>
                <td>
                  <button type="button" aria-label={`Move spec ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                  <button type="button" aria-label={`Move spec ${i + 1} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}>↓</button>
                  <button type="button" aria-label={`Remove spec ${i + 1}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="bar" style={{ marginTop: 8 }}>
        <button type="button" id="spec-add" onClick={add}>Add a spec</button>
        <Button main id="spec-approve" disabled={!ok} action={approve}>Feature {picked.length} spec{picked.length === 1 ? "" : "s"} and go on</Button>
        <span className={`small${note ? ` ${note.cls}` : ""}`} id="spec-msg" role="status">{note?.text ?? (ok ? "" : `Tick ${MIN} to ${MAX} specs with a name and a value.`)}</span>
      </div>
    </div>
  );
}
