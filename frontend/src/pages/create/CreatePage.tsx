// Create videos: make one now (a prompt or the AI's pick), when the agent makes videos (run mode), and ideas by date.
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import type { ApiMessage, AppState, GenerateBody, VideoLayoutId, Idea, IdeaAddBody, IdeaEditBody, ScheduleBody, Weekday } from "@contract";
import { useAppState } from "../../api/AppState.tsx";
import { post, q } from "../../api/client.ts";
import { go } from "../../app/router.ts";
import { useCrumb } from "../../app/Shell.tsx";
import { addDays, relDay } from "../../lib/format.ts";
import { Button } from "../../ui/Button.tsx";
import { LayoutToggle } from "../../ui/LayoutPick.tsx";
import type { PageProps } from "../index.ts";
import { Section, useFeatures } from "../../app/Features.tsx"; // E21: run mode and ideas show only when the config does
import { writerChoices, writerOfChoice } from "../../lib/features.ts";
import { quotaBanner, quotaFull, quotaLine } from "../../lib/quota.ts";
import { templateName } from "../../lib/templates.ts";
import { TemplateGallery } from "../../ui/TemplateGallery.tsx";
import { useTemplates } from "../profile/VideoTemplates.tsx";
import { GADGET_TEMPLATE, GadgetFields, emptyGadget, gadgetBody } from "./GadgetFields.tsx";

type Note = { text: string; cls: "ok" | "err" | "warn" } | null;
const Msg = ({ id, note, small = true }: { id: string; note: Note; small?: boolean }) => (
  <span className={[small ? "small" : "", note?.cls ?? ""].filter(Boolean).join(" ") || undefined} id={id} role="status">
    {note?.text ?? ""}
  </span>
);

export function CreatePage(_: PageProps) {
  const { state } = useAppState();
  return (
    <section className="page band" data-page="create">
      <div className="phead">
        <div>
          <h1>Create videos</h1>
          <p>Make one now, choose when the agent makes videos, and line up ideas for the days ahead.</p>
        </div>
      </div>
      <div id="create">{state && (<><MakeNow s={state} /><Section id="runMode"><RunMode s={state} /></Section><Section id="ideas"><Ideas s={state} /></Section></>)}</div>
    </section>
  );
}

// ---------- Make a video now ----------

function MakeNow({ s }: { s: AppState }) {
  const [prompt, setPrompt] = useState("");
  const [angle, setAngle] = useState(""); // E28: the creator's own take, the main source of originality
  const [note, setNote] = useState<Note>(null);
  // E22: this video's layout, starting from the default in Video settings (a change there moves it, until one is picked here).
  const [picked, setPicked] = useState<VideoLayoutId | null>(null);
  const layout = picked ?? s.profile.layout;
  // E23: the AI that writes this video; "" = the one in Profile → AI settings.
  const writers = writerChoices(useFeatures().f.writer);
  const [writer, setWriter] = useState("");
  // E23: this video's template; null = the default from Video settings → Video templates.
  const templates = useTemplates();
  const [template, setTemplate] = useState<string | null>(null);
  const [tplOpen, setTplOpen] = useState(false);
  const [tplCat, setTplCat] = useState<string | null | undefined>(undefined);
  // E38: the 3D Gadget Showcase asks for the gadget (its name is the video's topic).
  const [gadget, setGadget] = useState(emptyGadget);
  const showcase = (template ?? templates?.selected.template ?? templates?.defaultTemplate) === GADGET_TEMPLATE;
  const gBody = showcase ? gadgetBody(gadget) : null;
  const daily = s.dailyVideos;
  const full = quotaFull(daily); // E24: this user's daily video quota (the banner above says so too)
  const busy = !!(s.job || s.autorun || s.waiting || full);
  const generate = async (p: string) => {
    try {
      const topic = showcase && gBody ? p || gBody.name : p;
      const r = await post<ApiMessage & { queued?: number }>("/api/generate", { prompt: topic, layout, writer: writerOfChoice(writer), ...(template ? { template } : {}), ...(angle.trim() ? { angle: angle.trim() } : {}), ...(gBody ? { gadget: gBody } : {}) } satisfies GenerateBody);
      setPrompt("");
      setAngle("");
      setGadget(emptyGadget());
      if (r.queued) setNote({ text: r.message, cls: "ok" }); // E17: waiting in line; the banner shows its place
      else go("runs");
    } catch (x) {
      const text = (x as Error).message;
      setNote({ text, cls: /daily video quota/.test(text) ? "warn" : "err" }); // E24: the quota (a race, another tab) is a warning
    }
  };
  const busyNote: Note = busy
    ? full
      ? { text: quotaBanner(daily.limit ?? 0).en, cls: "warn" }
      : { text: s.autorun ? `The scheduled videos for ${s.autorun.date} are being made.` : s.job ? `${s.job.cmd} is running.` : "Your video is waiting in line.", cls: "ok" }
    : null;
  return (
    <section className="panel" id="gen" aria-labelledby="gen-h">
      <h2 id="gen-h" style={{ fontSize: 22 }}>Make a video now</h2>
      <p className="small">Write what the video is about, or leave it empty and the AI picks a topic that's doing well. It waits for your approval like every video.</p>
      <label htmlFor="gen-prompt" className="small" style={{ display: "block", marginTop: 10 }}>Video prompt (optional)</label>
      {daily.limit !== null && (
        <p className="small" id="gen-daily">
          {quotaLine(daily)}
        </p>
      )}
      <textarea id="gen-prompt" rows={2} maxLength={300} placeholder="What is an AI model, in layman's terms" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
      <label htmlFor="gen-angle" className="small" style={{ display: "block", marginTop: 10 }}>Your angle (optional)</label>
      <textarea id="gen-angle" rows={2} maxLength={600} placeholder="Your opinion, an example from your life, or what most videos get wrong about it" value={angle} onChange={(e) => setAngle(e.target.value)} />
      <p className="small" id="gen-angle-tip">Your own view makes the video yours: original videos are what YouTube pays for.</p>
      {s.profile.layouts.length > 1 && (
        <div className="bar" style={{ marginTop: 8 }}>
          <span className="small" id="gen-layout-h">Layout</span>
          <LayoutToggle id="gen-layout" label="Layout of this video" options={s.profile.layouts} value={layout} onPick={setPicked} />
        </div>
      )}
      {writers.length > 1 && (
        <div className="bar" style={{ marginTop: 8 }}>
          <label className="small" htmlFor="gen-writer">Write with</label>
          <select id="gen-writer" value={writer} onChange={(e) => setWriter(e.target.value)}>
            <option value="">My AI settings</option>
            {writers.map((w) => (
              <option key={w.value} value={w.value}>{w.text}</option>
            ))}
          </select>
        </div>
      )}
      {templates && (
        <div className="gen-tpl" id="gen-tpl">
          <div className="bar" style={{ marginTop: 8 }}>
            <span className="small">Template</span>
            <b id="gen-tpl-name">{templateName(templates, template ?? templates.selected.template)}</b>
            {template ? <span className="small">(this video only)</span> : <span className="small">(your default)</span>}
            <button type="button" id="gen-tpl-change" aria-expanded={tplOpen} onClick={() => setTplOpen((o) => !o)}>{tplOpen ? "Close" : "Change"}</button>
            {template && <button type="button" id="gen-tpl-reset" onClick={() => setTemplate(null)}>Use my default</button>}
          </div>
          {tplOpen && (
            <TemplateGallery
              list={templates}
              id="gen-tpl"
              category={tplCat === undefined ? templates.selected.category : tplCat}
              onCategory={setTplCat}
              selected={template ?? templates.selected.template ?? templates.defaultTemplate}
              onUse={(id) => {
                setTemplate(id === (templates.selected.template ?? templates.defaultTemplate) ? null : id);
                setTplOpen(false);
              }}
              layout={layout}
              language={s.profile.language}
            />
          )}
        </div>
      )}
      {showcase && <GadgetFields value={gadget} onChange={setGadget} />}
      <div className="bar" style={{ marginTop: 8 }}>
        <Button main id="gen-go" disabled={busy || (showcase && !gBody)} title={full ? "Your daily video quota is used up: it resets at 12:00 AM IST" : undefined} action={() => generate(prompt.trim())}>Generate video</Button>
        <Button id="gen-ai" disabled={busy || showcase} title={full ? "Your daily video quota is used up: it resets at 12:00 AM IST" : undefined} action={() => generate("")}>Let AI pick</Button>
        <Msg id="gen-msg" note={note ?? busyNote} />
      </div>
    </section>
  );
}

// ---------- Run mode ----------

const WEEK: Weekday[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function RunMode({ s }: { s: AppState }) {
  const o = s.schedule;
  const [note, setNote] = useState<Note>(null);
  const [time, setTime] = useState(o.runAt);
  const timeFocused = useRef(false);
  useEffect(() => {
    if (!timeFocused.current) setTime(o.runAt);
  }, [o.runAt]);
  const save = async (change: ScheduleBody) => {
    try {
      const r = await post<ApiMessage>("/api/schedule", change);
      setNote({ text: `${r.message}.`, cls: "ok" });
    } catch (x) {
      setNote({ text: `Not saved: ${(x as Error).message}`, cls: "err" });
    }
  };
  const sched = o.mode === "scheduled";
  const nx = o.next ? new Date(o.next) : null;
  const overdue = nx && nx.getTime() <= Date.parse(s.now) + 1000;
  const next = !sched
    ? ""
    : overdue
      ? "Today's videos start at the next tick (within 30 minutes)."
      : nx
        ? `Next: ${nx.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}, ${nx.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}${o.last ? ` · last started ${o.last}` : ""}.`
        : "Pick at least one day.";
  return (
    <section className="panel" id="mode" aria-labelledby="mode-h">
      <h2 id="mode-h" style={{ fontSize: 22 }}>When the agent makes videos</h2>
      <div className="seg" role="radiogroup" aria-label="Run mode" style={{ marginTop: 10 }}>
        {(["scheduled", "on-demand"] as const).map((m) => (
          <Button key={m} role="radio" data-mode={m} aria-checked={o.mode === m} busyLabel="" action={() => save({ mode: m })}>
            {m === "scheduled" ? "Scheduled" : "On demand"}
          </Button>
        ))}
      </div>
      <p className="small" id="mode-help" style={{ marginTop: 8 }}>
        {sched
          ? "On the chosen days the agent makes your ideas for that day first (up to the limit); a day without ideas gets one video on a topic the AI picks. Each video waits for your approval on Telegram or in Video drafts."
          : "Videos are made only when you press Generate. Ideas wait until you switch back to Scheduled."}
      </p>
      <div id="mode-sched" hidden={!sched}>
        <div className="chips" role="group" aria-label="Days">
          {WEEK.map((d) => (
            <Button key={d} className="chip" data-day={d} aria-pressed={o.days.includes(d)} busyLabel="" action={() => save({ days: o.days.includes(d) ? o.days.filter((x) => x !== d) : [...o.days, d] })}>
              {d}
            </Button>
          ))}
        </div>
        <div className="bar" style={{ marginTop: 12 }}>
          <label className="small" htmlFor="mode-time">Start at</label>
          <input
            type="time" id="mode-time" step={300} value={time}
            onFocus={() => (timeFocused.current = true)}
            onBlur={() => (timeFocused.current = false)}
            onChange={(e) => {
              setTime(e.target.value);
              if (e.target.value && e.target.value !== o.runAt) void save({ runAt: e.target.value });
            }}
          />
          <label className="small" htmlFor="mode-max">Up to</label>
          <select id="mode-max" value={String(o.maxPerDay)} onChange={(e) => void save({ maxPerDay: Number(e.target.value) })}>
            {Array.from({ length: 10 }, (_, i) => <option key={i} value={i + 1}>{i + 1} video{i ? "s" : ""} a day</option>)}
          </select>
        </div>
      </div>
      {o.maxPerDay >= 3 && (
        <p className="note warn" id="mode-many" role="status">Posting many similar videos daily can risk monetization. Consider fewer, more varied videos.</p>
      )}
      <p className="small" style={{ marginTop: 10 }}>
        <span id="mode-next">{next}</span> <Msg id="mode-msg" note={note} small={false} />
      </p>
    </section>
  );
}

// ---------- Ideas by date ----------

const STATUS: Record<Idea["status"], string> = { queued: "Waiting", making: "Making now", made: "Made", failed: "Failed", skipped: "Skipped: daily quota used up" };

function Ideas({ s }: { s: AppState }) {
  const today = s.today;
  const [day, setDay] = useState(() => addDays(today, 1));
  const [editing, setEditing] = useState("");
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<Note>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  useCrumb("create", `Ideas · ${relDay(day, today)}`);
  const max = s.schedule.maxPerDay || 3;
  const ideas = s.ideas;
  const list = ideas.filter((i) => i.date === day);
  const queued = list.filter((i) => i.status === "queued");
  const strip = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  if (!strip.includes(day)) strip.push(day);
  const label = relDay(day, today);

  const pick = (d: string) => (setDay(d), setEditing(""), setAdding(false), setMsg(null));
  const ideaAct = async (id: string, f: () => Promise<unknown>) => {
    try {
      await f();
      setNotes(({ [id]: _, ...n }) => n);
    } catch (x) {
      setNotes((n) => ({ ...n, [id]: (x as Error).message }));
    }
  };

  return (
    <section className="panel" id="ideas" aria-labelledby="ideas-h">
      <div className="phead">
        <div>
          <h2 id="ideas-h" style={{ fontSize: 22 }}>Video ideas by date</h2>
          <p className="small" id="ideas-rule">A scheduled day makes up to {max} of its ideas, in this order; the rest move to the next day. A day with no ideas: the AI picks a topic.</p>
        </div>
        <label className="small" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          Any date <input type="date" id="idea-date" value={day} min={addDays(today, -7)} onChange={(e) => e.target.value && pick(e.target.value)} />
        </label>
      </div>
      <div className="days" id="idea-days" role="tablist" aria-label="Pick a day">
        {strip.map((d) => {
          const n = ideas.filter((i) => i.date === d).length;
          return (
            <button key={d} type="button" role="tab" aria-selected={d === day} data-day={d} onClick={() => pick(d)}>
              <b>{relDay(d, today)}</b>
              <small>{n ? `${n} idea${n === 1 ? "" : "s"}` : "AI picks"}</small>
            </button>
          );
        })}
      </div>
      <div className="dayrow">
        <h3 id="idea-day-h">{label === day ? day : `${label} · ${day}`}</h3>
        <Msg id="idea-msg" note={msg} />
        <button type="button" className="plus" id="idea-plus" aria-label="Add an idea" title="Add an idea" onClick={() => (setAdding(true), setEditing(""), setMsg(null))}>+</button>
      </div>
      <ol className="ideas" id="idea-list">
        {list.map((i, n) =>
          editing === i.id ? (
            <IdeaEdit key={i.id} idea={i} onCancel={() => setEditing("")} onSave={(text) => ideaAct(i.id, async () => (await post(`/api/ideas${q({ action: "edit", id: i.id })}`, { text } satisfies IdeaEditBody), setEditing("")))} note={notes[i.id]} />
          ) : (
            <li key={i.id} data-id={i.id}>
              <span className="t">
                {i.text}
                {i.movedFrom && <span className="small"> · moved from {i.movedFrom}</span>}
                {i.status === "queued" && queued.indexOf(i) >= max && <span className="small"> · over the day's limit: moves to the next day</span>}
                {i.episode && <span className="small"> · {i.episode}</span>}
                {i.error && (<><br /><span className="small err">{i.error}</span></>)}
              </span>
              <span className={`st ${i.status}`}>{STATUS[i.status] ?? i.status}</span>
              {i.status === "queued" && (
                <span className="acts">
                  <button type="button" aria-label={`Edit idea ${n + 1}`} onClick={() => (setEditing(i.id), setAdding(false))}>Edit</button>
                  <Button aria-label={`Delete idea ${n + 1}`} onClick={(e) => !confirm("Delete this idea?") && e.preventDefault()} action={() => ideaAct(i.id, () => post(`/api/ideas${q({ action: "delete", id: i.id })}`, {}))}>Delete</Button>
                </span>
              )}
              {notes[i.id] && <p className="small" role="status">{notes[i.id]}</p>}
            </li>
          ),
        )}
        {!list.length && !adding && <li className="empty">No ideas yet. Press + to add one{day >= today ? "; otherwise the AI picks a topic" : ""}.</li>}
        {adding && <NewIdea day={day} onMessage={setMsg} onClose={() => setAdding(false)} />}
      </ol>
    </section>
  );
}

function IdeaEdit({ idea, note, onSave, onCancel }: { idea: Idea; note?: string; onSave(text: string): Promise<void>; onCancel(): void }) {
  const [text, setText] = useState(idea.text);
  const [busy, setBusy] = useState(false);
  const save = async () => (setBusy(true), await onSave(text), setBusy(false));
  return (
    <li data-id={idea.id}>
      <input
        type="text" value={text} maxLength={300} aria-label="Idea text" autoFocus
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => (e.key === "Enter" ? void save() : e.key === "Escape" && onCancel())}
      />
      <span className="acts">
        <Button main busy={busy} onClick={() => void save()}>Save</Button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </span>
      {note && <p className="small" role="status">{note}</p>}
    </li>
  );
}

/** The + row: Enter (or Add) saves and leaves an empty row ready for the next idea; pasting several lines adds them all. */
function NewIdea({ day, onMessage, onClose }: { day: string; onMessage(n: Note): void; onClose(): void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const add = async (t = text) => {
    if (!t.trim()) return onMessage({ text: "Type an idea first.", cls: "err" });
    setBusy(true);
    try {
      const r = await post<ApiMessage>("/api/ideas", { date: day, text: t } satisfies IdeaAddBody);
      onMessage({ text: r.message, cls: "ok" });
      setText("");
    } catch (x) {
      onMessage({ text: (x as Error).message, cls: "err" });
    } finally {
      setBusy(false);
      requestAnimationFrame(() => input.current?.focus());
    }
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Enter") (e.preventDefault(), void add());
    if (e.key === "Escape") onClose();
  };
  const paste = (e: ClipboardEvent) => {
    const t = e.clipboardData.getData("text");
    if (t && /\n/.test(t.trim())) (e.preventDefault(), void add(t)); // several lines: several ideas
  };
  return (
    <li className="adding">
      <input ref={input} type="text" id="idea-new" maxLength={300} placeholder="A video idea, e.g. What is a REST API, explained with a restaurant" aria-label="New idea" value={text} readOnly={busy} onChange={(e) => setText(e.target.value)} onKeyDown={keys} onPaste={paste} />
      <span className="acts">
        <Button main id="idea-new-save" busy={busy} onClick={() => void add()}>Add</Button>
        <button type="button" id="idea-new-cancel" onClick={onClose}>Cancel</button>
      </span>
    </li>
  );
}
