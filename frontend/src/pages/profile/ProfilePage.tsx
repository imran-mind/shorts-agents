// Profile & settings: the channel card (collapsible; each section Edit → Save / Cancel), video settings (one Save)
// and audio settings. S19.9: the Connections panel is gone (YouTube is the card at the top; keys and Telegram are on Set up).
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ApiMessage, InstagramStatusView, Profile, ProfileBody, SettingsBody, Weekday, YouTubeStatus } from "@contract";
import { AudioSettings } from "./AudioSettings.tsx";
import { VideoTemplates } from "./VideoTemplates.tsx";
import { LayoutCards } from "../../ui/LayoutPick.tsx";
import { useAppState } from "../../api/AppState.tsx";
import { post } from "../../api/client.ts";
import { Button } from "../../ui/Button.tsx";
import { useAuth } from "../../app/Auth.tsx";
import { keysInDb, youtubeNote } from "../../lib/auth.ts";
import type { PageProps } from "../index.ts";
import { Section, useFeatures } from "../../app/Features.tsx";
import { navigate } from "../../app/router.ts";
import { dashboardPath } from "../../lib/paths.ts";
import { sectionTarget } from "../../lib/features.ts";

/** E21: /dashboard/profile?sec=<id> scrolls to that section; a hidden (or unknown) one goes to the plain Profile. */
function useSectionLink(sec: string | null, ready: boolean) {
  const { f } = useFeatures();
  useEffect(() => {
    if (!sec || !ready) return;
    const target = sectionTarget(f, sec);
    if (!target) return navigate(dashboardPath("profile"), true);
    document.getElementById(target)?.scrollIntoView({ block: "start" });
  }, [sec, ready, f]);
}

export function ProfilePage({ params }: PageProps) {
  const { state } = useAppState();
  const { visible } = useFeatures();
  const own = keysInDb(useAuth().me);
  useSectionLink(params.get("sec"), !!state);
  const status: YouTubeStatus = state?.youtube?.status ?? (state?.connections.youtubeLogin ? "connected" : "none");
  return (
    <section className="page band" data-page="profile">
      <div className="phead">
        <div>
          <h1>Profile &amp; settings</h1>
          <p>Who the channel is for, and how every new video sounds and how long it runs.</p>
        </div>
      </div>
      {state && (
        <>
          <Section id="youtubeStatusBadge">
            <YouTubeCard status={status} p={state.profile} note={youtubeNote(params.get("youtube"))} />
          </Section>
          <Section id="instagramConnection">
            <InstagramCard ig={state.instagram} note={params.get("instagram")} />
          </Section>
          <ChannelCard p={state.profile} />
          <div className="cards">
            <div className="stack">
              {visible("videoSettings") && <VideoSettings p={state.profile} />}
              <Section id="audioSettings">
                <AudioSettings p={state.profile} state={state} own={own} />
              </Section>
            </div>
          </div>
          {visible("videoSettings") && <VideoTemplates p={state.profile} />}
          {(visible("apiKeys") || visible("telegramBot") || visible("youtubeConnection")) && visible("setupPage") && (
            <p className="small" id="p-setup">Your keys, your own Google app and Telegram: <a href="/dashboard/setup">Set up</a>.</p>
          )}
        </>
      )}
    </section>
  );
}

// ---------- Connect YouTube (E14) ----------

/**
 * Connect your own channel (Google sign-in in this browser), or disconnect it. E21: the badge shows the real state:
 * connected only when the saved connection still works; reconnect when Google stopped accepting it.
 */
function YouTubeCard({ status, p, note }: { status: YouTubeStatus; p: Profile; note: { text: string; cls: "ok" | "err" } | null }) {
  const { refresh } = useAppState();
  const [msg, setMsg] = useState(note);
  if (status === "reconnect")
    return (
      <section className="panel ytcard off" id="yt" aria-labelledby="yt-h" data-status="reconnect">
        <h2 id="yt-h">Reconnect YouTube</h2>
        <p className="small">Google no longer accepts this channel's connection (it expired, was removed, or a permission is missing). Connect again to keep uploading and measuring.</p>
        <a className="btn main" id="b-yt-connect" href="/api/youtube/connect">Reconnect YouTube</a>
        {msg && <p className={`small ${msg.cls}`} id="yt-msg" role="status">{msg.text}</p>}
      </section>
    );
  if (status === "connected")
    return (
      <section className="panel ytcard on" id="yt" aria-label="YouTube" data-status="connected">
        <p>
          <b>YouTube connected</b> {p.name && <>· {p.name}{p.handle && ` (${p.handle})`}</>}
        </p>
        <Button id="b-yt-disconnect" onClick={(e) => !confirm("Disconnect YouTube? Uploads and analytics stop until you connect again.") && e.preventDefault()} action={async () => {
          try {
            setMsg({ text: (await post<ApiMessage>("/api/youtube/disconnect")).message, cls: "ok" });
            await refresh();
          } catch (x) {
            setMsg({ text: (x as Error).message, cls: "err" });
          }
        }}>Disconnect</Button>
        {msg && <p className={`small ${msg.cls}`} id="yt-msg" role="status">{msg.text}</p>}
      </section>
    );
  return (
    <section className="panel ytcard off" id="yt" aria-labelledby="yt-h" data-status="none">
      <h2 id="yt-h">Connect your YouTube channel</h2>
      <p className="small">Sign in with the Google account that owns your channel. Your channel's name, picture and Shorts fill in here, and videos are made, uploaded and measured for it.</p>
      <a className="btn main" id="b-yt-connect" href="/api/youtube/connect">Connect YouTube</a>
      {msg && <p className={`small ${msg.cls}`} id="yt-msg" role="status">{msg.text}</p>}
    </section>
  );
}

// ---------- Connect Instagram (#124, #125) ----------

/** Connect, reconnect or disconnect Instagram. The badge is the real state: green only when a profile call worked. */
function InstagramCard({ ig, note }: { ig: InstagramStatusView | null; note: string | null }) {
  const { refresh } = useAppState();
  const [msg, setMsg] = useState<{ text: string; cls: "ok" | "err" } | null>(note === null ? null : note === "connected" ? { text: "Instagram connected.", cls: "ok" } : { text: note, cls: "err" });
  const handle = ig?.username ? `@${ig.username}` : "";
  if (ig?.status === "connected")
    return (
      <section className="panel ytcard on" id="ig" aria-label="Instagram" data-status="connected">
        <p><b>Instagram connected</b> {handle && <>· {handle}</>}</p>
        <Button id="b-ig-disconnect" onClick={(e) => !confirm("Disconnect Instagram? Approved videos stop going to it until you connect again.") && e.preventDefault()} action={async () => {
          try {
            setMsg({ text: (await post<ApiMessage>("/api/instagram/disconnect")).message, cls: "ok" });
            await refresh();
          } catch (x) {
            setMsg({ text: (x as Error).message, cls: "err" });
          }
        }}>Disconnect</Button>
        {msg && <p className={`small ${msg.cls}`} id="ig-msg" role="status">{msg.text}</p>}
      </section>
    );
  if (ig?.status === "reconnect" || ig?.status === "unreachable")
    return (
      <section className="panel ytcard off" id="ig" aria-label="Instagram" data-status={ig.status}>
        <h2>{ig.status === "reconnect" ? "Reconnect Instagram" : "Instagram couldn't be checked"}</h2>
        <p className="small">
          {ig.status === "reconnect"
            ? `Instagram no longer accepts ${handle || "this account"}'s connection (it expired or the permission was removed). Videos don't go there until you reconnect.`
            : `Instagram didn't answer just now${handle ? ` for ${handle}` : ""}. It will be checked again shortly.`}
        </p>
        {ig.status === "reconnect" && <a className="btn main" id="b-ig-connect" href="/api/instagram/connect">Reconnect Instagram</a>}
        {msg && <p className={`small ${msg.cls}`} id="ig-msg" role="status">{msg.text}</p>}
      </section>
    );
  return (
    <section className="panel ytcard off" id="ig" aria-labelledby="ig-h" data-status="none">
      <h2 id="ig-h">Connect your Instagram</h2>
      <p className="small">Sign in with an Instagram professional account (Business or Creator). Approved videos are then posted to it as Reels too.</p>
      <a className="btn main" id="b-ig-connect" href="/api/instagram/connect">Connect Instagram</a>
      {msg && <p className={`small ${msg.cls}`} id="ig-msg" role="status">{msg.text}</p>}
    </section>
  );
}

// ---------- Channel profile ----------

const DAYS: Weekday[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const isBlank = (v: string | undefined) => !v || /^\[.*\]$/.test(v.trim()); // config placeholders like "[Your channel]"
const Val = ({ v, ph }: { v: string; ph: string }) => (isBlank(v) ? <span className="blank">{ph}</span> : <>{v}</>);
type Section = ProfileBody["section"];
const SECTIONS: [Section, string, "channelProfile" | "posting"][] = [["channel", "Channel", "channelProfile"], ["posting", "Posting", "posting"]];
interface Slot {
  key: number;
  day: Weekday;
  time: string;
}
let slotKey = 0;
const toSlots = (slots: string[]): Slot[] =>
  slots.map((s) => {
    const [d, t] = s.split(" ");
    return { key: slotKey++, day: (DAYS.includes(d as Weekday) ? d : "Mon") as Weekday, time: t ?? "19:00" };
  });

function ChannelCard({ p }: { p: Profile }) {
  const [editing, setEditing] = useState<Section | "">("");
  const [flash, setFlash] = useState<{ sec: Section; text: string } | null>(null);
  const name = isBlank(p.name) ? "" : p.name;
  const handle = isBlank(p.handle) ? "" : p.handle;
  const initials = (name || "?").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const { visible } = useFeatures();
  const sections = SECTIONS.filter(([, , flag]) => visible(flag)); // E21
  if (!sections.length) return null;
  return (
    <details className="panel profcard" id="pv" open>
      <summary>
        {p.avatar ? <img className="av" src={p.avatar} alt="" referrerPolicy="no-referrer" /> : <span className="av" aria-hidden="true">{initials}</span>}
        <span className="pmain">
          <b className="pname"><Val v={name} ph="Channel name" /></b>
          <span className="handle">{handle ? (handle.startsWith("@") ? handle : `@${handle}`) : "@handle"}</span>
          <span className="genre"><Val v={p.niche} ph="Your niche" /></span>
        </span>
        <span className="chev" aria-hidden="true" />
      </summary>
      {sections.map(([sec, title]) => (
        <section key={sec} className={`psec${editing === sec ? " editing" : ""}`} data-sec={sec} aria-labelledby={`ps-${sec}`}>
          <header>
            <h3 id={`ps-${sec}`}>{title}</h3>
            {editing !== sec && (
              <button type="button" className="edit" aria-label={`Edit ${title.toLowerCase()}`} onClick={() => (setFlash(null), setEditing(sec))}>
                Edit
              </button>
            )}
          </header>
          {editing === sec ? (
            <SectionForm sec={sec} p={p} onDone={(text) => (setEditing(""), text && setFlash({ sec, text }))} />
          ) : (
            <SectionView sec={sec} p={p} />
          )}
          {editing !== sec && flash?.sec === sec && (
            <p className="small ok" role="status">
              {flash.text}
            </p>
          )}
        </section>
      ))}
      <p className="small">Every writing prompt uses these, so changes apply to the next script.</p>
    </details>
  );
}

function SectionView({ sec, p }: { sec: Section; p: Profile }) {
  if (sec === "channel")
    return (
      <dl className="facts">
        <div><dt>Name</dt><dd><Val v={p.name} ph="Channel name" /></dd></div>
        <div><dt>Handle</dt><dd><Val v={p.handle} ph="@handle" /></dd></div>
        <div><dt>Niche</dt><dd><Val v={p.niche} ph="Your niche" /></dd></div>
        <div><dt>Audience</dt><dd><Val v={p.audience} ph="Who it's for" /></dd></div>
        <div style={{ gridColumn: "1/-1" }}><dt>Description</dt><dd className="pdesc"><Val v={p.description} ph="What every video does" /></dd></div>
      </dl>
    );
  return (
      <>
        <dl className="facts">
          <div><dt>Slots</dt><dd>{p.slots.join(", ")}</dd></div>
          <div><dt>Time zone</dt><dd>{p.timezone}</dd></div>
        </dl>
        <p className="small">One video per slot, after you approve it.</p>
      </>
  );
}

function Field({ id, label, value, max, onChange }: { id: string; label: string; value: string; max: number; onChange(v: string): void }) {
  return (
    <label htmlFor={id}>
      {label}
      <input type="text" id={id} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

/** The open form of one section. Its values live here, so a refresh never touches what's typed. */
function SectionForm({ sec, p, onDone }: { sec: Section; p: Profile; onDone(message: string): void }) {
  const [v, setV] = useState({ channel: p.name, handle: p.handle, niche: p.niche, audience: p.audience, description: p.description, timezone: p.timezone });
  const [slots, setSlots] = useState(() => toSlots(p.slots));
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const set = (k: keyof typeof v) => (x: string) => setV((o) => ({ ...o, [k]: x }));
  useEffect(() => form.current?.querySelector<HTMLElement>("input, textarea, select")?.focus(), []);

  const body = (): ProfileBody =>
    sec === "channel"
      ? { section: "channel", values: { channel: v.channel, handle: v.handle, niche: v.niche, audience: v.audience, description: v.description } }
      : { section: "posting", values: { schedule: slots.map((s) => `${s.day} ${s.time}`), timezone: v.timezone } };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr("");
    try {
      const r = await post<ApiMessage>("/api/profile", body());
      onDone(`${r.message}.`);
    } catch (x) {
      setErr(`Not saved: ${(x as Error).message}`);
      setSaving(false);
    }
  };

  return (
    <form ref={form} data-form={sec} onSubmit={submit} onKeyDown={(e) => e.key === "Escape" && onDone("")}>
      {sec === "channel" && (
        <div className="fgrid">
          <Field id="p-channel" label="Name" value={v.channel} max={80} onChange={set("channel")} />
          <Field id="p-handle" label="Handle" value={v.handle} max={60} onChange={set("handle")} />
          <Field id="p-niche" label="Niche" value={v.niche} max={120} onChange={set("niche")} />
          <Field id="p-audience" label="Audience" value={v.audience} max={200} onChange={set("audience")} />
          <label className="wide" htmlFor="p-description">
            Description
            <textarea id="p-description" rows={5} maxLength={2000} value={v.description} onChange={(e) => set("description")(e.target.value)} />
          </label>
        </div>
      )}
      {sec === "posting" && (
        <>
          <ol className="slots" id="p-slots">
            {slots.map((s) => (
              <li key={s.key}>
                <select aria-label="Day" value={s.day} onChange={(e) => setSlots((all) => all.map((x) => (x.key === s.key ? { ...x, day: e.target.value as Weekday } : x)))}>
                  {DAYS.map((d) => <option key={d}>{d}</option>)}
                </select>
                <input type="time" aria-label="Time" value={s.time} onChange={(e) => setSlots((all) => all.map((x) => (x.key === s.key ? { ...x, time: e.target.value } : x)))} />
                <button type="button" className="rm" aria-label="Remove this slot" onClick={() => setSlots((all) => all.filter((x) => x.key !== s.key))}>×</button>
              </li>
            ))}
          </ol>
          <button type="button" id="p-addslot" onClick={() => setSlots((all) => [...all, { key: slotKey++, day: "Mon", time: "19:00" }])}>
            + Add a slot
          </button>
          <Field id="p-timezone" label="Time zone" value={v.timezone} max={60} onChange={set("timezone")} />
        </>
      )}
      <div className="bar">
        <Button main type="submit" busy={saving}>Save</Button>
        <button type="button" onClick={() => onDone("")}>Cancel</button>
        <span className={`small${err ? " err" : ""}`} role="status" id={`pm-${sec}`}>{err}</span>
      </div>
    </form>
  );
}

// ---------- Video settings ----------

// The voice (engine, voices, keys, the user's own cloned voice) is in Audio settings (E18).
// E21: + the Claude model that builds the video (only the enabled ones are offered).
// E22: + the default layout of new videos (cards with a phone or monitor frame).
// E31: + the editing style and the caption style ("" in the form = the editing style's own captions, null on the API).
type Settings = Required<Pick<SettingsBody, "language" | "targetSeconds" | "layout" | "editStyle">> & { captionStyle: string };
const settingsOf = (p: Profile): Settings => ({
  language: p.language, targetSeconds: p.targetSeconds, layout: p.layout,
  editStyle: p.editStyle, captionStyle: p.captionStyle ?? "",
});
const changed = (a: Settings, b: Settings) => (Object.keys(a) as (keyof Settings)[]).filter((k) => String(a[k]) !== String(b[k]));

function VideoSettings({ p }: { p: Profile }) {
  const { visible } = useFeatures();
  const fromServer = settingsOf(p);
  const [saved, setSaved] = useState(fromServer);
  const [cur, setCur] = useState(fromServer);
  const [msg, setMsg] = useState<{ text: string; cls: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = changed(cur, saved);
  // New values from the server replace the form only while the owner has no unsaved choices.
  const serverKey = JSON.stringify(fromServer);
  useEffect(() => {
    if (changed(cur, saved).length) return;
    setSaved(fromServer);
    setCur(fromServer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverKey]);

  const pick = <K extends keyof Settings>(k: K, value: Settings[K]) => {
    setMsg(null);
    setCur((c) => ({ ...c, [k]: value }));
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!dirty.length) return;
    const change = Object.fromEntries(dirty.map((k) => [k, k === "captionStyle" && cur[k] === "" ? null : cur[k]])) as SettingsBody;
    setSaving(true);
    try {
      const r = await post<ApiMessage>("/api/settings", change);
      setSaved(cur);
      setMsg({ text: `${r.message}.`, cls: "ok" });
    } catch (x) {
      setMsg({ text: `Not saved: ${(x as Error).message}`, cls: "bad" });
    } finally {
      setSaving(false);
    }
  };
  const select = (id: string, k: keyof Settings, options: [string | number, string][]) => (
    <select id={id} data-setting={k} value={String(cur[k])} onChange={(e) => pick(k, (k === "targetSeconds" ? Number(e.target.value) : e.target.value) as never)}>
      {options.map(([v, t]) => <option key={String(v)} value={String(v)}>{t}</option>)}
    </select>
  );
  const status = dirty.length ? { text: `Unsaved changes (${dirty.length})`, cls: "warn" } : msg;

  return (
    <section className="panel" id="vset" aria-label="Video settings">
      <h3>Video settings</h3>
      <p className="small">Apply to the next new video. Videos already made keep theirs.</p>
      <form id="set-form" onSubmit={submit}>
        <dl className="facts">
          {visible("videoSettings") && (
            <>
              <div><dt><label htmlFor="set-lang">Video language</label></dt><dd>{select("set-lang", "language", [["english", "English"], ["hinglish", "Hinglish (Roman script)"]])}</dd></div>
              <div><dt><label htmlFor="set-len">Video length</label></dt><dd>{select("set-len", "targetSeconds", p.lengths.map((n) => [n, `${n} seconds`]))}</dd></div>
            </>
          )}
          {visible("videoSettings") && p.layouts.length > 1 && (
            <div style={{ gridColumn: "1/-1" }}>
              <dt id="set-layout-h">Video layout</dt>
              <dd>
                <LayoutCards id="set-layout" label="Video layout" options={p.layouts} value={cur.layout} onPick={(v) => pick("layout", v)} />
              </dd>
            </div>
          )}
          {visible("editingStyle") && p.editStyles.length > 0 && (
            <>
              <div style={{ gridColumn: "1/-1" }}>
                <dt id="set-edit-h">Editing style</dt>
                <dd>
                  <div className="choice-cards" role="radiogroup" aria-labelledby="set-edit-h" id="set-edit">
                    {p.editStyles.map((s) => (
                      <label key={s.id} className={`choice-card${cur.editStyle === s.id ? " on" : ""}`} id={`set-edit-${s.id}`}>
                        <input type="radio" name="set-edit" value={s.id} data-setting="editStyle" checked={cur.editStyle === s.id} onChange={() => pick("editStyle", s.id)} />
                        <b>{s.label}</b>
                        <span className="small">{s.blurb}</span>
                      </label>
                    ))}
                  </div>
                </dd>
              </div>
              {cur.editStyle !== "classic" && (
                <div>
                  <dt><label htmlFor="set-captions">Captions</label></dt>
                  <dd>{select("set-captions", "captionStyle", [["", "Match the editing style"], ...p.captionStyles.map((c): [string, string] => [c.id, c.label])])}</dd>
                </div>
              )}
            </>
          )}
          {visible("videoSettings") && <div style={{ gridColumn: "1/-1" }}><dt>Format</dt><dd id="p-format">{p.format}</dd></div>}
        </dl>
        <div className="bar" style={{ marginTop: 12 }}>
          <Button main type="submit" id="set-save" disabled={!dirty.length} busy={saving}>Save</Button>
          <button type="button" id="set-undo" hidden={!dirty.length} onClick={() => (setCur(saved), setMsg(null))}>Discard changes</button>
          <span className={`small${status ? ` ${status.cls}` : ""}`} id="set-msg" role="status">{status?.text ?? ""}</span>
        </div>
      </form>
    </section>
  );
}
