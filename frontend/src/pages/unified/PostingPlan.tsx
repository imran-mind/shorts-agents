// E56 S56.5 (#234): how often and when. The Time screen reads the same setting; posts with a time keep it.
import { useState } from "react";
import type { AppSettingsView } from "@contract";
import { post } from "../../api/client.ts";
import { POSTING, postingOf } from "../../lib/timeplan.ts";
import { timeText } from "../../lib/when.ts";

type Plan = AppSettingsView["settings"]["plan"];

export function PostingPlan({ plan, clock, onSaved }: { plan: Plan; clock: "12" | "24"; onSaved: (plan: Plan) => void }) {
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState("");
  const now = POSTING.find((p) => p.value === postingOf(plan.days))!;
  return (
    <div id="u-plan">
      <p>
        <b>Your posting plan:</b> {now.label}, {timeText(plan.time, clock)}{" "}
        <button type="button" className="ulink" aria-expanded={open} onClick={() => (setSaid(""), setOpen(!open))}>
          Change
        </button>
      </p>
      {open && (
        <form
          className="urowset"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const often = String(f.get("often"));
            // The same choice keeps its own days.
            const days = often === now.value ? plan.days : POSTING.find((p) => p.value === often)!.days;
            post<AppSettingsView>("/api/app/settings", { plan: { days, time: String(f.get("time")) } }).then(
              (view) => (onSaved(view.settings.plan), setOpen(false), setSaid("Plan saved. Posts that have a time keep it.")),
              (err: unknown) => setSaid(err instanceof Error ? err.message : String(err)),
            );
          }}
        >
          <label className="udd">
            <span>How often</span>
            <select name="often" defaultValue={now.value}>
              {POSTING.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="udd">
            <span>Time</span>
            <input type="time" name="time" defaultValue={plan.time} required />
          </label>
          <button type="submit">Save</button>
        </form>
      )}
      {said && <p role="status">{said}</p>}
    </div>
  );
}
