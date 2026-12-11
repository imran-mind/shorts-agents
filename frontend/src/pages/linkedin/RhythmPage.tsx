// E36 (S36.4, issue #56): "What kind of posts do you want?": post types, the posting rhythm and how to be told a draft
// is ready. Setup step 3, and Post types & rhythm in the LinkedIn menu.
import { useEffect, useState } from "react";
import type { LinkedInProfile, LiPostType, LiRhythm } from "@contract";
import { ApiFailure, get, post } from "../../api/client.ts";
import { go } from "../../app/router.ts";
import { DAYS, POST_TYPES, rhythmLine } from "../../lib/linkedin.ts";
import { Button } from "../../ui/Button.tsx";
import type { PageProps } from "../index.ts";
import { Steps } from "./Steps.tsx";

const REMIND = [
  ["evening", "Again at 6:00 PM the same day"],
  ["morning", "Next morning"],
  ["never", "Don't remind me again"],
] as const;

function RhythmForm({ start, setup }: { start: LinkedInProfile; setup: boolean }) {
  const [types, setTypes] = useState<LiPostType[]>(start.postTypes);
  const [r, setR] = useState<LiRhythm>(start.rhythm);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const toggleType = (t: LiPostType) => setTypes((xs) => (xs.includes(t) ? xs.filter((x) => x !== t) : [...xs, t]));
  const toggleDay = (d: number) => setR((x) => ({ ...x, days: x.days.includes(d) ? x.days.filter((y) => y !== d) : [...x.days, d].sort() }));
  const save = async () => {
    setMsg(null);
    try {
      await post<LinkedInProfile>("/api/linkedin/settings", { postTypes: types, rhythm: r });
      if (setup) go("li-calendar");
      else setMsg({ text: "Saved", bad: false });
    } catch (e) {
      setMsg({ text: e instanceof ApiFailure || e instanceof Error ? e.message : String(e), bad: true });
    }
  };
  return (
    <>
      <div className="litypes" id="li-types" role="group" aria-label="Post types">
        {POST_TYPES.map(([id, name, desc]) => (
          <label key={id} className="litype" data-type={id}>
            <input type="checkbox" checked={types.includes(id)} onChange={() => toggleType(id)} />
            <b>{name}</b>
            <span>{desc}</span>
          </label>
        ))}
      </div>
      <div className="licard lirhythm">
        <h2>Your posting rhythm</h2>
        <fieldset className="seg" id="li-days">
          <legend>Days to post</legend>
          {DAYS.map((d, i) => (
            <label key={d}>
              <input type="checkbox" checked={r.days.includes(i)} onChange={() => toggleDay(i)} />
              {d}
            </label>
          ))}
        </fieldset>
        <p className="small" id="li-daycount">{rhythmLine(r.days.length)}</p>
        <div className="fgrid">
          <label>
            Have the draft ready by (the day before)
            <input id="li-draftby" type="time" value={r.draftBy} onChange={(e) => setR((x) => ({ ...x, draftBy: e.target.value || x.draftBy }))} />
          </label>
          <label>
            Ask me for today's thought at
            <span className="liask">
              <input id="li-askat" type="time" value={r.askAt ?? ""} disabled={r.askAt === null} onChange={(e) => setR((x) => ({ ...x, askAt: e.target.value || null }))} />
              <span>
                <input id="li-ask-on" type="checkbox" checked={r.askAt !== null} onChange={(e) => setR((x) => ({ ...x, askAt: e.target.checked ? "09:00" : null }))} /> Ask me
              </span>
            </span>
          </label>
        </div>
        <fieldset className="seg" id="li-remind">
          <legend>Not approved yet? Remind me</legend>
          {REMIND.map(([id, name]) => (
            <label key={id}>
              <input type="radio" name="li-remind" checked={r.remind === id} onChange={() => setR((x) => ({ ...x, remind: id }))} />
              {name}
            </label>
          ))}
        </fieldset>
        <fieldset className="seg" id="li-notify">
          <legend>When a draft is ready for my approval, tell me by</legend>
          <label>
            <input type="checkbox" checked={r.notify.email} onChange={(e) => setR((x) => ({ ...x, notify: { ...x.notify, email: e.target.checked } }))} /> Email
          </label>
          <label>
            <input type="checkbox" checked={r.notify.telegram} onChange={(e) => setR((x) => ({ ...x, notify: { ...x.notify, telegram: e.target.checked } }))} /> Telegram
          </label>
        </fieldset>
        <p className="small lifoot">No input that day? The AI picks the next idea from your calendar or your content pillars. It still waits for your approval.</p>
      </div>
      {msg && (
        <p className={`small${msg.bad ? " err" : ""}`} id="li-msg" role="status">
          {msg.text}
        </p>
      )}
      <div className="bar">
        {setup && (
          <a className="btnlink" href="/dashboard/li-profile?setup=1">
            Back
          </a>
        )}
        <Button main id="li-save" action={save} disabled={types.length === 0 || r.days.length === 0}>
          {setup ? "Plan my first week →" : "Save"}
        </Button>
      </div>
    </>
  );
}

export function RhythmPage({ params }: PageProps) {
  const [p, setP] = useState<LinkedInProfile | null>(null);
  useEffect(() => void get<LinkedInProfile>("/api/linkedin/profile").then(setP, () => undefined), []);
  const setup = params.get("setup") === "1" || (p !== null && p.step !== "done");
  return (
    <section className="page band" data-page="li-rhythm">
      {setup && <Steps at="types" />}
      <h1>What kind of posts do you want?</h1>
      <p className="lisub">Pick all that fit. The AI mixes them across the week, and you can change the type of any single post on the calendar.</p>
      {p && p.source === null && (
        <p className="dempty">
          Set up your profile first: <a href="/dashboard/li-setup">upload your LinkedIn PDF</a>.
        </p>
      )}
      {p && p.source !== null && <RhythmForm start={p} setup={setup} />}
    </section>
  );
}
