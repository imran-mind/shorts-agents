// E53 S53.2 (#212): "When should they go out?". The backend picks the times; here the user keeps or changes them.
import { useEffect, useState } from "react";
import type { AppPost, AppSettingsView, IdeaSet, PlannedTime, PostPlatform, TimePlan, TimeWay } from "@contract";
import { get, post } from "../../api/client.ts";
import { Button } from "../../ui/Button.tsx";
import { ChoiceCard } from "../../ui/parts.tsx";
import { LoadError, Loading } from "../../ui/states.tsx";
import { dayTimeText, dayText } from "../../lib/when.ts";
import { PLATFORMS, POST_TYPES } from "../../lib/status.ts";
import { forTime, POSTING, postingOf, posts as count, spreadNote } from "../../lib/timeplan.ts";

const zone = () => encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone);
const nameOf = (p: AppPost) => p.title || POST_TYPES[p.kind === "image" ? "photo" : p.kind === "short" ? "text" : p.kind];

export function Time({ set, onBack, onDone }: { set: IdeaSet; onBack: () => void; onDone: () => void }) {
  const [all, setAll] = useState<AppPost[] | null>(null);
  const [clock, setClock] = useState<"12" | "24">("12");
  const [way, setWay] = useState<TimeWay>("daily");
  const [plan, setPlan] = useState({ posting: "daily", time: set.time ?? "19:00" });
  const [items, setItems] = useState<PlannedTime[] | null>(null);
  const [spread, setSpread] = useState<PlannedTime[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false);
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  const load = () => {
    setFailed(false);
    return Promise.all([get<{ items: AppPost[] }>("/api/app/posts"), get<AppSettingsView>("/api/app/settings")]).then(
      ([list, view]) => {
        setClock(view.settings.clock);
        setPlan({ posting: postingOf(view.settings.plan.days), time: set.time ?? view.settings.plan.time });
        setAll(list.items.filter((p) => p.setId === set.id).reverse());
      },
      () => setFailed(true),
    );
  };
  useEffect(() => void load(), [set.id]);

  const { going, making, unapproved } = forTime(all ?? []);
  const timed = [...going, ...making];
  const key = timed.map((p) => p.id).join();
  useEffect(() => {
    if (!key) return;
    let live = true;
    setItems(null);
    setOpen(null);
    const days = POSTING.find((p) => p.value === plan.posting)!.days;
    const ask = (w: TimeWay) => post<TimePlan>(`/api/app/plan?tz=${zone()}`, { way: w, ids: key.split(","), from: set.day, ...(w === "daily" ? { days, time: plan.time } : {}) });
    Promise.all([ask(way), ask("daily")]).then(
      ([mine, daily]) => live && (setItems(mine.items), setSpread(daily.items), setError("")),
      (e: unknown) => live && fail(e),
    );
    return () => void (live = false);
  }, [key, way, plan.posting, plan.time]);

  if (!all) return failed ? <LoadError onRetry={() => void load()} /> : <Loading />;

  const change = (id: string, to: Partial<PlannedTime>) => setItems((list) => list!.map((i) => (i.id === id ? { ...i, ...to } : i)));
  const send = async () => {
    setError("");
    try {
      await post(`/api/app/schedule?tz=${zone()}`, { now: way === "now", items: timed.map((p) => ({ version: p.version, ...items!.find((i) => i.id === p.id)! })) });
      onDone();
    } catch (e) {
      fail(e);
    }
  };

  return (
    <div id="c-time">
      <h2>When should they go out?</h2>
      <p>We post them for you at these times.</p>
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
      {way === "daily" && (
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
      {!timed.length ? (
        <p>No draft is ready for a time.</p>
      ) : !items ? (
        !error && <Loading />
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
                {way !== "now" && (
                  <button type="button" className="ulink" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>
                    Change
                  </button>
                )}
                {p.detail === "making" && <p className="small">Still being made. It keeps this time, and goes out only after you approve it.</p>}
                {open === p.id && way !== "now" && (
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
      )}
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
        <Button main disabled={!going.length || !items} action={send}>
          Schedule {count(going.length)}
        </Button>
        <Button onClick={onBack}>Back to drafts</Button>
      </div>
    </div>
  );
}
