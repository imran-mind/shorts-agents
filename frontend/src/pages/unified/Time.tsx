// E53 S53.2 (#212): "When should they go out?". The backend picks the times; here the user keeps or changes them.
import { useEffect, useState } from "react";
import type { AppAccount, AppPost, AppSettingsView, CloseTimes, IdeaSet, PlannedTime, PostPlatform, TimePlan, TimeWay } from "@contract";
import { get, post } from "../../api/client.ts";
import { navigate } from "../../app/router.ts";
import { dashboardPath } from "../../lib/paths.ts";
import { onDay, today } from "../../lib/timeplan.ts";
import { Button } from "../../ui/Button.tsx";
import { ChoiceCard } from "../../ui/parts.tsx";
import { LoadError, Loading } from "../../ui/states.tsx";
import { dayTimeText, dayText, timeText } from "../../lib/when.ts";
import { PLATFORMS, POST_TYPES } from "../../lib/status.ts";
import { forTime, POSTING, postingOf, posts as count, spreadNote } from "../../lib/timeplan.ts";

const zone = () => encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone);
const nameOf = (p: AppPost) => p.title || POST_TYPES[p.kind === "image" ? "photo" : p.kind === "short" ? "text" : p.kind];

export function Time({ set, onBack, onDone }: { set: IdeaSet; onBack: () => void; onDone: (ids: string[]) => void }) {
  const [all, setAll] = useState<AppPost[] | null>(null);
  const [clock, setClock] = useState<"12" | "24">("12");
  const [way, setWay] = useState<TimeWay | "pick">("daily");
  const [accounts, setAccounts] = useState<AppAccount[]>([]);
  const [close, setClose] = useState<CloseTimes["items"]>([]);
  const [plan, setPlan] = useState({ posting: "daily", time: set.time ?? "19:00" });
  const [items, setItems] = useState<PlannedTime[] | null>(null);
  const [spread, setSpread] = useState<PlannedTime[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState("");
  // S53.3: the day for "All in one day", other sets' drafts added to it, and the "+ Add a time" list.
  const [day, setDay] = useState(set.day && set.day > today() ? set.day : today());
  const [extra, setExtra] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [failed, setFailed] = useState(false);
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  const load = () => {
    setFailed(false);
    return Promise.all([get<{ items: AppPost[] }>("/api/app/posts"), get<AppSettingsView>("/api/app/settings"), get<{ accounts: AppAccount[] }>("/api/app/accounts")]).then(
      ([list, view, a]) => {
        setAccounts(a.accounts);
        setClock(view.settings.clock);
        setPlan({ posting: postingOf(view.settings.plan.days), time: set.time ?? view.settings.plan.time });
        setAll([...list.items].reverse());
        // A day that already has posts (we came back to add one): stay on it.
        if (set.day && onDay(list.items, set.day).length) setWay("day");
      },
      () => setFailed(true),
    );
  };
  useEffect(() => void load(), [set.id]);

  const mine = (all ?? []).filter((p) => p.setId === set.id);
  const { going: ready, making, unapproved } = forTime(mine);
  const going = [...ready, ...(way === "day" ? (all ?? []).filter((p) => extra.includes(p.id) && p.status === "draft") : [])];
  const connected = new Set(accounts.filter((a) => a.state === "connected" || a.state === "unchecked").map((a) => a.platform));
  // #214: a post with nowhere to go stays in Drafts; one with somewhere goes there only.
  // #209: "soon" platforms are posted by hand, after a reminder.
  const hand = new Set(accounts.filter((a) => a.state === "soon").map((a) => a.platform));
  const reach = (k: PostPlatform) => connected.has(k) || hand.has(k);
  const goable = going.filter((p) => p.platforms.some(reach));
  const blocked = going.filter((p) => !goable.includes(p));
  const missing = [...new Set(going.flatMap((p) => p.platforms))].filter((k) => !reach(k));
  const byHand = goable.some((p) => p.platforms.some((k) => hand.has(k)));
  const allByHand = goable.length > 0 && goable.every((p) => p.platforms.every((k) => !connected.has(k)));
  const timed = [...goable, ...making];
  const one = going.length + making.length === 1 && way !== "day";
  const planned = way === "day" ? onDay(all ?? [], day) : [];
  const waiting = (all ?? []).filter((p) => p.status === "draft" && p.setId && p.setId !== set.id && !p.held && !extra.includes(p.id) && (p.detail === "approved" || p.detail === "check"))
    // Newest first, the ones that only need Add before the ones to check.
    .reverse()
    .sort((a, b) => Number(b.detail === "approved") - Number(a.detail === "approved"))
    .slice(0, 3);
  const key = timed.map((p) => p.id).join();
  useEffect(() => {
    if (!key) return;
    let live = true;
    setItems(null);
    setOpen(null);
    const days = POSTING.find((p) => p.value === plan.posting)!.days;
    const ask = (w: TimeWay) => post<TimePlan>(`/api/app/plan?tz=${zone()}`, { way: w, ids: key.split(","), from: w === "day" ? day : set.day, ...(w === "daily" ? { days, time: plan.time } : {}) });
    Promise.all([ask(way === "pick" ? "daily" : way), ask("daily")]).then(
      ([mine, daily]) => live && (setItems(mine.items), setSpread(daily.items), setError("")),
      (e: unknown) => live && fail(e),
    );
    return () => void (live = false);
  }, [key, way, day, plan.posting, plan.time]);

  // One post on "Pick a time": the fields are open.
  const shown = way === "pick" ? (timed[0]?.id ?? null) : open;
  const times = JSON.stringify((items ?? []).filter((i) => timed.some((p) => p.id === i.id)));
  useEffect(() => {
    let live = true;
    if (times === "[]" || way === "now") return setClose([]);
    post<CloseTimes>(`/api/app/close?tz=${zone()}`, { items: JSON.parse(times) as PlannedTime[] }).then(
      (r) => live && setClose(r.items),
      () => live && setClose([]),
    );
    return () => void (live = false);
  }, [times, way]);

  if (!all) return failed ? <LoadError onRetry={() => void load()} /> : <Loading />;

  const change = (id: string, to: Partial<PlannedTime>) => setItems((list) => list!.map((i) => (i.id === id ? { ...i, ...to } : i)));
  const schedule = async () => {
    if (timed.length) await post(`/api/app/schedule?tz=${zone()}`, { now: way === "now", items: timed.map((p) => ({ version: p.version, ...items!.find((i) => i.id === p.id)! })) });
  };
  /** Do something; what it refuses is shown here. */
  const run = async (what: () => Promise<void>) => {
    setError("");
    try {
      await what();
    } catch (e) {
      fail(e);
    }
  };
  const send = () => run(async () => (await schedule(), onDone([...timed, ...blocked].map((p) => p.id))));
  // S53.3: schedule these first, then go to check that draft, or to make a new one for the same day.
  const after = () => ({ after: String(goable.length), on: day });
  const connectLink = () => dashboardPath("accounts", { from: `${location.pathname}${location.search}` });
  const checkIt = (p: AppPost) =>
    run(async () => {
      const other = await get<IdeaSet>(`/api/app/sets/one?id=${encodeURIComponent(p.setId!)}`);
      await post("/api/app/sets/update", { id: other.id, version: other.version, day });
      await schedule();
      navigate(dashboardPath("create", { set: other.id, step: other.mode === "write" ? "write" : "check", ...after() }));
    });
  const makeNew = () => run(async () => (await schedule(), navigate(dashboardPath("create", { day, ...after() }))));

  return (
    <div id="c-time">
      <h2>When should they go out?</h2>
      <p>{allByHand ? "We remind you at these times, and you post in two taps." : "We post them for you at these times."}</p>
      {byHand && <p className="small">Posting for you opens when each platform approves our app.</p>}
      {one ? (
        <div className="urowset">
          <ChoiceCard value="daily" label={set.day ? `On ${dayText(set.day)}` : "Next free day"} selected={way === "daily"} onSelect={() => setWay("daily")}>
            {spread[0] ? dayTimeText(spread[0].day, Object.values(spread[0].times)[0]!, clock) : ""}
          </ChoiceCard>
          <ChoiceCard value="pick" label="Pick a time" selected={way === "pick"} onSelect={() => setWay("pick")}>
            A day and time for each platform
          </ChoiceCard>
          <ChoiceCard value="now" label="Now" selected={way === "now"} onSelect={() => setWay("now")}>
            It goes out right away
          </ChoiceCard>
        </div>
      ) : (
        <div className="urowset">
          <ChoiceCard value="daily" label={plan.posting === "daily" ? "One a day" : "Spread out"} selected={way === "daily"} onSelect={() => setWay("daily")}>
            {spread.length ? spreadNote(spread, plan.time) : ""}
          </ChoiceCard>
          <ChoiceCard value="day" label="All in one day" selected={way === "day"} onSelect={() => setWay("day")}>
            You pick the day. We fill the times.
          </ChoiceCard>
          <ChoiceCard value="now" label="Now" selected={way === "now"} onSelect={() => setWay("now")}>
            All of them go out today
          </ChoiceCard>
        </div>
      )}
      {way === "daily" && !one && (
        <div className="urowset">
          <label className="udd">
            <span>I post</span>
            <select id="t-posting" value={plan.posting} onChange={(e) => setPlan({ ...plan, posting: e.target.value })}>
              {POSTING.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="udd">
            <span>At</span>
            <input type="time" id="t-at" value={plan.time} onChange={(e) => e.target.value && setPlan({ ...plan, time: e.target.value })} />
          </label>
        </div>
      )}
      {way === "day" && (
        <>
          <label className="udd">
            <span>Which day?</span>
            <input type="date" id="t-day" min={today()} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
          </label>
          <h3>
            {dayText(day)}, {count(timed.length + planned.length)}
          </h3>
          <h4>What should go out?</h4>
        </>
      )}
      {!timed.length && !planned.length && !blocked.length ? (
        <p>No draft is ready for a time.</p>
      ) : !items ? (
        !error && <Loading />
      ) : (
        way === "day" ? (
        <ul className="udraftlist" id="t-list">
          {[...planned.map((x) => ({ p: x.post, time: x.time, day, old: true })), ...timed.flatMap((p) => items.filter((i) => i.id === p.id).map((i) => ({ p, time: i.times[p.platforms[0]!]!, day: i.day, old: false })))]
            .sort((a, b) => `${a.day} ${a.time}`.localeCompare(`${b.day} ${b.time}`))
            .map(({ p, time, day: on, old }) => (
              <li key={p.id} data-post={p.id}>
                <b>{nameOf(p)}</b>{" "}
                {old ? (
                  <span className="small">{timeText(time, clock)} · Already planned</span>
                ) : open === p.id ? (
                  <>
                    <input type="time" aria-label={`Time for ${nameOf(p)}`} value={time} onChange={(e) => e.target.value && change(p.id, { times: Object.fromEntries(p.platforms.map((k) => [k, e.target.value])) })} />{" "}
                    <button type="button" onClick={() => setOpen(null)}>
                      OK
                    </button>
                  </>
                ) : (
                  <button type="button" className="ulink" onClick={() => setOpen(p.id)}>
                    {on === day ? timeText(time, clock) : dayTimeText(on, time, clock)}
                  </button>
                )}
                {p.detail === "making" && <p className="small">Being made. Goes out after you approve it.</p>}
              </li>
            ))}
        </ul>
        ) : (
        <ul className="udraftlist" id="t-list">
          {timed.map((p) => {
            const at = items.find((i) => i.id === p.id);
            if (!at) return null;
            const times = [...new Set(p.platforms.map((k) => at.times[k]!))];
            return (
              <li key={p.id} data-post={p.id}>
                <b>{nameOf(p)}</b>{" "}
                <span className="small">
                  {times.length === 1 ? dayTimeText(at.day, times[0]!, clock) : `${dayText(at.day)}, ${p.platforms.map((k) => `${PLATFORMS[k]} ${dayTimeText(at.day, at.times[k]!, clock).split(", ")[1]}`).join(", ")}`}
                </span>{" "}
                {way !== "now" && way !== "pick" && (
                  <button type="button" className="ulink" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>
                    Change
                  </button>
                )}
                {p.detail === "making" && <p className="small">Still being made. It keeps this time, and goes out only after you approve it.</p>}
                {shown === p.id && way !== "now" && (
                  <div className="urowset">
                    <label className="udd">
                      <span>Day</span>
                      <input type="date" value={at.day} onChange={(e) => e.target.value && change(p.id, { day: e.target.value })} />
                    </label>
                    {p.platforms.map((k: PostPlatform) => (
                      <label className="udd" key={k}>
                        <span>{PLATFORMS[k]}</span>
                        <input type="time" value={at.times[k] ?? ""} onChange={(e) => e.target.value && change(p.id, { times: { ...at.times, [k]: e.target.value } })} />
                      </label>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        )
      )}
      {way === "day" && (
        <>
          <button type="button" className="ulink" id="t-add" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            + Add a time
          </button>
          {adding && (
            <div id="t-waiting">
              {waiting.length > 0 && <h4>Waiting in Drafts</h4>}
              <ul className="udraftlist">
                {waiting.map((p) => (
                  <li key={p.id}>
                    <b>{nameOf(p)}</b>{" "}
                    {p.detail === "approved" ? (
                      <button type="button" onClick={() => (setExtra([...extra, p.id]), setAdding(false))}>
                        Add
                      </button>
                    ) : (
                      <Button action={() => checkIt(p)}>Check it</Button>
                    )}
                  </li>
                ))}
              </ul>
              <Button action={makeNew}>Make a new post</Button>
              {going.length > 0 && <p className="small">We schedule these {going.length} first.</p>}
            </div>
          )}
        </>
      )}
      {blocked.length > 0 && (
        <ul className="udraftlist" id="t-blocked">
          {blocked.map((p) => (
            <li key={p.id}>
              <b>{nameOf(p)}</b>
              <p className="small">
                {p.platforms.map((k) => PLATFORMS[k]).join(", ")} {p.platforms.length === 1 ? "is" : "are"} not connected, so this post cannot go out yet.
              </p>
            </li>
          ))}
        </ul>
      )}
      {missing.map((k) => {
        const part = goable.filter((p) => p.platforms.includes(k)).length;
        return (
          <p className="small" key={k} data-missing={k}>
            {part > 0 && `${PLATFORMS[k]} is not connected. ${count(part)} ${part === 1 ? "goes" : "go"} out on the other platforms only, until you connect it. `}
            <a href={connectLink()}>Connect {PLATFORMS[k]}</a>
          </p>
        );
      })}
      {close.map((x, n) => (
        <p className="unote" role="status" key={n}>
          {PLATFORMS[x.platform]} gets 2 posts less than 3 hours apart, at {timeText(x.first, clock)} and {timeText(x.second, clock)}. You can keep it, or move one so each post gets more time.
        </p>
      ))}
      {unapproved > 0 && (
        <p className="small">
          {unapproved} {unapproved === 1 ? "draft is" : "drafts are"} not approved yet. You can finish later from Posts.
        </p>
      )}
      {error && (
        <p className="small err" role="alert">
          {error}
        </p>
      )}
      <div className="uactions">
        {accounts.length > 0 && !connected.size && !hand.size ? (
          <Button main onClick={() => navigate(connectLink())}>
            Connect an account to schedule
          </Button>
        ) : (
          <Button main disabled={!goable.length || !items} action={send}>
            {allByHand ? `Set reminders for ${count(goable.length)}` : way === "now" ? `Post ${goable.length} now` : `Schedule ${count(goable.length)}`}
          </Button>
        )}
        <Button onClick={onBack}>Back to drafts</Button>
      </div>
    </div>
  );
}
