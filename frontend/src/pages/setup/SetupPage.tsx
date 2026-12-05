// Set up connections (#/setup): opened on the first visit while something isn't connected. Keys stay in backend/.env;
// "Sign in with Google" and "Find my chat ID" run the backend's login / telegram-id and show their output here.
import { useState, type ReactNode } from "react";
import type { ApiMessage, Command, Connections, GoogleApp, GoogleKeysBody, LogChunk, TelegramBody } from "@contract";
import { useAuth } from "../../app/Auth.tsx";
import { isOwner } from "../../lib/auth.ts";
import { useAppState } from "../../api/AppState.tsx";
import { get, post, q } from "../../api/client.ts";
import { go } from "../../app/router.ts";
import { Button } from "../../ui/Button.tsx";
import type { PageProps } from "../index.ts";

const Env = ({ children }: { children: ReactNode }) => <code>{children}</code>;
const STEPS: { k: keyof Connections; t: string; why: string; how: ReactNode[]; cmd?: [Command, string] }[] = [
  {
    k: "youtubeKey", t: "YouTube key", why: "Research: finds Shorts doing far better than usual.",
    how: [
      <>Google Cloud console → APIs &amp; Services → enable <b>YouTube Data API v3</b>.</>,
      <>Credentials → Create credentials → <b>API key</b>.</>,
      <>Add <Env>YT_API_KEY=…</Env> to <Env>.env</Env> and restart the dashboard.</>,
    ],
  },
  {
    k: "youtubeLogin", t: "YouTube login", why: "Uploads, comments and your channel's analytics.",
    how: [
      <>Credentials → Create credentials → <b>OAuth client ID</b>, type <b>Desktop app</b>.</>,
      <>Add <Env>YT_CLIENT_ID</Env> and <Env>YT_CLIENT_SECRET</Env> to <Env>.env</Env> and restart the dashboard.</>,
      <>Press <b>Sign in with Google</b>: your browser opens Google; allow access.</>,
    ],
    cmd: ["login", "Sign in with Google"],
  },
  {
    k: "telegram", t: "Telegram", why: "Each video comes to your phone to Approve, Edit, Retry or Reject. Without it, review and approve videos in Video drafts.",
    how: [
      <>In Telegram, message <b>@BotFather</b> → /newbot; copy the token.</>,
      <>Add <Env>TELEGRAM_BOT_TOKEN=…</Env> to <Env>.env</Env>, restart the dashboard, and send your bot any message.</>,
      <>Press <b>Find my chat ID</b>, then add <Env>TELEGRAM_CHAT_ID=…</Env> to <Env>.env</Env> and restart.</>,
    ],
    cmd: ["telegram-id", "Find my chat ID"],
  },
  {
    k: "googleVoice", t: "Google voice (optional)", why: "The Indian English and Hindi voices. Without it, videos use the free Kokoro voice.",
    how: [
      <>Google Cloud console → enable <b>Cloud Text-to-Speech API</b> → create an API key.</>,
      <>Add <Env>GOOGLE_TTS_API_KEY=…</Env> to <Env>.env</Env> and restart the dashboard.</>,
    ],
  },
];

/** Runs login / telegram-id and streams its output (via `show`) until it ends. */
async function runCmd(cmd: Command, show: (text: string, add?: boolean) => void, refresh: () => Promise<void> | void) {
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

export function SetupPage(props: PageProps) {
  const owner = isOwner(useAuth().me);
  return owner ? <OwnerSetup {...props} /> : <UserSetup />;
}

/** A signed-in user's own connections (E14): their YouTube channel and their Telegram bot. The app keys are the owner's. */
function UserSetup() {
  const { state, refresh } = useAppState();
  const [token, setToken] = useState("");
  const [chatId, setChatId] = useState("");
  const [note, setNote] = useState<{ text: string; cls: "ok" | "err" } | null>(null);
  const [out, setOut] = useState<string | undefined>(undefined);
  if (!state) return <section className="page band" data-page="setup" />;
  const c = state.connections;
  const done = (c.youtubeLogin ? 1 : 0) + (c.telegram ? 1 : 0);
  const save = async (body: TelegramBody) => {
    try {
      setNote({ text: (await post<ApiMessage>("/api/connections/telegram", body)).message, cls: "ok" });
      setToken("");
      setChatId("");
      await refresh();
    } catch (x) {
      setNote({ text: (x as Error).message, cls: "err" });
    }
  };
  return (
    <section className="page band" data-page="setup">
      <div className="phead">
        <div>
          <h1>Connect your accounts</h1>
          <p>Connect your YouTube channel so videos are made for it. Telegram is optional: it sends each video to your phone to approve.</p>
        </div>
      </div>
      <div id="setup">
        <p className="small" id="setup-count">{done} of 2 connected.</p>
        <ol className="steps">
          <li className={c.youtubeLogin ? "on" : "off"} data-step="youtubeLogin">
            <header>
              <span className="num" aria-hidden="true">{c.youtubeLogin ? "✓" : 1}</span>
              <h3>YouTube</h3>
              <span className="state">{c.youtubeLogin ? "Connected" : "Not connected"}</span>
            </header>
            <p className="small">Sign in with the Google account that owns your channel: your channel fills in, and uploads, comments and analytics work.</p>
            {!c.youtubeLogin && <a className="btn main" id="setup-yt-connect" href="/api/youtube/connect">Connect YouTube</a>}
          </li>
          <li className={c.telegram ? "on" : "off"} data-step="telegram">
            <header>
              <span className="num" aria-hidden="true">{c.telegram ? "✓" : 2}</span>
              <h3>Telegram (optional)</h3>
              <span className="state">{c.telegram ? "Connected" : "Not connected"}</span>
            </header>
            <ol className="how">
              <li>In Telegram, message <b>@BotFather</b> → /newbot, and copy the token. Paste it below and save.</li>
              <li>Send your new bot any message, then press <b>Find my chat ID</b> and paste the number below.</li>
            </ol>
            <form className="tgform" onSubmit={(e) => e.preventDefault()}>
              <label htmlFor="tg-token">Bot token</label>
              <input id="tg-token" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder={c.telegram ? "saved (paste to change)" : "123456789:AA…"} />
              <label htmlFor="tg-chat">Chat ID</label>
              <input id="tg-chat" type="text" inputMode="numeric" autoComplete="off" value={chatId} onChange={(e) => setChatId(e.target.value)} placeholder="123456789" />
              <div className="bar">
                <Button main id="tg-save" action={() => save({ ...(token.trim() ? { token: token.trim() } : {}), ...(chatId.trim() ? { chatId: chatId.trim() } : {}) })}>Save</Button>
                <Button id="tg-find" disabled={!!state.job} action={() => runCmd("telegram-id", (t, add) => setOut((o) => (add ? (o ?? "") + t : t)), refresh)}>Find my chat ID</Button>
                <Button id="tg-remove" onClick={(e) => !confirm("Remove your Telegram bot?") && e.preventDefault()} action={() => save({ remove: true })}>Remove</Button>
              </div>
              {note && <p className={`small ${note.cls}`} id="tg-msg" role="status">{note.text}</p>}
              <pre className="cmdout" id="out-telegram-id" hidden={out === undefined}>{out}</pre>
            </form>
          </li>
          {state.google && <GoogleAppStep g={state.google} />}
        </ol>
        <div className="bar">
          <button type="button" className="main" id="setup-done" onClick={() => (localStorage.setItem("setupDone", "1"), go("profile"))}>
            {done === 2 ? "Done" : "Skip for now"}
          </button>
        </div>
        <p className="small">Your Telegram token is stored encrypted and never shown again.</p>
      </div>
    </section>
  );
}

/** S14.9: the user's own Google app (OAuth client + API key), optional; without it the app's shared keys are used. */
function GoogleAppStep({ g }: { g: GoogleApp }) {
  const { refresh } = useAppState();
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [note, setNote] = useState<{ text: string; cls: "ok" | "err" } | null>(null);
  const [copied, setCopied] = useState(false);
  const own = g.own.oauth || g.own.apiKey;
  const save = async (body: GoogleKeysBody) => {
    try {
      setNote({ text: (await post<ApiMessage>("/api/connections/google", body)).message, cls: "ok" });
      setId("");
      setSecret("");
      setApiKey("");
      await refresh();
    } catch (x) {
      setNote({ text: (x as Error).message, cls: "err" });
    }
  };
  const filled = (v: string, k: keyof GoogleKeysBody) => (v.trim() ? { [k]: v.trim() } : {});
  return (
    <li className={own ? "on" : "off"} data-step="google">
      <header>
        <span className="num" aria-hidden="true">{own ? "✓" : 3}</span>
        <h3>Your own Google app (optional)</h3>
        <span className="state" id="google-state">{own ? "Using your own keys" : "Using the app's shared keys"}</span>
      </header>
      <p className="small">
        Connect YouTube already uploads to <b>your</b> channel with the app's keys. Your own Google app gives you your own daily YouTube quota, and you don't wait for the app to be approved by Google.
        {own && <> In use: {g.own.oauth ? "your OAuth client" : "the app's OAuth client"} · {g.own.apiKey ? "your API key" : "the app's API key"}.</>}
      </p>
      <ol className="how">
        <li><a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noreferrer">Google Cloud console</a> → create a project → enable <b>YouTube Data API v3</b> (and YouTube Analytics API).</li>
        <li>OAuth consent screen → <b>External</b> → add your own Google account under <b>Test users</b>.</li>
        <li>
          Credentials → Create credentials → <b>OAuth client ID</b>, type <b>Web application</b>, with this authorized redirect URI:{" "}
          <code id="google-redirect">{g.redirectUri}</code>{" "}
          <button type="button" className="kbtn" id="google-copy" onClick={() => void navigator.clipboard?.writeText(g.redirectUri).then(() => setCopied(true), () => undefined)}>{copied ? "Copied" : "Copy"}</button>
        </li>
        <li>Credentials → Create credentials → <b>API key</b>. Paste all three below, save, then press Connect YouTube.</li>
      </ol>
      <form className="tgform" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor="g-id">Client ID</label>
        <input id="g-id" type="text" autoComplete="off" spellCheck={false} value={id} onChange={(e) => setId(e.target.value)} placeholder={g.own.oauth ? "saved (paste to change)" : "1234567890-abc….apps.googleusercontent.com"} />
        <label htmlFor="g-secret">Client secret</label>
        <input id="g-secret" type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={g.own.oauth ? "saved (paste to change)" : "GOCSPX-…"} />
        <label htmlFor="g-key">API key</label>
        <input id="g-key" type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={g.own.apiKey ? "saved (paste to change)" : "AIza…"} />
        <div className="bar">
          <Button main id="g-save" action={() => save({ ...filled(id, "clientId"), ...filled(secret, "clientSecret"), ...filled(apiKey, "apiKey") })}>Save</Button>
          {own && <Button id="g-remove" onClick={(e) => !confirm("Remove your Google keys and use the app's shared keys? You'll connect YouTube again.") && e.preventDefault()} action={() => save({ remove: true })}>Remove</Button>}
        </div>
        {note && <p className={`small ${note.cls}`} id="g-msg" role="status">{note.text}</p>}
        <p className="small">Saved encrypted and never shown again. Changing your OAuth client disconnects YouTube: connect it again afterwards.</p>
      </form>
    </li>
  );
}

function OwnerSetup(_: PageProps) {
  const { state, refresh } = useAppState();
  const [out, setOut] = useState<Partial<Record<Command, string>>>({});
  if (!state) return <section className="page band" data-page="setup" />;
  const c = state.connections;
  const done = STEPS.filter((s) => c[s.k]).length;

  /** Runs login / telegram-id and streams its output under the step until it ends. */
  const run = (cmd: Command) => runCmd(cmd, (text, add = false) => setOut((o) => ({ ...o, [cmd]: add ? (o[cmd] ?? "") + text : text })), refresh);

  return (
    <section className="page band" data-page="setup">
      <div className="phead">
        <div>
          <h1>Connect your accounts</h1>
          <p>Shorts Agent works without these, but each one turns on a part of it. Do them in any order.</p>
        </div>
      </div>
      <div id="setup">
        <p className="small" id="setup-count">{done} of {STEPS.length} connected.</p>
        <ol className="steps">
          {STEPS.map((s, i) => (
            <li key={s.k} className={c[s.k] ? "on" : "off"} data-step={s.k}>
              <header>
                <span className="num" aria-hidden="true">{c[s.k] ? "✓" : i + 1}</span>
                <h3>{s.t}</h3>
                <span className="state">{c[s.k] ? "Connected" : "Not connected"}</span>
              </header>
              <p className="small">{s.why}</p>
              {!c[s.k] && (
                <>
                  <ol className="how">{s.how.map((h, j) => <li key={j}>{h}</li>)}</ol>
                  {s.cmd && (
                    <>
                      <Button main disabled={!!state.job} action={() => run(s.cmd![0])}>{s.cmd[1]}</Button>
                      <pre className="cmdout" id={`out-${s.cmd[0]}`} hidden={out[s.cmd[0]] === undefined}>{out[s.cmd[0]]}</pre>
                    </>
                  )}
                </>
              )}
            </li>
          ))}
        </ol>
        <div className="bar">
          <Button id="setup-check" action={refresh}>Check again</Button>
          <button type="button" className="main" id="setup-done" onClick={() => (localStorage.setItem("setupDone", "1"), go("profile"))}>
            {done === STEPS.length ? "Done" : "Skip for now"}
          </button>
        </div>
        <p className="small">Keys live only in <code>.env</code> on this computer; the dashboard shows them read-only on Profile &amp; settings.</p>
      </div>
    </section>
  );
}
