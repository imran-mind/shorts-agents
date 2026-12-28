// E58 S58.7 (#247): name, app language, time zone, clock, usual posting times.
import type { AppSettings } from "@contract";
import { useAuth } from "../../../app/Auth.tsx";
import { APP_LANGUAGES } from "../../../lib/i18n/index.ts";
import { Button } from "../../../ui/Button.tsx";
import { LoadError, Loading } from "../../../ui/states.tsx";
import { YourData } from "./YourData.tsx";
import { SaveBar } from "./SaveBar.tsx";
import { useSettings } from "./useSettings.ts";

const ZONES: [string, string][] = [
  ["America/Los_Angeles", "Los Angeles"], ["America/Denver", "Denver"], ["America/Chicago", "Chicago"], ["America/New_York", "New York"], ["America/Sao_Paulo", "São Paulo"], ["UTC", "UTC"],
  ["Europe/London", "London"], ["Africa/Lagos", "Lagos"], ["Europe/Paris", "Paris, Berlin, Madrid"], ["Africa/Cairo", "Cairo"], ["Europe/Istanbul", "Istanbul, Riyadh, Nairobi"], ["Asia/Dubai", "Dubai"],
  ["Asia/Kolkata", "India"], ["Asia/Jakarta", "Jakarta, Bangkok"], ["Asia/Singapore", "Singapore, Manila"], ["Asia/Tokyo", "Tokyo, Seoul"], ["Australia/Sydney", "Sydney"], ["Pacific/Auckland", "Auckland"],
];
/** "GMT+5:30" today, so summer time is right. */
const offset = (zone: string) => new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "shortOffset" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? "";

type Fields = Pick<AppSettings, "name" | "appLanguage" | "timeZone" | "clock" | "usualTimes">;

export function Profile() {
  const { me, logout } = useAuth();
  const f = useSettings<Fields>("profile", (s) => ({ name: s.name, appLanguage: s.appLanguage, timeZone: s.timeZone, clock: s.clock, usualTimes: s.usualTimes }));
  if (f.failed) return <LoadError onRetry={f.load} />;
  if (!f.view || !f.value) return <Loading />;
  const v = f.value;
  return (
    <>
    <form
      id="u-profile"
      className="ustack"
      onSubmit={(e) => {
        e.preventDefault();
        void f.save(v).then(() => dispatchEvent(new Event("settings-changed")));
      }}
    >
      <label>
        <span>App language</span>
        <select value={v.appLanguage} onChange={(e) => f.edit({ appLanguage: e.target.value })}>
          {APP_LANGUAGES.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
        <span className="small">Menus and buttons. Your posts keep their own language</span>
      </label>
      <label>
        <span>Name</span>
        <input value={v.name} maxLength={80} onChange={(e) => f.edit({ name: e.target.value })} />
        <span className="small">Shown on drafts</span>
      </label>
      <label>
        <span>Time zone</span>
        <select value={v.timeZone} onChange={(e) => f.edit({ timeZone: e.target.value })}>
          <option value="auto">Automatic</option>
          {ZONES.map(([zone, city]) => (
            <option key={zone} value={zone}>
              {city} ({offset(zone)})
            </option>
          ))}
          {v.timeZone !== "auto" && !ZONES.some(([z]) => z === v.timeZone) && <option value={v.timeZone}>{v.timeZone}</option>}
        </select>
        <span className="small">Scheduled posts keep the same moment and show the new local time.</span>
      </label>
      <label>
        <span>Clock</span>
        <select value={v.clock} onChange={(e) => f.edit({ clock: e.target.value as Fields["clock"] })}>
          <option value="12">7:00 PM</option>
          <option value="24">19:00</option>
        </select>
        <span className="small">How times look in the app</span>
      </label>
      <fieldset>
        <legend>My usual posting times</legend>
        <p className="small">We use these when you put several posts on one day</p>
        {v.usualTimes.map((t, n) => (
          <div className="urowset" key={n}>
            <input type="time" aria-label={`Time ${n + 1}`} value={t} required onChange={(e) => f.edit({ usualTimes: v.usualTimes.map((x, i) => (i === n ? e.target.value : x)) })} />
            {v.usualTimes.length > 1 && (
              <button type="button" aria-label={`Remove time ${n + 1}`} onClick={() => f.edit({ usualTimes: v.usualTimes.filter((_, i) => i !== n) })}>
                Remove
              </button>
            )}
          </div>
        ))}
        {v.usualTimes.length < 6 && (
          <button type="button" onClick={() => f.edit({ usualTimes: [...v.usualTimes, "12:00"] })}>
            Add a time
          </button>
        )}
      </fieldset>
      <SaveBar changed={f.changed} said={f.said} onUndo={f.undo} />
      {me.email && (
        <p>
          Signed in with Google: {me.email}{" "}
          <Button id="u-signout" action={logout}>
            Sign out
          </Button>
        </p>
      )}
    </form>
      <YourData />
    </>
  );
}
