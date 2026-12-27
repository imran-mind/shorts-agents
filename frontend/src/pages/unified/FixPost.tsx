// E55 S55.4 (#228): a failed post: why, the one thing to do, then "Post it now" for only what failed.
import type { AppAccount, AppPost } from "@contract";
import { useEffect, useState } from "react";
import { get, post as send } from "../../api/client.ts";
import { dashboardPath } from "../../lib/paths.ts";
import { PLATFORMS, type PlatformId } from "../../lib/status.ts";
import { Button } from "../../ui/Button.tsx";

const list = (names: string[]) => names.join(", ").replace(/, ([^,]+)$/, " and $1");

export function FixPost({ post: p, onChange, onError }: { post: AppPost; onChange: (next: AppPost) => void; onError: (message: string) => void }) {
  const came = new URLSearchParams(location.search).get("connected") as PlatformId | null;
  const [connected, setConnected] = useState<string[]>([]);
  useEffect(() => {
    void get<{ accounts: AppAccount[] }>("/api/app/accounts").then((r) => setConnected(r.accounts.filter((a) => a.state === "connected").map((a) => a.platform)), () => undefined);
  }, []);
  const failed = p.deliveries.filter((d) => d.state === "failed" || (d.state !== "posted" && d.reason));
  const names = list(failed.map((d) => PLATFORMS[d.platform]));
  const has = p.deliveries.filter((d) => d.state === "posted").map((d) => PLATFORMS[d.platform]);
  // A sign-in that ended has to be done again first.
  const signIn = failed.filter((d) => d.action === "connect" && d.platform !== came);
  const ready = signIn.every((d) => connected.includes(d.platform));
  const retry = async () => {
    onError("");
    try {
      onChange(await send<AppPost>("/api/app/posts/retry", { id: p.id, version: p.version }));
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div id="u-fix">
      <h2>Failed on {names}</h2>
      {failed.map((d) => (
        <p key={d.platform}>
          {failed.length > 1 ? `${PLATFORMS[d.platform]}: ` : ""}
          {d.reason ?? "It did not go out"}
        </p>
      ))}
      {came && failed.some((d) => d.platform === came) && <p role="status">{PLATFORMS[came]} is connected again</p>}
      {signIn.map((d) => (
        <p key={d.platform}>
          <a className="ulinkbtn" href={dashboardPath("accounts", { from: dashboardPath("posts", { post: p.id }) })}>
            Connect {PLATFORMS[d.platform]} again
          </a>
        </p>
      ))}
      {ready && (
        <>
          <p className="small">{has.length ? `We post only to ${names}. ${list(has)} already ${has.length === 1 ? "has" : "have"} it, so nothing goes out twice.` : "It goes out once, right away."}</p>
          <Button main action={retry}>
            {failed.some((d) => d.action === "check") ? "I checked, post it now" : "Post it now"}
          </Button>
        </>
      )}
    </div>
  );
}
