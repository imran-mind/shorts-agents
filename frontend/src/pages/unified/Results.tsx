// E57 S57.2 (#237): what is working. The period and the platform are in the address.
import { useEffect, useState } from "react";
import type { AppAccount, AppPost, PostPlatform } from "@contract";
import { get } from "../../api/client.ts";
import { dashboardPath } from "../../lib/paths.ts";
import { best, compared, METRICS, noNumbers, periods, tip, totals, type Period } from "../../lib/results.ts";
import { PLATFORMS } from "../../lib/status.ts";
import { today } from "../../lib/timeplan.ts";
import { LoadError, Loading } from "../../ui/states.tsx";
import type { PageProps } from "../index.ts";

const PERIODS: [Period, string][] = [["7", "7 days"], ["30", "30 days"], ["all", "All time"]];
const ALL: PostPlatform[] = ["youtube", "instagram", "linkedin", "x"];
const say = (n: number | null) => (n === null ? "Not available" : n.toLocaleString("en"));

export function Results({ params }: PageProps) {
  const period = PERIODS.find(([p]) => p === params.get("period"))?.[0] ?? "30";
  const only = ALL.find((p) => p === params.get("platform"));
  const [posts, setPosts] = useState<AppPost[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [accounts, setAccounts] = useState<AppAccount[]>([]);
  const load = () => {
    setFailed(false);
    void get<{ items: AppPost[] }>("/api/app/posts").then((r) => setPosts(r.items), () => setFailed(true));
  };
  useEffect(load, []);
  useEffect(() => void get<{ accounts: AppAccount[] }>("/api/app/accounts").then((r) => setAccounts(r.accounts), () => undefined), []);
  if (failed) return <LoadError onRetry={load} />;
  if (!posts) return <Loading />;

  const at = (change: { period?: Period; platform?: PostPlatform | null }) => {
    const p = change.period ?? period;
    const k = change.platform === undefined ? only : change.platform;
    return dashboardPath("results", { ...(p !== "30" ? { period: p } : {}), ...(k ? { platform: k } : {}) });
  };
  const { now, before } = periods(posts, period, today());
  const mine = totals(now, only);
  const old = before && totals(before, only);
  // #238: nothing to show: say why, and what to do.
  const account = only && accounts.find((a) => a.platform === only);
  const unlinked = !!account && account.state !== "connected" && account.state !== "unchecked";
  const empty = noNumbers(posts, today(), only);
  const advice = tip(now, period, only);
  return (
    <section className="page band" data-page="results" id="u-results">
      <h1>What is working{only ? ` on ${PLATFORMS[only]}` : ""}</h1>
      <nav aria-label="Platform" className="utabs">
        <a href={at({ platform: null })} aria-current={only ? undefined : "page"}>
          All platforms
        </a>
        {ALL.map((k) => (
          <a key={k} href={at({ platform: k })} aria-current={k === only ? "page" : undefined}>
            {PLATFORMS[k]}
          </a>
        ))}
      </nav>
      {unlinked ? (
        <>
          <p>{PLATFORMS[only!]} is not connected. Connect it to see its numbers here.</p>
          <a className="btn" href={dashboardPath("accounts", { from: at({}) })}>
            Connect {PLATFORMS[only!]}
          </a>
        </>
      ) : empty ? (
        <>
          <h2>Your numbers come here</h2>
          <p>No numbers yet. They show here one day after your first post.</p>
          <a className="btn" href={dashboardPath("create")}>
            Make a post
          </a>
        </>
      ) : (
        <>
      <nav aria-label="Period" className="utabs">
        {PERIODS.map(([p, label]) => (
          <a key={p} href={at({ period: p })} aria-current={p === period ? "page" : undefined}>
            {label}
          </a>
        ))}
      </nav>
      {before && <p className="small">Last {period} days, compared with the {period} days before</p>}
      <dl className="unumbers ufour">
        {([["posts", "Posts"], ...METRICS] as const).map(([k, label]) => (
          <div key={k} data-metric={k}>
            <dt>{label}</dt>
            <dd>
              <b>{say(mine[k])}</b> {old && <span className="small">{compared(mine[k], old[k])}</span>}
            </dd>
          </div>
        ))}
      </dl>
      {advice && (
        <div className="unote" id="u-tip">
          <p>{advice.text}</p>
          <a className="btn" href={dashboardPath("create", advice.pick)}>
            Make it now
          </a>
        </div>
      )}
      {!only && (
        <>
          <h2>Views by platform</h2>
          <p className="small">A post on two platforms counts in both.</p>
          <ul className="ulines ubars">
            {ALL.map((k) => {
              const t = totals(now, k);
              const most = Math.max(1, ...ALL.map((p) => totals(now, p).views ?? 0));
              return (
                <li key={k}>
                  <a href={at({ platform: k })}>{PLATFORMS[k]}</a>
                  <meter min={0} max={most} value={t.views ?? 0} aria-label={`${PLATFORMS[k]} views`} />
                  <span className="small">
                    {say(t.views)} views · {t.posts} {t.posts === 1 ? "post" : "posts"} · {say(t.likes)} likes · {say(t.comments)} comments
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {best(now, only).length > 0 && (
        <>
          <h2>Your best posts</h2>
          <ol className="ulines">
            {best(now, only).map((p) => (
              <li key={p.id}>
                <a href={dashboardPath("posts", { post: p.id })}>
                  <b>{p.title || "Post"}</b>
                </a>
                <span className="small">
                  {p.deliveries
                    .filter((d) => d.views !== undefined && (!only || d.platform === only))
                    .map((d) => `${PLATFORMS[d.platform]} ${say(d.views!)} views`)
                    .join(" · ")}
                </span>
                <a href={dashboardPath("create", { idea: `More like ${p.title || "this post"}` })}>Make more like this</a>
              </li>
            ))}
          </ol>
        </>
      )}
        </>
      )}
    </section>
  );
}
