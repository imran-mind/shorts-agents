// E59 S59.1 (#251): what is left this month (the same numbers as on Create). The plan's name and price show only when
// one is set; until Imran decides them, none is.
import { useEffect, useState } from "react";
import type { AppUsage } from "@contract";
import { get } from "../../../api/client.ts";
import { LoadError, Loading } from "../../../ui/states.tsx";

export function Billing() {
  const [u, setU] = useState<AppUsage | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    void get<AppUsage>(`/api/app/usage?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`).then(setU, () => setFailed(true));
  };
  useEffect(load, []);
  if (failed) return <LoadError onRetry={load} />;
  if (!u) return <Loading />;
  const bar = (label: string, { used, limit }: { used: number; limit: number }) => {
    const left = Math.max(0, limit - used);
    return (
      <p>
        <b>{label}</b> {left} of {limit}
        <br />
        <meter min={0} max={Math.max(1, limit)} value={left} aria-label={`${label} left`} />
      </p>
    );
  };
  return (
    <div id="u-billing" className="ustack">
      {u.plan && (
        <p id="u-plan-name">
          <b>{u.plan.name}</b>, {u.plan.price} a month. Renews {u.plan.renews}.
        </p>
      )}
      <h3>Left this month</h3>
      {bar("Videos", u.videos)}
      {bar("Posts", u.posts)}
      <p className="small">You always see what a video or post uses before we make it.</p>
    </div>
  );
}
