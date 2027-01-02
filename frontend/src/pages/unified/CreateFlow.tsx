// E45 S45.4 (#158): Create's step bar and saving: every change goes to the idea set, one set per flow. Each step's
// screen is a stand-in until its own story.
import { useEffect, useRef, useState } from "react";
import type { AppSettingsView, AppUsage, IdeaMode, IdeaSet, PostKind, PostPlatform, PostSource } from "@contract";
import { firstIdeas } from "../../lib/firstIdeas.ts";
import { ApiFailure, get, post } from "../../api/client.ts";
import { dashboardPath } from "../../lib/paths.ts";
import { canPress, STEPS, stepFrom, stepsFor, type StepId } from "../../lib/steps.ts";
import { navigate } from "../../app/router.ts";
import { LoadError, Loading, NotFound } from "../../ui/states.tsx";
import { PLATFORMS } from "../../lib/status.ts";
import { usesLine } from "../../lib/uses.ts";
import { Drafts } from "./Drafts.tsx";
import { Time } from "./Time.tsx";
import { Done } from "./Done.tsx";
import { WriteOwn } from "./WriteOwn.tsx";
import { Story } from "./Story.tsx";
import { Plan } from "./Plan.tsx";
import { Home } from "./Home.tsx";
import { Working } from "./Working.tsx";
import { Speak } from "./Speak.tsx";
import { Sources } from "./Sources.tsx";
import { ChoiceCard, ChoicePill, PlatformTick } from "../../ui/parts.tsx";
import { dayText, dayTimeText } from "../../lib/when.ts";
import type { PageProps } from "../index.ts";

const MODES: { value: IdeaMode; label: string; note: string }[] = [
  { value: "week", label: "A week of posts", note: "One idea, 5 drafts for 5 days" },
  { value: "video", label: "One video", note: "A short video, using the length from your settings" },
  { value: "one", label: "One post", note: "You pick the type and platform" },
];
const SAVE_AFTER = 600;
/** S47.4: a single post's types and where they go (only videos go to YouTube). All ticked to start. */
const TYPES = [["text", "Text"], ["image", "Photo"], ["carousel", "Carousel"], ["pdf", "PDF"]] as const;
const ONE_PLATFORMS: PostPlatform[] = ["linkedin", "instagram", "x"];
/** S57.4: a link may pick the choice (the tip on Results does). */
const pickedMode = (p: URLSearchParams): IdeaMode => MODES.find((m) => m.value === p.get("mode"))?.value ?? "week";
const pickedType = (p: URLSearchParams): PostKind => TYPES.find(([v]) => v === p.get("type"))?.[0] ?? "text";

export function CreateFlow({ params }: PageProps) {
  const id = params.get("set");
  const [clock, setClock] = useState<"12" | "24">("12");
  useEffect(() => void get<AppSettingsView>("/api/app/settings").then((v) => setClock(v.settings.clock), () => undefined), []);
  const [set, setSet] = useState<IdeaSet | null>(null);
  const [problem, setProblem] = useState<"load" | "missing" | null>(null);
  const [idea, setIdea] = useState("");
  const [mode, setMode] = useState<IdeaMode>(() => pickedMode(params));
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
  const [type, setType] = useState<PostKind>(() => pickedType(params));
  const [where, setWhere] = useState<PostPlatform[]>(ONE_PLATFORMS);
  const [use, setUse] = useState<AppUsage | null>(null);
  useEffect(() => {
    let live = true;
    get<AppUsage>(`/api/app/usage?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`).then(
      (u) => live && setUse(u),
      () => undefined, // the server still checks
    );
    return () => void (live = false);
  }, [id]);
  const [sources, setSources] = useState<PostSource[]>([]);
  const [angle, setAngle] = useState("");
  const draft = useRef({ idea: "", myAngle: "", sources: [] as PostSource[], mode: pickedMode(params), type: pickedType(params), where: ONE_PLATFORMS, ...when });
  const server = useRef<IdeaSet | null>(null);
  const queue = useRef(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const take = (s: IdeaSet) => {
    server.current = s;
    const one = { type: (s.mode === "one" && s.kinds[0]) || "text", where: s.mode === "one" ? (s.platforms ?? []) : ONE_PLATFORMS } as const;
    setType(one.type);
    setWhere(one.where);
    setSources(s.sources);
    setAngle(s.myAngle ?? "");
    draft.current = { idea: s.idea, myAngle: s.myAngle ?? "", sources: s.sources, mode: s.mode, ...one, day: s.day ?? null, time: s.time ?? null };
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
    // E55 (#227): "Make more like this" brings its idea with it.
    const more = params.get("idea");
    if (!id && more && !server.current && !draft.current.idea) edit({ idea: more.slice(0, 4000) });
    // Back or Forward to the bare address: a clean screen.
    if (!id && server.current) {
      server.current = null;
      setSources([]);
      setAngle("");
      draft.current = { idea: "", myAngle: "", sources: [], mode: "week", type: "text", where: ONE_PLATFORMS, day: null, time: null };
      setType("text");
      setWhere(ONE_PLATFORMS);
      setWhen({ day: params.get("day"), time: params.get("time") });
      draft.current.day = params.get("day");
      draft.current.time = params.get("time");
      setSet(null);
      setIdea("");
      setMode("week");
      setSaved("");
    }
  }, [id]);

  const save = () => {
    clearTimeout(timer.current);
    queue.current = queue.current.then(async () => {
      const { idea: words, myAngle, sources: from, mode: m, day, time, type: t, where: w } = draft.current;
      const one = m === "one" ? { kinds: [t], platforms: w } : {};
      const had = server.current;
      if ((!words.trim() && !from.length) || (had && had.idea === words.trim() && (had.myAngle ?? "") === myAngle.trim() && JSON.stringify(had.sources) === JSON.stringify(from) && had.mode === m && (had.day ?? null) === day && (m !== "one" || (had.kinds[0] === t && String(had.platforms) === String(w))))) return;
      setSaved("saving");
      try {
        const s = had ? await post<IdeaSet>("/api/app/sets/update", { id: had.id, version: had.version, idea: words, myAngle, sources: from, mode: m, day, time, ...one }) : await post<IdeaSet>("/api/app/sets", { idea: words, myAngle, sources: from, mode: m, day, time, ...one });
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
  const edit = (change: { sources?: PostSource[]; idea?: string; myAngle?: string; mode?: IdeaMode; type?: PostKind; where?: PostPlatform[] }) => {
    // A new type starts again with every platform ticked.
    if (change.type) change = { ...change, where: ONE_PLATFORMS };
    Object.assign(draft.current, change);
    if (change.type) setType(change.type);
    if (change.sources) setSources(change.sources);
    if (change.where) setWhere(change.where);
    if (change.idea !== undefined) setIdea(change.idea);
    if (change.myAngle !== undefined) setAngle(change.myAngle);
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
  const nowhere = mode === "one" && !where.length;
  const picked = (!!idea.trim() || !!sources.length) && !nowhere;
  const uses = use && usesLine(use, mode, picked);
  const ready = picked && !uses?.blocked;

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
      {params.get("after") && params.get("on") && (
        <p className="upill" id="c-after" role="status">
          {params.get("after")} {params.get("after") === "1" ? "post" : "posts"} scheduled for {dayText(params.get("on")!)}. Now {id ? "check this one" : "make one more"}.
        </p>
      )}
      {step === "share" ? (
        <>
          <h2 id="c-heading">What do you want to share today?</h2>
          {when.day && (
            <p className="upill" id="c-day">
              For {when.time ? dayTimeText(when.day, when.time, clock) : `${dayText(when.day)}. We find a free time.`}
              <button type="button" aria-label="Do not use this day" onClick={removeDay}>
                ×
              </button>
            </p>
          )}
          <label className="udd uidea">
            <span>Type your idea, or just add a source below</span>
            <textarea id="c-idea" rows={4} maxLength={4000} value={idea} onChange={(e) => edit({ idea: e.target.value })} onBlur={() => void save()} />
          </label>
          <Speak onText={(text) => (edit({ idea: `${draft.current.idea}${draft.current.idea.trim() ? " " : ""}${text}`.slice(0, 4000) }), void save())} />
          <Sources
            sources={sources}
            onAdd={(s) => (edit({ sources: [...draft.current.sources, s].slice(0, 3) }), void save())}
            onRemove={(at) => (edit({ sources: draft.current.sources.filter((_, i) => i !== at) }), void save())}
          />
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
              <ChoiceCard key={m.value} value={m.value} label={m.label} selected={mode === m.value} disabled={m.value === "video" && !!uses?.noVideos} onSelect={() => edit({ mode: m.value })}>
                {m.value === "week" && uses?.noVideos ? "One idea, 4 posts" : m.note}
              </ChoiceCard>
            ))}
          </div>
          {(mode === "video" || mode === "week") && (
            <label className="udd uidea">
              <span>Your angle for the video (optional): an opinion or something that happened to you</span>
              <textarea id="c-angle" rows={2} maxLength={600} value={angle} onChange={(e) => edit({ myAngle: e.target.value })} onBlur={() => void save()} />
            </label>
          )}
          {mode === "one" && (
            <div id="c-one">
              <h3>What type?</h3>
              <div className="urowset">
                {TYPES.map(([value, label]) => (
                  <ChoicePill key={value} value={value} label={label} selected={type === value} onSelect={() => edit({ type: value })} />
                ))}
              </div>
              <h3>Where will it go?</h3>
              <div className="urowset">
                {ONE_PLATFORMS.map((p) => (
                  <PlatformTick key={p} platform={p} connected checked={where.includes(p)} onChange={(on) => edit({ where: ONE_PLATFORMS.filter((x) => (x === p ? on : where.includes(x))) })} />
                ))}
              </div>
              {nowhere && (
                <p className="small err" role="alert">
                  Pick at least one.
                </p>
              )}
            </div>
          )}
        </>
      ) : set && set.mode !== "write" && set.job?.status !== "done" ? (
        <Working key="plan" kind="plan" set={set} onSet={(s) => ((server.current = s), setSet(s))} />
      ) : step === "plan" && set ? (
        <Plan
          set={set}
          use={use}
          onEdit={() => to("share")}
          onSaved={(s) => ((server.current = s), setSet(s))}
          onPicked={(s) => {
            server.current = s;
            setSet(s);
            to(s.kinds.includes("video") ? "story" : "check");
          }}
        />
      ) : step === "story" && set && set.storyJob?.status !== "done" ? (
        <Working key="story" kind="story" set={set} onSet={(s) => ((server.current = s), setSet(s))} />
      ) : step === "story" && set?.story ? (
        <Story
          key={set.id}
          set={set}
          use={use}
          onSaved={(s) => ((server.current = s), setSet(s))}
          onNext={() => to("check")}
        />
      ) : step === "write" && set ? (
        <WriteOwn key={set.id} set={set} onTime={() => void forward()} />
      ) : step === "check" && set && set.mode !== "write" && set.draftsJob?.status !== "done" ? (
        <Working key="drafts" kind="drafts" set={set} onSet={(s) => ((server.current = s), setSet(s))} />
      ) : step === "check" && set && set.mode !== "write" ? (
        <Drafts key={set.id} set={set} onTime={() => void forward()} />
      ) : step === "time" && set ? (
        <Time key={set.id} set={set} onBack={() => to(set.mode === "write" ? "write" : "check")} onDone={(ids) => navigate(dashboardPath("create", { set: set.id, step: "done", ids: ids.join() }))} />
      ) : step === "done" && set ? (
        <Done key={set.id} set={set} params={params} />
      ) : (
        <p id="c-standin">
          The {STEPS[step]} screen comes in a later story. Your idea: {set?.idea}
          {set?.mode === "one" && ` (${TYPES.find(([v]) => v === set.kinds[0])?.[1]} to ${set.platforms.map((p) => PLATFORMS[p]).join(", ")})`}
        </p>
      )}
      {step === "share" && uses && (
        <>
          {uses.noVideos && (
            <p className="small" id="c-novideos">
              {uses.noVideos} <a href={dashboardPath("settings")}>Get more videos</a>
            </p>
          )}
          {uses.line && (
            <p className="small" id="c-uses">
              {uses.line}
            </p>
          )}
        </>
      )}
      {step !== "done" && step !== "story" && step !== "write" && step !== "time" && !(step === "check" && set?.mode !== "write") && !(step === "plan" && set?.job?.status === "done") && (step === "share" || set?.mode === "write" || set?.job?.status === "done") && (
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
      {step === "share" && !id && <Home />}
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
