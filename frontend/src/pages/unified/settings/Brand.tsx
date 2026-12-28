// E58 S58.2 (#242): My brand. Every new video and post is written with it.
import { LoadError, Loading } from "../../../ui/states.tsx";
import { AddedFiles } from "./AddedFiles.tsx";
import { SaveBar } from "./SaveBar.tsx";
import { useSettings } from "./useSettings.ts";

const WORDS = ["Friendly", "Simple", "Short", "Funny", "Warm", "Confident", "Expert", "Inspiring", "Calm", "Bold", "Serious", "Like a story"];
const MOST = 5;

export function Brand() {
  const f = useSettings("brand", (s) => ({ postLanguage: s.postLanguage, topics: s.topics.join(", "), audience: s.audience, tone: s.tone }));
  if (f.failed) return <LoadError onRetry={f.load} />;
  if (!f.view || !f.value) return <Loading />;
  const v = f.value;
  return (
    <>
    <form
      id="u-brand"
      className="ustack"
      onSubmit={(e) => {
        e.preventDefault();
        void f.save({ ...v, topics: v.topics.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 10) });
      }}
    >
      <p>Every video and post uses this, so it sounds like you.</p>
      <label>
        <span>Write my posts in</span>
        <select value={v.postLanguage} onChange={(e) => f.edit({ postLanguage: e.target.value })}>
          {f.view.languages.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </select>
        <span className="small">You can change it for one post any time</span>
      </label>
      <label>
        <span>What do you teach?</span>
        <input value={v.topics} maxLength={600} onChange={(e) => f.edit({ topics: e.target.value })} />
        <span className="small">Your topics, in your own words</span>
      </label>
      <label>
        <span>Who is it for?</span>
        <input value={v.audience} maxLength={200} onChange={(e) => f.edit({ audience: e.target.value })} />
        <span className="small">The people you want to reach</span>
      </label>
      <fieldset>
        <legend>How should it sound?</legend>
        <ul className="uchips">
          {v.tone.map((w) => (
            <li key={w}>
              <button type="button" aria-label={`Remove ${w}`} onClick={() => f.edit({ tone: v.tone.filter((x) => x !== w) })}>
                {w} <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
        {v.tone.length >= MOST ? (
          <p className="small">5 of 5 words. Remove one to add another</p>
        ) : (
          <label>
            <span>Add a word</span>
            <select value="" onChange={(e) => e.target.value && f.edit({ tone: [...v.tone, e.target.value] })}>
              <option value="">Pick up to 5 words</option>
              {WORDS.filter((w) => !v.tone.includes(w)).map((w) => (
                <option key={w}>{w}</option>
              ))}
            </select>
          </label>
        )}
      </fieldset>
      <SaveBar changed={f.changed} said={f.said} onUndo={f.undo} />
    </form>
      <AddedFiles onAccept={(s) => f.edit({ topics: s.topics.join(", "), audience: s.audience })} />
    </>
  );
}
