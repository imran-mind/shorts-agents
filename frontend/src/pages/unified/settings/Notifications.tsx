// E58 S58.8 (#248): what we email about. Each switch is saved at once; a failed post is always told.
import { useEffect, useState } from "react";
import type { AppSettings, AppSettingsView } from "@contract";
import { get, post } from "../../../api/client.ts";
import { LoadError, Loading } from "../../../ui/states.tsx";

const CHOICES: ["ready" | "posted" | "weekly", string, string][] = [
  ["ready", "A draft is ready to check", "So nothing waits for long"],
  ["posted", "A post went out", "With a link to see it"],
  ["weekly", "Weekly summary", "What worked, and empty days to fill"],
];

export function Notifications() {
  const [alerts, setAlerts] = useState<AppSettings["alerts"] | null>(null);
  const [said, setSaid] = useState("");
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    void get<AppSettingsView>("/api/app/settings").then((v) => setAlerts(v.settings.alerts), () => setFailed(true));
  };
  useEffect(load, []);
  if (failed) return <LoadError onRetry={load} />;
  if (!alerts) return <Loading />;
  const set = (k: keyof AppSettings["alerts"], on: boolean) => {
    const next = { ...alerts, [k]: on };
    setAlerts(next);
    setSaid("");
    post<AppSettingsView>("/api/app/settings", { alerts: next }).then(
      (v) => (setAlerts(v.settings.alerts), setSaid("Saved.")),
      (e: unknown) => (setAlerts(alerts), setSaid(e instanceof Error ? e.message : String(e))),
    );
  };
  return (
    <div id="u-notifications" className="ustack">
      <p>We send these to your email.</p>
      <p>
        <b>A post failed</b>: Always on
        <br />
        <span className="small">Right away, with the reason and one button to fix it</span>
      </p>
      {CHOICES.map(([k, label, what]) => (
        <label key={k} className="uline">
          <input type="checkbox" role="switch" checked={alerts[k]} onChange={(e) => set(k, e.target.checked)} aria-label={label} />
          <span>
            <b>{label}</b>
            <br />
            <span className="small">{what}</span>
          </span>
        </label>
      ))}
      <p role="status">{said}</p>
    </div>
  );
}
