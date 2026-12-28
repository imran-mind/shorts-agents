// Audio settings (E18): which voice speaks the videos, and everything that voice needs, in one place.
// - Kokoro: free, nothing to set.
// - Google: its English and Hinglish voices and the user's Google key.
// - Fish Audio / Sarvam: the user's key, the Fish model, and their own cloned voice. They read a paragraph aloud here;
//   the recording goes once to the provider and only the provider's id is kept.
// - Sarvam (S18.6) also has its own voices, one per video language; every voice has a Play sample button.
// Issue #104: while the voicePicker section is off (the default), the page is only "Your Voice Audio": no voice or
// model pickers, no key box and no provider names; the site's default voice speaks (SimpleAudioSettings).
// Module level (frontend rule 8): the 2 s state poll never remounts these forms or the recorder.
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ApiMessage, AppState, CloneLanguage, CloneLanguageCode, CloneProvider, KeysBody, Language, Profile, PublicModel, SecretValue, SettingsBody, VoiceCloned, VoicePreviewBody } from "@contract";
import { useAppState } from "../../api/AppState.tsx";
import { post, postAudio, postForAudio, q } from "../../api/client.ts";
import { Button } from "../../ui/Button.tsx";
import { canClone, CLONE, defaultCloneLanguage, ENGINE_NEEDS, hasClone, isEngine, readingTime, sarvamChoice, simpleVoiceNow, suggestedCloneLanguage, sarvamGroups, sarvamLabel, voiceNow, type EngineId } from "../../lib/voice.ts";
import { clock, encodeWav, level, resample } from "../../lib/wav.ts";
import { dayLabel } from "../../lib/format.ts";
import { useFeatures } from "../../app/Features.tsx";
import { current, defaultProvider, fixed, modelsOf, optionText } from "../../lib/features.ts";

type Note = { text: string; cls: "ok" | "err" | "warn" } | null;
type Choice = { engine: EngineId; fishModel: string; voice: string; hinglishVoice: string; sarvamVoice: string; sarvamHinglishVoice: string };
const choiceOf = (p: Profile): Choice => ({
  engine: isEngine(p.engine) ? p.engine : "kokoro",
  fishModel: p.fishModel,
  voice: p.voice,
  hinglishVoice: p.hinglishVoice,
  sarvamVoice: p.sarvamVoice,
  sarvamHinglishVoice: p.sarvamHinglishVoice,
});
const changed = (a: Choice, b: Choice) => (Object.keys(a) as (keyof Choice)[]).filter((k) => a[k] !== b[k]);
const voiceName = (v: string) => v.split("-").pop() ?? v; // en-IN-Chirp3-HD-Fenrir → Fenrir

const SIGNUP: Record<"google" | "fish" | "sarvam", string[]> = {
  google: ["In Google Cloud console (your project), enable the Cloud Text-to-Speech API.", "Credentials → Create credentials → API key, restrict it to the Text-to-Speech API, and paste it below. Google bills your project."],
  fish: ["Sign up at fish.audio, then open API keys (fish.audio/app/api-keys) and create a key.", "Paste it below. The S3 Pro Free model costs nothing (fair use); the Pro models bill your Fish account."],
  sarvam: ["Sign up at dashboard.sarvam.ai (new accounts get free credits) and create an API key.", "Paste it below. Sarvam bills your account per character; its own voices work right away, and cloning your voice (beta) is optional."],
};

type Props = { p: Profile; state: AppState; own: boolean };

export function AudioSettings(props: Props) {
  return useFeatures().visible("voicePicker") ? <FullAudioSettings {...props} /> : <SimpleAudioSettings p={props.p} state={props.state} />;
}

/**
 * Issue #104: the simple page: which voice speaks now, in plain words, and "Your Voice Audio" (record, play, record
 * again, remove). `p.engine` is the voice the videos really use (the site's default, or the owner's override).
 */
export function SimpleAudioSettings({ p, state }: { p: Profile; state: AppState }) {
  const { f, visible } = useFeatures();
  const needs = ENGINE_NEEDS[isEngine(p.engine) ? p.engine : "kokoro"];
  const now = simpleVoiceNow(p.engine, state.connections, p.clones);
  const keySaved = !!needs.key && !!state.connections[needs.key.conn];
  const provider = needs.clone && visible("cloneVoice") && f.cloneProviders.includes(needs.clone) ? needs.clone : null;
  return (
    <section className="panel" id="aset" aria-label="Audio settings">
      <h3>Audio settings</h3>
      <p className="small">
        Who speaks your videos. Now: <b id="a-now" className={now.on ? "ok" : ""}>{now.text}</b>
      </p>
      {provider && <CloneVoice provider={provider} name="your voice" neutral p={p} keySaved={keySaved} inUse />}
    </section>
  );
}

function FullAudioSettings({ p, state, own }: Props) {
  const { refresh } = useAppState();
  // E21: only the voices the feature config offers; a saved one that's turned off shows (and runs) as the default.
  const { f, visible } = useFeatures();
  const engines = f.voice.providers.length
    ? f.voice.providers.filter((x) => isEngine(x.id)).map((x) => ({ id: x.id as EngineId, label: p.engines.find((e) => e.id === x.id)?.label ?? x.label }))
    : p.engines.filter((e) => isEngine(e.id)).map((e) => ({ id: e.id as EngineId, label: e.label }));
  const offered = (id: string) => engines.some((e) => e.id === id);
  const fishModels = f.voice.providers.length ? modelsOf(f.voice, "fish") : p.fishModels.map((m): PublicModel => ({ ...m, default: false }));
  const keysShown = visible("apiKeys");
  const base = choiceOf(p);
  const startEngine = offered(base.engine) ? base.engine : ((defaultProvider(f.voice)?.id ?? engines[0]?.id ?? "kokoro") as EngineId);
  const fromServer: Choice = { ...base, engine: startEngine, fishModel: f.voice.providers.length ? (current(f.voice, "fish", base.fishModel) ?? base.fishModel) : base.fishModel };
  const oneEngine = fixed(engines);
  const oneFish = fixed(fishModels);
  const [saved, setSaved] = useState(fromServer);
  const [cur, setCur] = useState(fromServer);
  const [typed, setTyped] = useState<string | null>(null); // a key being typed (Change, or none saved yet)
  const [shown, setShown] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [saving, setSaving] = useState(false);
  const dirty = changed(cur, saved);
  // New values from the server replace the form only while there are no unsaved choices.
  const serverKey = JSON.stringify(fromServer);
  useEffect(() => {
    if (changed(cur, saved).length) return;
    setSaved(fromServer);
    setCur(fromServer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverKey]);

  const needs = ENGINE_NEEDS[cur.engine];
  const key = needs.key;
  const masked = key ? state.secrets.keys.find((k) => k.name === key.name && k.set)?.masked : undefined;
  const editing = !!key && own && keysShown && (!masked || typed !== null);
  const newKey = typed?.trim() ?? "";
  const now = voiceNow(p.engine, state.connections, p.clones, sarvamChoice(p));
  const keySaved = !!key && !!state.connections[key.conn];
  const status: Note = dirty.length ? { text: `Unsaved changes (${dirty.length})`, cls: "warn" } : note;

  const pick = <K extends keyof Choice>(k: K, v: Choice[K]) => {
    setNote(null);
    setCur((c) => ({ ...c, [k]: v }));
    if (k === "engine") {
      setTyped(null);
      setShown(null);
    }
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!dirty.length && !newKey) return;
    setSaving(true);
    try {
      if (key && own && newKey) await post<ApiMessage>("/api/connections/keys", { values: { [key.name]: newKey } } satisfies KeysBody);
      if (dirty.length) await post<ApiMessage>("/api/settings", Object.fromEntries(dirty.map((k) => [k, cur[k]])) as SettingsBody);
      setSaved(cur);
      setTyped(null);
      setShown(null);
      setNote({ text: dirty.length ? `Saved: ${needs.name} voices your next new video.` : `Saved: your ${key?.label ?? "settings"}.`, cls: "ok" });
      await refresh();
    } catch (x) {
      setNote({ text: `Not saved: ${(x as Error).message}`, cls: "err" });
    } finally {
      setSaving(false);
    }
  };
  const show = async () => {
    if (!key) return;
    try {
      setShown((await post<SecretValue>(`/api/secret${q({ name: key.name })}`)).value);
    } catch (x) {
      setNote({ text: (x as Error).message, cls: "err" });
    }
  };
  const removeKey = async () => {
    if (!key) return;
    try {
      await post<ApiMessage>("/api/connections/keys", { values: { [key.name]: null } } satisfies KeysBody);
      setTyped(null);
      setShown(null);
      setNote({ text: `Removed: your ${key.label}. Videos use the free Kokoro voice until you add one.`, cls: "ok" });
      await refresh();
    } catch (x) {
      setNote({ text: (x as Error).message, cls: "err" });
    }
  };

  return (
    <section className="panel" id="aset" aria-label="Audio settings">
      <h3>Audio settings</h3>
      <p className="small">
        Who speaks your videos. Now: <b id="a-now" className={now.on ? "ok" : ""}>{now.text}</b>
      </p>
      <form id="a-form" onSubmit={save}>
        <dl className="facts">
          <div style={{ gridColumn: "1/-1" }}>
            <dt><label htmlFor="a-engine">Voice</label></dt>
            <dd>
              {oneEngine ? (
                <span className="fixed" id="a-engine">{oneEngine.label}</span>
              ) : (
                <select id="a-engine" value={cur.engine} onChange={(e) => pick("engine", e.target.value as EngineId)}>
                  {engines.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
                </select>
              )}
            </dd>
          </div>
          {cur.engine === "google" && (
            <>
              <div><dt><label htmlFor="a-voice">English voice</label></dt><dd>
                <div className="vpick">
                  <select id="a-voice" value={cur.voice} onChange={(e) => pick("voice", e.target.value)}>{p.voices.english.map((v) => <option key={v} value={v}>{`${voiceName(v)} · Indian English male`}</option>)}</select>
                  <SamplePlay id="a-play-voice" engine="google" voice={cur.voice} language="english" keySaved={keySaved} />
                </div>
              </dd></div>
              <div><dt><label htmlFor="a-hvoice">Hinglish voice</label></dt><dd>
                <div className="vpick">
                  <select id="a-hvoice" value={cur.hinglishVoice} onChange={(e) => pick("hinglishVoice", e.target.value)}>{p.voices.hinglish.map((v) => <option key={v} value={v}>{`${voiceName(v)} · Hindi male`}</option>)}</select>
                  <SamplePlay id="a-play-hvoice" engine="google" voice={cur.hinglishVoice} language="hinglish" keySaved={keySaved} />
                </div>
              </dd></div>
            </>
          )}
          {cur.engine === "sarvam" && (
            <>
              <SarvamPick id="a-sarvam-voice" label="Voice for English videos" language="english" value={cur.sarvamVoice} p={p} keySaved={keySaved} onPick={(v) => pick("sarvamVoice", v)} />
              <SarvamPick id="a-sarvam-hvoice" label="Voice for Hinglish videos" language="hinglish" value={cur.sarvamHinglishVoice} p={p} keySaved={keySaved} onPick={(v) => pick("sarvamHinglishVoice", v)} />
            </>
          )}
          {cur.engine === "fish" && (
            <div style={{ gridColumn: "1/-1" }}><dt><label htmlFor="a-fish-model">Fish Audio model</label></dt><dd>
              {oneFish ? (
                <span className="fixed" id="a-fish-model">
                  {oneFish.label}
                  {oneFish.tag && <i className="tag">{oneFish.tag}</i>}
                </span>
              ) : (
                <select id="a-fish-model" value={cur.fishModel} onChange={(e) => pick("fishModel", e.target.value)}>{fishModels.map((m) => <option key={m.id} value={m.id}>{optionText(m)}</option>)}</select>
              )}
            </dd></div>
          )}
        </dl>
        {cur.engine === "kokoro" && <p className="small" id="a-kokoro">Kokoro is free and runs on the server (no sample to play here): a clear voice, but it sounds like a voice assistant. Pick Sarvam for natural Indian voices, or Fish Audio or Sarvam to speak with your own voice.</p>}
        {cur.engine === "sarvam" && p.language === "hinglish" && (
          <p className="small warn" id="a-sarvam-roman">Your Hinglish scripts are in Roman letters: Sarvam's Hindi–English mix voices read them best (play a sample first). Its Hindi voices prefer Devanagari.</p>
        )}

        {key && cur.engine !== "kokoro" && keysShown && (
          <div className="akey">
            <ol className="how">{SIGNUP[cur.engine as "google" | "fish" | "sarvam"].map((s) => <li key={s}>{s}</li>)}</ol>
            <label htmlFor="a-key">{key.label}</label>
            {own ? (
              <>
                <div className="keyrow">
                  <input
                    id="a-key"
                    type={editing ? "password" : "text"}
                    readOnly={!editing}
                    autoComplete="off"
                    spellCheck={false}
                    value={editing ? (typed ?? "") : (shown ?? masked ?? "")}
                    placeholder={key.ph}
                    onChange={(e) => setTyped(e.target.value)}
                  />
                  {!editing && (shown ? <button type="button" className="kbtn" id="a-key-hide" onClick={() => setShown(null)}>Hide</button> : <Button className="kbtn" id="a-key-show" action={show}>Show</Button>)}
                  {!editing && <button type="button" className="kbtn" id="a-key-change" onClick={() => setTyped("")}>Change</button>}
                  {editing && masked && <button type="button" className="kbtn" id="a-key-cancel" onClick={() => setTyped(null)}>Cancel</button>}
                </div>
                <span className={`ksaved${masked ? "" : " unset"}`} id="a-key-state">{masked ? "Saved in your account (encrypted)" : `No ${needs.name} key saved yet`}</span>
              </>
            ) : (
              <p className="small" id="a-key-state">{state.connections[key.conn] ? "Set in backend/.env" : `Not set: add ${key.name} to backend/.env`}</p>
            )}
          </div>
        )}

        <div className="bar" style={{ marginTop: 12 }}>
          <Button main type="submit" id="a-save" aria-label="Save audio settings" disabled={!dirty.length && !newKey} busy={saving}>Save</Button>
          {dirty.length > 0 && <button type="button" id="a-undo" onClick={() => (setCur(saved), setNote(null))}>Discard changes</button>}
          {own && keysShown && masked && !dirty.length && (
            <Button id="a-key-remove" onClick={(e) => !confirm(`Remove your ${key?.label}?`) && e.preventDefault()} action={removeKey}>Remove key</Button>
          )}
          <span className={`small${status ? ` ${status.cls}` : ""}`} id="a-msg" role="status">{status?.text ?? ""}</span>
        </div>
      </form>

      {needs.clone && visible("cloneVoice") && f.cloneProviders.includes(needs.clone) && !dirty.includes("engine") && (
        <CloneVoice provider={needs.clone} name={needs.name} p={p} keySaved={keySaved} inUse={needs.clone === "fish" || sarvamChoice({ ...p, ...cur }) === CLONE} />
      )}
      {needs.clone && visible("cloneVoice") && f.cloneProviders.includes(needs.clone) && dirty.includes("engine") && <p className="small" id="a-clone-later">Save first, then record your voice for {needs.name} here.</p>}
    </section>
  );
}

type Phase = "idle" | "recording" | "recorded" | "sending";

/** Issue #87: the last narration language picked in this browser. */
const LANG_KEY = "cloneLang";
const lastLang = (): string | null => {
  try {
    return localStorage.getItem(LANG_KEY);
  } catch {
    return null;
  }
};
/** "Hindi" / "English" for a language code, for sentences. */
const langWord = (code: CloneLanguageCode): string => (code === "hi-IN" ? "Hindi" : "English");

/**
 * The user's cloned voices at one provider: the narration language (issue #87: one clone per language), its status,
 * and the recorder that makes it.
 */
function CloneVoice({ provider, name, p, keySaved, inUse, neutral = false }: { provider: CloneProvider; name: string; p: Profile; keySaved: boolean; inUse: boolean; neutral?: boolean }) {
  const { refresh } = useAppState();
  const mine = p.clones[provider];
  const [lang, setLang] = useState<CloneLanguageCode | undefined>(() => defaultCloneLanguage(p.cloneLanguages, p.language, mine, lastLang()));
  const readIn = p.cloneLanguages.find((l) => l.code === lang) ?? p.cloneLanguages[0];
  const clone = readIn ? mine?.[readIn.code] : undefined;
  const [recordedIn, setRecordedIn] = useState<CloneLanguage | null>(null);
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [seconds, setSeconds] = useState(0);
  const [meter, setMeter] = useState(0);
  const [consent, setConsent] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [url, setUrl] = useState<string | null>(null);
  const wav = useRef<Uint8Array | null>(null);
  const rec = useRef<{ stop(): void } | null>(null);
  const limits = p.cloneSeconds;
  const want = suggestedCloneLanguage(p.language);
  const wantOffered = p.cloneLanguages.some((l) => l.code === want);

  // Leaving the page stops the microphone and frees the recording.
  useEffect(() => () => rec.current?.stop(), []);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  const start = async () => {
    setNote(null);
    if (!navigator.mediaDevices?.getUserMedia) return setNote({ text: "This browser can't record here: open the dashboard over https (or on this computer) in Chrome, Edge, Firefox or Safari.", cls: "err" });
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (x) {
      const n = (x as DOMException).name;
      return setNote({
        text: n === "NotAllowedError" ? "The browser blocked the microphone: allow it (the icon next to the address bar), then press Record again." : n === "NotFoundError" ? "No microphone found: plug one in and try again." : `The microphone didn't start: ${(x as Error).message}`,
        cls: "err",
      });
    }
    const readNow = readIn ?? null; // what the user reads while this recording runs (the select is off meanwhile)
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    const node = ctx.createScriptProcessor(4096, 1, 1);
    const chunks: Float32Array[] = [];
    let samples = 0;
    let stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      node.disconnect();
      src.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close();
      rec.current = null;
      const file = encodeWav(resample(chunks, ctx.sampleRate));
      wav.current = file;
      setRecordedIn(readNow);
      setUrl(URL.createObjectURL(new Blob([new Uint8Array(file)], { type: "audio/wav" })));
      setMeter(0);
      setPhase("recorded");
    };
    node.onaudioprocess = (e) => {
      const d = new Float32Array(e.inputBuffer.getChannelData(0));
      chunks.push(d);
      samples += d.length;
      const s = samples / ctx.sampleRate;
      setSeconds(s);
      setMeter(level(d));
      if (s >= limits.max) stop();
    };
    src.connect(node);
    node.connect(ctx.destination); // the node writes nothing to its output, so nothing is played back
    rec.current = { stop };
    wav.current = null;
    setRecordedIn(null);
    setUrl(null);
    setSeconds(0);
    setPhase("recording");
  };

  const send = async () => {
    if (!wav.current || !recordedIn) return;
    setPhase("sending");
    try {
      const r = await postAudio<VoiceCloned>(`/api/voice/clone${q({ provider, consent: "1", lang: recordedIn.code })}`, wav.current);
      setNote({ text: r.message, cls: "ok" });
      wav.current = null;
      setRecordedIn(null);
      setUrl(null);
      setPhase("idle");
      setOpen(false);
      setConsent(false);
      await refresh();
    } catch (x) {
      setNote({ text: (x as Error).message, cls: "err" });
      setPhase("recorded");
    }
  };
  const remove = async () => {
    try {
      setNote({ text: (await post<ApiMessage>(`/api/voice/remove${q({ provider, ...(readIn ? { lang: readIn.code } : {}) })}`)).message, cls: "ok" });
      await refresh();
    } catch (x) {
      setNote({ text: (x as Error).message, cls: "err" });
    }
  };

  const pickLang = (code: CloneLanguageCode) => {
    setLang(code);
    setNote(null);
    try {
      localStorage.setItem(LANG_KEY, code);
    } catch {
      /* private mode: not remembered */
    }
    if (!wav.current) setOpen(false); // a recording stays on screen, with the warning below
  };
  const mismatch = !!recordedIn && !!readIn && recordedIn.code !== readIn.code;
  const blocked = canClone(seconds, consent, limits, recordedIn, readIn);
  const recorder = open || !clone || !!wav.current;
  const word = readIn ? langWord(readIn.code) : "";
  const other = p.cloneLanguages.find((l) => l.code !== readIn?.code && mine?.[l.code]);
  const videosOf = (code: CloneLanguageCode) => (code === "hi-IN" ? "Hindi and Hinglish" : "English");
  return (
    <div className="clone" id="a-clone" data-provider={provider}>
      <h4>{provider === "sarvam" && !neutral ? "Or clone your own voice at Sarvam" : "Your Voice Audio"}</h4>
      {p.cloneLanguages.length > 1 && (
        <div className="clone-lang">
          <label htmlFor="a-clone-lang">Narration language</label>
          <select id="a-clone-lang" value={readIn?.code ?? ""} disabled={phase === "recording" || phase === "sending"} onChange={(e) => pickLang(e.target.value as CloneLanguageCode)}>
            {p.cloneLanguages.map((l) => (
              <option key={l.code} value={l.code}>{l.label}{mine?.[l.code] ? " \u2713" : ""}</option>
            ))}
          </select>
          <span className="small">The language you read in, and narrate your videos in. One voice per language.</span>
        </div>
      )}
      <p className="small" id="a-clone-state">
        {clone ? (
          <>{neutral ? "Recorded" : "Cloned"} on <b>{dayLabel(clone.at)}</b> · {word}: {inUse ? `new ${videosOf(readIn!.code)} videos speak with it.` : "pick \u201cYour cloned voice\u201d above to use it."}</>
        ) : other ? (
          <>No {word} voice yet: your {langWord(other.code)} voice speaks {videosOf(readIn!.code)} videos until you record one below.</>
        ) : neutral ? (
          "Not recorded yet: until you record your voice, videos use a free standard voice."
        ) : provider === "sarvam" ? (
          "Not cloned yet. Optional: Sarvam\u2019s own voices above work without it."
        ) : (
          "Not cloned yet: until you record it, videos use the free Kokoro voice."
        )}
      </p>
      {wantOffered && readIn?.code !== want && !mine?.[want] && hasClone(mine) && !wav.current && phase !== "recording" && (
        <p className="small warn" id="a-clone-suggest">
          Your channel's videos are in {p.language === "hinglish" ? "Hinglish" : "English"}.{" "}
          <button type="button" className="linkbtn" id="a-clone-suggest-go" onClick={() => pickLang(want)}>Create a {langWord(want)} voice clone</button> for better {langWord(want)} narration.
        </p>
      )}
      {clone && <SamplePlay id="a-play-clone" engine={provider} voice={CLONE} language={readIn?.code === "hi-IN" ? "hinglish" : "english"} keySaved={keySaved} />}
      {clone && !recorder && (
        <div className="bar">
          <button type="button" id="a-rerecord" onClick={() => setOpen(true)} disabled={!keySaved}>Record again</button>
          <Button id="a-clone-remove" onClick={(e) => !confirm(`${neutral ? `Delete your ${word} voice?` : `Delete your ${word} cloned voice at ${name}?`} ${other ? `Your ${langWord(other.code)} voice speaks every video until you record it again.` : neutral ? "Videos use a free standard voice until you record it again." : "Videos use the free Kokoro voice until you record it again."}`) && e.preventDefault()} action={remove}>Remove my {word} voice</Button>
        </div>
      )}
      {recorder && !keySaved && <p className="small warn" id="a-clone-nokey">{neutral ? "Recording your voice isn't available right now: videos use a free standard voice. Please try again later." : `Save your ${name} key above first, then record your voice here.`}</p>}
      {recorder && keySaved && (
        <div className="rec">
          <p className="small" id="a-read-time">Read this aloud at your normal pace ({readingTime(readIn?.seconds ?? Math.round(limits.min * 2))}):</p>
          <blockquote id="a-para" lang={readIn?.htmlLang} className={readIn?.script === "Devanagari" ? "deva" : undefined}>{readIn?.paragraph}</blockquote>
          {!!readIn?.tips.length && (
            <ul className="small rectips" id="a-tips" lang={readIn.htmlLang}>
              {readIn.tips.map((t) => <li key={t}>{t}</li>)}
            </ul>
          )}
          {mismatch && (
            <p className="small warn" id="a-lang-warn" role="alert">
              Your recording is in {recordedIn!.label}. Please re-record using the {readIn!.label} script, or switch back to {recordedIn!.label}.
            </p>
          )}
          <label className="check">
            <input type="checkbox" id="a-consent" checked={consent} onChange={(e) => setConsent(e.target.checked)} disabled={phase === "sending"} />
            <span>This is my own voice. I agree to send this recording to {neutral ? "our voice partner" : name} to make a private copy of my voice, used only for my videos. I can delete it here at any time.</span>
          </label>
          <div className="bar recbar">
            {phase !== "recording" ? (
              <button type="button" className="main" id="a-rec" onClick={() => void start()} disabled={phase === "sending"}>{phase === "recorded" ? "Record again" : "Record"}</button>
            ) : (
              <button type="button" className="main" id="a-stop" onClick={() => rec.current?.stop()}>Stop</button>
            )}
            <span className="rectime" id="a-time" aria-live="off">{clock(seconds)} / {clock(limits.max)}</span>
            <span className="meter" aria-hidden="true"><span style={{ width: `${Math.round(meter * 100)}%` }} /></span>
            {phase === "recording" && <span className="small recdot" id="a-recording">Recording…</span>}
          </div>
          {url && phase !== "recording" && (
            <div className="playback">
              <audio id="a-play" controls src={url} />
            </div>
          )}
          {phase !== "recording" && wav.current && (
            <div className="bar">
              <Button main id="a-clone-send" disabled={!!blocked} action={send}>Use this recording</Button>
              {clone && <button type="button" id="a-rec-cancel" onClick={() => ((wav.current = null), setRecordedIn(null), setOpen(false), setPhase("idle"), setUrl(null))}>Cancel</button>}
              {blocked && <span className="small" id="a-clone-why">{blocked}</span>}
            </div>
          )}
          {phase === "sending" && <p className="small" id="a-sending">{neutral ? "Sending your recording…" : `Sending your recording to ${name}…`}</p>}
        </div>
      )}
      {note && <p className={`small ${note.cls}`} id="a-clone-msg" role="status">{note.text}</p>}
    </div>
  );
}

/** S18.6: a Sarvam voice dropdown for one video language: the user's clone (when there is one) and Sarvam's own voices. */
function SarvamPick({ id, label, language, value, p, keySaved, onPick }: { id: string; label: string; language: Language; value: string; p: Profile; keySaved: boolean; onPick: (v: string) => void }) {
  const cloned = hasClone(p.clones.sarvam);
  return (
    <div>
      <dt><label htmlFor={id}>{label}</label></dt>
      <dd>
        <div className="vpick">
          <select id={id} value={value} onChange={(e) => onPick(e.target.value)}>
            <optgroup label="Your voice">
              <option value={CLONE} disabled={!cloned}>{cloned ? sarvamLabel(CLONE) : "Your cloned voice (record it below)"}</option>
            </optgroup>
            {sarvamGroups(language, p.sarvamVoices[language]).map((g) => (
              <optgroup key={g.label} label={g.label}>{g.ids.map((v) => <option key={v} value={v}>{sarvamLabel(v)}</option>)}</optgroup>
            ))}
          </select>
          <SamplePlay id={`${id}-play`} engine="sarvam" voice={value} language={language} keySaved={keySaved} disabled={value === CLONE && !cloned} />
        </div>
      </dd>
    </div>
  );
}

/**
 * S18.6: plays one short sentence in a voice before the user picks it, on their saved key. The sample comes from the
 * API as audio and plays from a blob: URL; the last one is freed when the next arrives or the button goes away.
 */
/** E21: the ▶ sample buttons show only while the voiceSamples section is on. */
function SamplePlay(props: VoicePreviewBody & { id: string; keySaved: boolean; disabled?: boolean }) {
  return useFeatures().visible("voiceSamples") ? <SampleButton {...props} /> : null;
}

function SampleButton({ id, engine, voice, language, keySaved, disabled }: VoicePreviewBody & { id: string; keySaved: boolean; disabled?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  const play = async () => {
    setErr(null);
    try {
      const blob = await postForAudio("/api/voice/preview", { engine, voice, language } satisfies VoicePreviewBody);
      setUrl(URL.createObjectURL(blob));
      setTimeout(() => void audio.current?.play().catch(() => undefined), 0);
    } catch (x) {
      setErr((x as Error).message);
    }
  };
  return (
    <span className="sample">
      <Button id={id} disabled={!keySaved || disabled} title={keySaved ? "Play a short sample of this voice" : "Save your key to hear samples"} action={play}>
        Play sample
      </Button>
      {url && <audio ref={audio} id={`${id}-audio`} src={url} preload="auto" />}
      {!keySaved && <span className="small">Save your key to hear samples</span>}
      {err && <span className="small err" role="status" id={`${id}-err`}>{err}</span>}
    </span>
  );
}
