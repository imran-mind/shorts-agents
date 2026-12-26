// E45 S45.4 (#158): Create's step bar and saving: every change goes to the idea set, one set per flow. Each step's
// screen is a stand-in until its own story.
import { useEffect, useRef, useState } from "react";
import type { AppSettingsView, IdeaMode, IdeaSet } from "@contract";
import { firstIdeas } from "../../lib/firstIdeas.ts";
import { ApiFailure, get, post } from "../../api/client.ts";
import { dashboardPath } from "../../lib/paths.ts";
import { canPress, STEPS, stepFrom, stepsFor, type StepId } from "../../lib/steps.ts";
import { navigate } from "../../app/router.ts";
import { LoadError, Loading, NotFound } from "../../ui/states.tsx";
import { ChoiceCard } from "../../ui/parts.tsx";
import { dayText, dayTimeText } from "../../lib/when.ts";
import type { PageProps } from "../index.ts";

const MODES: { value: IdeaMode; label: string; note: string }[] = [
  { value: "week", label: "A week of posts", note: "One idea, 5 drafts for 5 days" },
  { value: "video", label: "One video", note: "A short video, using the length from your settings" },
  { value: "one", label: "One post", note: "You pick the type and platform" },
];
const SAVE_AFTER = 600;

export function CreateFlow({ params }: PageProps) {
  const id = params.get("set");
  const [set, setSet] = useState<IdeaSet | null>(null);
  const [problem, setProblem] = useState<"load" | "missing" | null>(null);
  const [idea, setIdea] = useState("");
  const [mode, setMode] = useState<IdeaMode>("week");
  // S46.4: ideas only while the user has no set at all.
  const [starter, setStarter] = useState<ReturnType<typeof firstIdeas> | null>(null);
  useEffect(() => {
    let live = true;
    if (id) return setStarter(null);
    Promise.all([get<{ items: IdeaSet[] }>("/api/app/sets"), get<AppSettingsView>("/api/app/settings")]).then(
      ([sets, view]) => live && setStarter(sets.items.length ? null : firstIdeas(view.settings.topics[0] ?? "")),
      () => undefined, // no ideas is fine
    );
    return () => void (live = false);
  }, [id]);
  const [saved, setSaved] = useState<"" | "saving" | "saved" | "failed" | "stale">("");
  // The newest words and the server's copy, outside render: saves run one at a time.
  // The day picked in the calendar (?day=…&time=…), or the set's own.
  const [when, setWhen] = useState<{ day: string | null; time: string | null }>(() => ({ day: params.get("day"), time: params.get("time") }));
  const draft = useRef({ idea: "", mode: "week" as IdeaMode, ...when });
  const server = useRef<IdeaSet | null>(null);
  const queue = useRef(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const take = (s: IdeaSet) => {
    server.current = s;
    draft.current = { idea: s.idea, mode: s.mode, day: s.day ?? null, time: s.time ?? null };
    setWhen({ day: s.day ?? null, time: s.time ?? null });
    setSet(s);
    setIdea(s.idea);
    setMode(s.mode);
  };
  const load = async () => {
    setProblem(null);
    try {
      take(await get<IdeaSet>(`/api/app/sets/one?id=${encodeURIComponent(id!)}`));
    } catch (e) {
      setProblem(e instanceof ApiFailure && e.status === 404 ? "missing" : "load");
    }
  };
  useEffect(() => {
    if (id && server.current?.id !== id) void load();
    // Back or Forward to the bare address: a clean screen.
    if (!id && server.current) {
      server.current = null;
      draft.current = { idea: "", mode: "week", day: null, time: null };
      setWhen({ day: null, time: null });
      setSet(null);
      setIdea("");
      setMode("week");
      setSaved("");
    }
  }, [id]);

  const save = () => {
    clearTimeout(timer.current);
    queue.current = queue.current.then(async () => {
      const { idea: words, mode: m, day, time } = draft.current;
      const had = server.current;
      if ((!words.trim() && !had?.sources.length) || (had && had.idea === words.trim() && had.mode === m && (had.day ?? null) === day)) return;
      setSaved("saving");
      try {
        const s = had ? await post<IdeaSet>("/api/app/sets/update", { id: had.id, version: had.version, idea: words, mode: m, day, time }) : await post<IdeaSet>("/api/app/sets", { idea: words, mode: m, day, time });
        server.current = s;
        setSet(s);
        setSaved("saved");
        if (!had) navigate(dashboardPath("create", { set: s.id, step: "share" }), true);
      } catch (e) {
        setSaved(e instanceof ApiFailure && e.status === 409 ? "stale" : "failed");
      }
    });
    return queue.current;
  };
  const edit = (change: { idea?: string; mode?: IdeaMode }) => {
    Object.assign(draft.current, change);
    if (change.idea !== undefined) setIdea(change.idea);
    if (change.mode !== undefined) setMode(change.mode);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), SAVE_AFTER);
  };
  // Leaving the screen saves what is still waiting.
  useEffect(() => () => void save(), []);

  if (problem === "missing") return <NotFound />;
  if (problem === "load") return <section className="page band"><LoadError onRetry={load} /></section>;
  if (id && !set) return <section className="page band"><Loading /></section>;

  const steps = stepsFor(mode, set?.kinds ?? []);
  const step = stepFrom(steps, id ? params.get("step") : null);
  const to = (s: StepId) => navigate(dashboardPath("create", { set: server.current!.id, step: s }));
  const forward = async () => {
    await save();
    // "Write it myself" may have changed the path, so ask again which step comes next.
    const path = stepsFor(draft.current.mode, server.current?.kinds ?? []);
    if (server.current && server.current.idea === draft.current.idea.trim()) to(path[path.indexOf(step) + 1]!);
  };
  const removeDay = () => {
    Object.assign(draft.current, { day: null, time: null });
    setWhen({ day: null, time: null });
    void save();
  };
  const ready = !!idea.trim() || !!set?.sources.length;

  return (
    <section className="page band" data-page="create" id="u-create">
      <h1>Create</h1>
      <ol className="usteps" aria-label="Steps">
        {steps.map((s) => (
          <li key={s} data-step={s} aria-current={s === step ? "step" : undefined}>
            {canPress(steps, step, s) ? (
              <button type="button" onClick={() => to(s)}>
                {STEPS[s]}
              </button>
            ) : (
              <span>{STEPS[s]}</span>
            )}
          </li>
        ))}
      </ol>
      {step === "share" ? (
        <>
          <h2 id="c-heading">What do you want to share today?</h2>
          {when.day && (
            <p className="upill" id="c-day">
              For {when.time ? dayTimeText(when.day, when.time, "12") : `${dayText(when.day)}. We find a free time.`}
              <button type="button" aria-label="Do not use this day" onClick={removeDay}>
                ×
              </button>
            </p>
          )}
          <label className="udd uidea">
            <span>Type your idea, or just add a source below</span>
            <textarea id="c-idea" rows={4} maxLength={4000} value={idea} onChange={(e) => edit({ idea: e.target.value })} onBlur={() => void save()} />
          </label>
          {starter && (
            <div id="c-starter">
              <h3>{starter.title}</h3>
              <div className="urowset">
                {starter.ideas.map((text) => (
                  <button key={text} type="button" className="upill" onClick={() => edit({ idea: text })}>
                    {text}
                  </button>
                ))}
              </div>
            </div>
          )}
          <h3>What should we make from it?</h3>
          <div className="urowset">
            {MODES.map((m) => (
              <ChoiceCard key={m.value} value={m.value} label={m.label} selected={mode === m.value} onSelect={() => edit({ mode: m.value })}>
                {m.note}
              </ChoiceCard>
            ))}
          </div>
        </>
      ) : (
        <p id="c-standin">The {STEPS[step]} screen comes in a later story. Your idea: {set?.idea}</p>
      )}
      {step !== "done" && (
        <div className="urowset">
          <button type="button" className="main" id="c-next" disabled={!ready} onClick={() => void forward()}>
            Continue
          </button>
        </div>
      )}
      {step === "share" && (
        <p className="small">
          Have your own words ready?{" "}
          <button type="button" className="ulink" id="c-write" disabled={!ready} onClick={() => (edit({ mode: "write" }), void forward())}>
            Write it myself
          </button>
        </p>
      )}
      <p className="small" id="c-saved" role="status">
        {saved === "saving" && "Saving…"}
        {saved === "saved" && "Saved"}
        {saved === "failed" && (
          <>
            Not saved. <button type="button" id="c-retry" onClick={() => void save()}>Try again</button>
          </>
        )}
        {saved === "stale" && "This changed in another tab. Reload the page to see it."}
      </p>
    </section>
  );
}
