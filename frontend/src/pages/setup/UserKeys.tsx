// E16: a signed-in user's own keys, edited in place: their YouTube app, their AI (Claude or OpenAI, which one writes and
// with which model, what it cost this month) and their Telegram bot. Set up and Setup show the same forms.
// Keys are saved encrypted by the backend and come back only masked.
import { useState, type ReactNode } from "react";
import type { AiView, ApiMessage, AppState, Command, KeysBody, LogChunk, Provider, SecretValue, SettingsBody, UserKeyName } from "@contract";
import { useAppState } from "../../api/AppState.tsx";
import { get, post, q } from "../../api/client.ts";
import { Button } from "../../ui/Button.tsx";
import { money } from "../../lib/format.ts";
import { youtubeLine } from "../../lib/youtube.ts";
import { useFeatures } from "../../app/Features.tsx";
import { current, fixed, modelsOf, optionText } from "../../lib/features.ts";

type Note = { text: string; cls: "ok" | "err" } | null;
interface Field {
  name: UserKeyName;
  id: string;
  label: string;
  ph: string;
  secret?: boolean;
}
type Saved = Partial<Record<string, string>>; // name → masked value, for the keys this user saved

/** Starts a CLI command (e.g. telegram-id) and streams its log into `show` until it ends. */
export async function runCmd(cmd: Command, show: (text: string, add?: boolean) => void, refresh: () => Promise<void> | void) {
  show("Starting…");
  try {
    await post(`/api/cmd${q({ c: cmd })}`);
  } catch (x) {
    return show((x as Error).message);
  }
  let since = 0;
  let source = "";
  for (let i = 0; i < 300; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const b = await get<LogChunk>(`/api/log${q({ since, source })}`);
    if (b.reset || b.source !== source) show("");
    show(b.text, true);
    since = b.next;
    source = b.source;
    if (!b.live) break;
  }
  void refresh();
}

/** The masked values of the keys this user saved. */
export const savedKeys = (s: AppState): Saved => Object.fromEntries(s.secrets.keys.filter((k) => k.set).map((k) => [k.name, k.masked]));

/** Inputs for a group of keys: Save sends the filled ones, Remove (when any is saved) removes them all. */
function KeyForm({ prefix, what, fields, saved, removeAsk, extra, children }: { prefix: string; what: string; fields: Field[]; saved: Saved; removeAsk: string; extra?: ReactNode; children?: ReactNode }) {
  const { refresh } = useAppState();
  const [vals, setVals] = useState<Record<string, string>>({});
  const [note, setNote] = useState<Note>(null);
  const any = fields.some((f) => saved[f.name]);
  const send = async (values: KeysBody["values"]) => {
    try {
      setNote({ text: (await post<ApiMessage>("/api/connections/keys", { values } satisfies KeysBody)).message, cls: "ok" });
      setVals({});
      await refresh();
    } catch (x) {
      setNote({ text: (x as Error).message, cls: "err" });
    }
  };
  const filled = () => Object.fromEntries(fields.flatMap((f) => (vals[f.name]?.trim() ? [[f.name, vals[f.name]!.trim()]] : [])));
  return (
    <form className="tgform" onSubmit={(e) => e.preventDefault()}>
      {fields.map((f) => (
        <div key={f.name} className="kfield" data-key={f.name}>
          <label htmlFor={f.id}>{f.label}</label>
          <input id={f.id} type={f.secret ? "password" : "text"} autoComplete="off" spellCheck={false} value={vals[f.name] ?? ""} onChange={(e) => setVals((v) => ({ ...v, [f.name]: e.target.value }))} placeholder={saved[f.name] ? "saved (paste to change)" : f.ph} />
          <span className={`ksaved${saved[f.name] ? "" : " unset"}`} id={`${f.id}-saved`}>{saved[f.name] ? `Saved: ${saved[f.name]}` : "not set"}</span>
        </div>
      ))}
      <div className="bar">
        <Button main id={`${prefix}-save`} aria-label={`Save ${what}`} action={() => send(filled())}>Save</Button>
        {extra}
        {any && <Button id={`${prefix}-remove`} aria-label={`Remove ${what}`} onClick={(e) => !confirm(removeAsk) && e.preventDefault()} action={() => send(Object.fromEntries(fields.filter((f) => saved[f.name]).map((f) => [f.name, null])))}>Remove</Button>}
      </div>
      {note && <p className={`small ${note.cls}`} id={`${prefix}-msg`} role="status">{note.text}</p>}
      {children}
    </form>
  );
}

const GOOGLE: Field[] = [
  { name: "YT_CLIENT_ID", id: "g-id", label: "Client ID", ph: "1234567890-abc….apps.googleusercontent.com" },
  { name: "YT_CLIENT_SECRET", id: "g-secret", label: "Client secret", ph: "GOCSPX-…", secret: true },
  { name: "YT_API_KEY", id: "g-key", label: "API key", ph: "AIza…", secret: true },
];
const FAL: Field[] = [{ name: "FAL_KEY", id: "fal-key", label: "fal.ai API key", ph: "Paste your fal.ai key", secret: true }];
const TELEGRAM: Field[] = [
  { name: "TELEGRAM_BOT_TOKEN", id: "tg-token", label: "Bot token", ph: "123456789:AA…", secret: true },
  { name: "TELEGRAM_CHAT_ID", id: "tg-chat", label: "Chat ID", ph: "123456789" },
];

/** E43: the user's own fal.ai key, for the AI Faceless Story's pictures (only on a site where users bring their keys). */
export function FalKey({ state }: { state: AppState }) {
  return (
    <>
      <ol className="how">
        <li>Sign up at <a href="https://fal.ai/dashboard/keys" target="_blank" rel="noreferrer">fal.ai</a>, add a little credit, and create an API key.</li>
        <li>Paste it below. The pictures cost about $0.06 a video, billed to your fal.ai account. Without a key, videos use a rotating style.</li>
      </ol>
      <KeyForm prefix="fal" what="fal.ai key" fields={FAL} saved={savedKeys(state)} removeAsk="Remove your fal.ai key? The AI Faceless Story needs it." />
    </>
  );
}

/**
 * YouTube. E19: when the site has its own YouTube app, a user only presses Connect YouTube; their own Google app is
 * optional, under "Advanced" (their own quota). Without one (a server someone runs for themselves), their own app first.
 */
export function YouTubeKeys({ state }: { state: AppState }) {
  const g = state.google;
  const connected = state.connections.youtubeLogin;
  if (!g?.shared) return <OwnGoogleApp state={state} />;
  return (
    <>
      <p className="small" id="google-state">{youtubeLine(g, connected)}</p>
      {!connected && (
        <div className="bar">
          <a className="btn main" id="keys-yt-connect" href="/api/youtube/connect">Connect YouTube</a>
        </div>
      )}
      <details className="advanced" id="google-advanced" open={g.using === "own"}>
        <summary>Advanced: use your own Google app</summary>
        <p className="small">Only if you want your own YouTube quota instead of a share of the site's. Saving your own app disconnects YouTube: connect it again afterwards.</p>
        <OwnGoogleApp state={state} inAdvanced />
      </details>
    </>
  );
}

/** The user's own Google app (made once in their Google Cloud project): the guide, the keys, then Connect YouTube. */
function OwnGoogleApp({ state, inAdvanced = false }: { state: AppState; inAdvanced?: boolean }) {
  const [copied, setCopied] = useState(false);
  const g = state.google;
  const saved = savedKeys(state);
  const redirect = g?.redirectUri ?? "";
  return (
    <>
      {!inAdvanced && <p className="small" id="google-state">{youtubeLine(g, state.connections.youtubeLogin)}</p>}
      <ol className="how" id="google-guide">
        <li>In the <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">Google Cloud console</a>, create a project (it's free; Google may ask for a billing account only for the voice).</li>
        <li>
          <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noreferrer">APIs &amp; Services → Library</a>: enable <b>YouTube Data API v3</b> and <b>YouTube Analytics API</b> (and <b>Cloud Text-to-Speech API</b> if you want the Google voice).
        </li>
        <li>
          <b>OAuth consent screen</b>: user type <b>External</b>, your app name and email. Then under <b>Audience</b> press <b>Publish app</b> so it says <b>In production</b>: an app left in
          "Testing" makes Google end your YouTube login every 7 days. Google may warn "Google hasn't verified this app" when you connect: it's your own app, so choose Advanced → Continue.
        </li>
        <li>
          Credentials → <b>OAuth client ID</b>, type <b>Web application</b>, with this authorized redirect URI:{" "}
          <code id="google-redirect">{redirect}</code>{" "}
          <button type="button" className="kbtn" id="google-copy" onClick={() => void navigator.clipboard?.writeText(redirect).then(() => setCopied(true), () => undefined)}>{copied ? "Copied" : "Copy"}</button>
        </li>
        <li>Credentials → <b>Create credentials → API key</b> (restrict it to the YouTube Data API v3).</li>
        <li>Paste the client ID, client secret and API key below and save, press <b>Connect YouTube</b>, then <b>Check my keys</b>.</li>
      </ol>
      <KeyForm prefix="g" what="YouTube keys" fields={GOOGLE} saved={saved} removeAsk="Remove your YouTube app keys? YouTube is disconnected too.">
        <p className="small">Saved encrypted and never shown again. A new OAuth client disconnects YouTube: connect it again afterwards.</p>
      </KeyForm>
      {!inAdvanced && (
        <div className="bar">
          {state.connections.youtubeLogin ? (
            <span className="small">YouTube connected.</span>
          ) : (
            <a className={`btn${g?.own.oauth ? " main" : ""}`} id="keys-yt-connect" href="/api/youtube/connect">Connect YouTube</a>
          )}
        </div>
      )}
    </>
  );
}

/** Check my keys (E17): the check-keys job tests each saved key with one cheap call and prints a line per key. */
export function CheckKeys({ state }: { state: AppState }) {
  const { refresh } = useAppState();
  const [out, setOut] = useState<string | undefined>(undefined);
  return (
    <div className="checkkeys">
      <div className="bar">
        <Button id="keys-check" disabled={!!state.job} action={() => runCmd("check-keys", (t, add) => setOut((o) => (add ? (o ?? "") + t : t)), refresh)}>Check my keys</Button>
        <span className="small">Tests each key you saved with one small call, and says what to fix.</span>
      </div>
      <pre className="cmdout" id="out-check-keys" hidden={out === undefined}>{out}</pre>
    </div>
  );
}

/** The AI: which one writes (and its model), the user's keys, and this month's spend. */
export function AiKeys({ state, keys = true }: { state: AppState; keys?: boolean }) {
  const ai = state.ai;
  return (
    <>
      <AiForm ai={ai} saved={keys ? savedKeys(state) : null} />
      <p className="small" id="ai-spend">This month: {money(ai.spend.claude)} Claude · {money(ai.spend.openai)} OpenAI · {money(ai.spend.gemini)} Gemini</p>
      {ai.claudeLogin && ai.provider === "claude" && (
        <p className="small" id="ai-local">Running locally: Claude uses this computer's Claude login, not your key. The hosted site uses your key.</p>
      )}
      {ai.missing && <p className="small err" id="ai-missing" role="status">{ai.missing}</p>}
      {keys && <p className="small">Video edits and the frame check always use Claude: without a Claude key the frame check is skipped.</p>}
    </>
  );
}

const AI_NAME: Record<Provider, string> = { claude: "Claude", openai: "OpenAI", gemini: "Gemini" };
const AI_KEY: Record<Provider, { name: UserKeyName; label: string; ph: string }> = {
  claude: { name: "ANTHROPIC_API_KEY", label: "Claude API key", ph: "sk-ant-…" },
  openai: { name: "OPENAI_API_KEY", label: "OpenAI API key", ph: "sk-…" },
  gemini: { name: "GEMINI_API_KEY", label: "Gemini API key", ph: "AIza…" },
};

/** E21: the settings body for a writer choice. */
const writerBody = (provider: Provider, model: string): SettingsBody =>
  provider === "openai" ? { provider, openaiModel: model } : provider === "gemini" ? { provider, geminiModel: model } : { provider, claudeModel: model };

/**
 * Which AI writes (a dropdown), its model, and the key of the AI picked: a saved key shows masked (Show reveals it on
 * this computer; Change types a new one), no key = an empty box. One Save stores the key, then the choice.
 * saved = null: login off (keys are in .env), so no key box. Module level: the state poll never remounts it.
 */
function AiForm({ ai, saved }: { ai: AiView; saved: Saved | null }) {
  const { refresh } = useAppState();
  const [edit, setEdit] = useState<{ provider: Provider; model: string } | null>(null);
  const [typed, setTyped] = useState<Partial<Record<UserKeyName, string>>>({}); // a key being typed (Change, or none saved)
  const [shown, setShown] = useState<Partial<Record<UserKeyName, string>>>({});
  const [note, setNote] = useState<Note>(null);
  // E21: only what the feature config offers; a saved choice that's no longer offered shows (and runs) as the default.
  const { f } = useFeatures();
  const offered = f.writer.providers.length ? f.writer.providers : (Object.keys(AI_NAME) as Provider[]).map((id) => ({ id, label: AI_NAME[id], default: id === "claude", models: [] }));
  const startProvider = (offered.find((p) => p.id === ai.provider) ?? offered.find((p) => p.default) ?? offered[0])!.id as Provider;
  const modelFor = (p: Provider) => current(f.writer, p, ai.models[p]) ?? ai.models[p];
  const cur = edit ?? { provider: startProvider, model: modelFor(startProvider) };
  const models = modelsOf(f.writer, cur.provider);
  const oneProvider = fixed(offered);
  const oneModel = fixed(models);
  const key = AI_KEY[cur.provider];
  const masked = saved?.[key.name];
  const editing = !masked || typed[key.name] !== undefined;
  const newKey = typed[key.name]?.trim() ?? "";
  const say = (text: string, cls: "ok" | "err" = "ok") => setNote({ text, cls });
  const pick = (provider: Provider) => setEdit({ provider, model: modelFor(provider) });
  const forget = (name: UserKeyName) => {
    setTyped(({ [name]: _, ...rest }) => rest);
    setShown(({ [name]: _, ...rest }) => rest);
  };
  const show = async () => {
    try {
      const r = await post<SecretValue>(`/api/secret${q({ name: key.name })}`);
      setShown((s) => ({ ...s, [key.name]: r.value }));
    } catch (x) {
      say((x as Error).message, "err");
    }
  };
  const save = async () => {
    try {
      if (saved && newKey) await post<ApiMessage>("/api/connections/keys", { values: { [key.name]: newKey } } satisfies KeysBody);
      if (edit) {
        await post<ApiMessage>("/api/settings", writerBody(cur.provider, cur.model.trim()));
      }
      forget(key.name);
      setEdit(null);
      say(edit ? `Saved: ${AI_NAME[cur.provider]} (${cur.model.trim()}) writes your next videos` : `Saved: your ${key.label}`);
      await refresh();
    } catch (x) {
      say((x as Error).message, "err");
    }
  };
  const remove = async () => {
    try {
      await post<ApiMessage>("/api/connections/keys", { values: { [key.name]: null } } satisfies KeysBody);
      forget(key.name);
      say(`Removed: your ${key.label}`);
      await refresh();
    } catch (x) {
      say((x as Error).message, "err");
    }
  };
  return (
    <form className="tgform" id="ai-choice" onSubmit={(e) => e.preventDefault()}>
      <label htmlFor="ai-provider">Which AI writes your videos</label>
      {oneProvider ? (
        <span className="fixed" id="ai-provider">{oneProvider.label}</span>
      ) : (
        <select id="ai-provider" value={cur.provider} onChange={(e) => pick(e.target.value as Provider)}>
          {offered.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      )}
      <label htmlFor="ai-model">Model</label>
      {oneModel ? (
        <span className="fixed" id="ai-model">
          {oneModel.label}
          {oneModel.tag && <i className="tag">{oneModel.tag}</i>}
        </span>
      ) : models.length ? (
        <select id="ai-model" value={cur.model} onChange={(e) => setEdit({ ...cur, model: e.target.value })}>
          {models.map((m) => <option key={m.id} value={m.id}>{optionText(m)}</option>)}
        </select>
      ) : (
        <span className="fixed" id="ai-model">{cur.model}</span>
      )}
      {saved && (
        <>
          <label htmlFor="ai-key">{key.label}</label>
          <div className="keyrow">
            <input
              id="ai-key"
              type={editing ? "password" : "text"}
              readOnly={!editing}
              autoComplete="off"
              spellCheck={false}
              value={editing ? (typed[key.name] ?? "") : (shown[key.name] ?? masked)}
              placeholder={key.ph}
              onChange={(e) => setTyped((t) => ({ ...t, [key.name]: e.target.value }))}
            />
            {!editing &&
              (shown[key.name] ? (
                <button type="button" className="kbtn" id="ai-key-hide" onClick={() => setShown(({ [key.name]: _, ...rest }) => rest)}>Hide</button>
              ) : (
                <Button className="kbtn" id="ai-key-show" action={show}>Show</Button>
              ))}
            {!editing && <button type="button" className="kbtn" id="ai-key-change" onClick={() => setTyped((t) => ({ ...t, [key.name]: "" }))}>Change</button>}
            {editing && masked && <button type="button" className="kbtn" id="ai-key-cancel" onClick={() => forget(key.name)}>Cancel</button>}
          </div>
          <span className={`ksaved${masked ? "" : " unset"}`} id="ai-key-state">{masked ? "Saved in your account (encrypted)" : `No ${AI_NAME[cur.provider]} key saved yet`}</span>
        </>
      )}
      <div className="bar">
        <Button main id="ai-save" aria-label="Save AI" disabled={!edit && !newKey} action={save}>Save</Button>
        {masked && <Button id="ai-remove" aria-label="Remove AI key" onClick={(e) => !confirm(`Remove your ${key.label}?`) && e.preventDefault()} action={remove}>Remove key</Button>}
      </div>
      {note && <p className={`small ${note.cls}`} id="ai-msg" role="status">{note.text}</p>}
    </form>
  );
}

/** Telegram: the user's own bot; Find my chat ID reads the bot's latest message. */
export function TelegramKeys({ state }: { state: AppState }) {
  const { refresh } = useAppState();
  const [out, setOut] = useState<string | undefined>(undefined);
  return (
    <>
      <ol className="how">
        <li>In Telegram, message <b>@BotFather</b> → /newbot, and copy the token. Paste it below and save.</li>
        <li>Send your new bot any message, then press <b>Find my chat ID</b> and paste the number below.</li>
      </ol>
      <KeyForm
        prefix="tg"
        what="Telegram"
        fields={TELEGRAM}
        saved={savedKeys(state)}
        removeAsk="Remove your Telegram bot?"
        extra={<Button id="tg-find" disabled={!!state.job} action={() => runCmd("telegram-id", (t, add) => setOut((o) => (add ? (o ?? "") + t : t)), refresh)}>Find my chat ID</Button>}
      >
        <pre className="cmdout" id="out-telegram-id" hidden={out === undefined}>{out}</pre>
      </KeyForm>
    </>
  );
}
