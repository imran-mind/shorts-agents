// E52 S52.1–S52.3 (#203–#205): connect once; we post for you after you approve. No token ever comes to the browser.
import { useEffect, useState } from "react";
import type { AppAccount } from "@contract";
import { API, get, post } from "../../api/client.ts";
import { PLATFORMS } from "../../lib/status.ts";
import { Button } from "../../ui/Button.tsx";
import { Loading, LoadError } from "../../ui/states.tsx";

const WHAT = { youtube: "Videos and Shorts", instagram: "Reels, photos and carousels", linkedin: "Posts, photos, PDFs and videos", x: "Short posts and pictures" } as const;
const CONNECT: Record<AppAccount["platform"], string> = { youtube: "/api/youtube", instagram: "/api/instagram", linkedin: "/api/linkedin-account", x: "/api/x" };

export function Accounts() {
  const [rows, setRows] = useState<AppAccount[] | null>(null);
  const [failed, setFailed] = useState("");
  const [asking, setAsking] = useState<AppAccount["platform"] | null>(null);
  const [leaving, setLeaving] = useState<AppAccount["platform"] | null>(null);
  const params = new URLSearchParams(location.search);
  const from = params.get("from") ?? "/dashboard/accounts";
  const [connected, not] = [params.get("connected"), params.get("notconnected")] as (keyof typeof PLATFORMS | null)[];
  const load = () =>
    get<{ accounts: AppAccount[] }>("/api/app/accounts").then(
      (r) => setRows(r.accounts),
      (e: unknown) => setFailed(e instanceof Error ? e.message : String(e)),
    );
  useEffect(() => void load(), []);
  const go = (p: AppAccount["platform"]) => location.assign(`${API}${CONNECT[p]}/connect?from=${encodeURIComponent(from)}`);
  const disconnect = async (p: AppAccount["platform"]) => {
    setFailed("");
    try {
      await post(`${CONNECT[p]}/disconnect`, {});
      await load();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <section className="page band" data-page="accounts" id="u-accounts">
      <h1>Accounts</h1>
      <p>Connect once. We post for you after you approve.</p>
      {connected && PLATFORMS[connected] && <p role="status">{PLATFORMS[connected]} is connected.</p>}
      {not && PLATFORMS[not] && <p role="status">{PLATFORMS[not]} was not connected. Nothing changed. You can try again.</p>}
      {rows?.some((r) => r.state === "soon") && <p className="small">You can make posts for all four now. When a platform opens, connect it and we post for you.</p>}
      {!rows ? (
        failed ? (
          <LoadError onRetry={() => void load()} />
        ) : (
          <Loading />
        )
      ) : (
        <ul className="uaccounts">
          {rows.map((r) => (
            <li key={r.platform} data-platform={r.platform}>
              <div>
                <b>{PLATFORMS[r.platform]}</b>
                <span className="small">{r.account ?? WHAT[r.platform]}</span>
                {r.note && <span className="small">{r.note}</span>}
              </div>
              {r.state === "connected" || r.state === "unchecked" ? (
                <details>
                  <summary>Connected</summary>
                  <Button onClick={() => setLeaving(r.platform)}>Disconnect</Button>
                </details>
              ) : r.state !== "soon" ? (
                <Button onClick={() => setAsking(r.platform)}>{r.state === "again" ? `Connect ${PLATFORMS[r.platform]} again` : r.state === "personal" ? "Try again" : "Connect"}</Button>
              ) : null}
              {leaving === r.platform && (
                <div className="uask" role="dialog" aria-label={`Disconnect ${PLATFORMS[r.platform]}`}>
                  <p>
                    <b>Disconnect {PLATFORMS[r.platform]}?</b> We stop posting there.{r.waiting > 0 && ` ${r.waiting} ${r.waiting === 1 ? "post" : "posts"} for it will move to Drafts.`} You can connect it again any time.
                  </p>
                  <Button className="udanger" action={() => disconnect(r.platform).then(() => setLeaving(null))}>
                    Disconnect
                  </Button>
                  <Button onClick={() => setLeaving(null)}>Keep it</Button>
                </div>
              )}
              {asking === r.platform && (
                <div className="uask" role="dialog" aria-label={`Connect ${PLATFORMS[r.platform]}`}>
                  <p>
                    <b>Connect {PLATFORMS[r.platform]}.</b> We open {PLATFORMS[r.platform]} so you can sign in there. We never see your password, and nothing is posted until you approve it.
                  </p>
                  <Button main onClick={() => go(r.platform)}>
                    Continue to {PLATFORMS[r.platform]}
                  </Button>
                  <Button onClick={() => setAsking(null)}>Not now</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {rows && failed && (
        <p className="small err" role="alert">
          {failed}
        </p>
      )}
      <p className="small">Connect accounts you already use. Platforms trust them more than brand new ones.</p>
    </section>
  );
}
