// Set up connections (/dashboard/setup): opened on the first visit while something isn't connected. Keys stay in backend/.env;
// "Sign in with Google" and "Find my chat ID" run the backend's login / telegram-id and show their output here.
import { useState, type ReactNode } from "react";
import type { Command, Connections } from "@contract";
import { AiKeys, CheckKeys, FalKey, runCmd, TelegramKeys, YouTubeKeys } from "./UserKeys.tsx";
import { sarvamChoice, voiceNow } from "../../lib/voice.ts";
import { useAuth } from "../../app/Auth.tsx";
import { keysInDb } from "../../lib/auth.ts";
import { useAppState } from "../../api/AppState.tsx";
import { go } from "../../app/router.ts";
import { Button } from "../../ui/Button.tsx";
import type { PageProps } from "../index.ts";
import { useFeatures } from "../../app/Features.tsx";

const Env = ({ children }: { children: ReactNode }) => <code>{children}</code>;
const STEPS: { k: keyof Connections; t: string; why: string; how: ReactNode[]; cmd?: [Command, string] }[] = [
  {
    k: "youtubeKey", t: "YouTube key", why: "Reads your own channel: your normal views and your genre.",
    how: [
      <>Google Cloud console → APIs &amp; Services → enable <b>YouTube Data API v3</b>.</>,
      <>Credentials → Create credentials → <b>API key</b>.</>,
      <>Add <Env>YT_API_KEY=…</Env> to <Env>.env</Env> and restart the dashboard.</>,
    ],
  },
  {
    k: "youtubeLogin", t: "YouTube login", why: "Uploads and your channel's analytics.",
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
export function SetupPage(props: PageProps) {
  return keysInDb(useAuth().me) ? <UserSetup /> : <OwnerSetup {...props} />;
}

/** One setup step (module level, so the state poll never remounts its form). */
function Step({ k, n, on, title, children }: { k: string; n: number; on: boolean; title: string; children: ReactNode }) {
  return (
    <li className={on ? "on" : "off"} data-step={k}>
      <header>
        <span className="num" aria-hidden="true">{on ? "✓" : n}</span>
        <h3>{title}</h3>
        <span className="state">{on ? "Connected" : "Not connected"}</span>
      </header>
      {children}
    </li>
  );
}

/**
 * A signed-in user's own connections (E16): their YouTube app + channel, their AI key and their Telegram bot.
 * E21: only the steps the feature config shows. With the site's keys: Connect YouTube and the AI choice, nothing else.
 */
function UserSetup() {
  const { state } = useAppState();
  const { visible } = useFeatures();
  if (!state) return <section className="page band" data-page="setup" />;
  const c = state.connections;
  const keys = visible("apiKeys");
  const ai = !state.ai.missing;
  const yt = state.youtube?.status ?? (c.youtubeLogin ? "connected" : "none");
  const voice = voiceNow(state.profile.engine, c, state.profile.clones, sarvamChoice(state.profile));
  const steps: { k: string; on: boolean; title: string; body: ReactNode; counts: boolean }[] = [
    {
      k: "youtubeLogin", on: yt === "connected", title: "YouTube", counts: true,
      body: visible("youtubeConnection") ? <YouTubeKeys state={state} /> : yt === "connected" ? (
        <p className="small" id="setup-yt">Your channel is connected.</p>
      ) : (
        <>
          <p className="small">Sign in with the Google account that owns your channel. That's all this site needs.</p>
          <a className="btn main" id="setup-yt-connect" href="/api/youtube/connect">{yt === "reconnect" ? "Reconnect YouTube" : "Connect YouTube"}</a>
        </>
      ),
    },
    ...(visible("aiWriter") ? [{ k: "ai", on: ai, title: keys ? "AI (Claude, OpenAI or Gemini)" : "AI that writes your videos", body: <AiKeys state={state} keys={keys} />, counts: true }] : []),
    ...(visible("telegramBot") ? [{ k: "telegram", on: c.telegram, title: "Telegram (optional)", body: <TelegramKeys state={state} />, counts: true }] : []),
    ...(visible("audioSettings")
      ? [{
          k: "voice", on: voice.on, title: "Voice (optional: your own cloned voice; without it, the free Kokoro voice)", counts: false,
          body: <p className="small" id="voice-now">{voice.text}. Pick the voice{keys ? ", add its key" : ""} and record your own voice in <a href="/dashboard/profile?sec=audio" id="voice-goto">Profile → Audio settings</a>.</p>,
        }]
      : []),
    ...(keys ? [{ k: "fal", on: c.falImages, title: "fal.ai (optional: pictures for the AI Faceless Story template)", body: <FalKey state={state} />, counts: false }] : []),
  ];
  const counted = steps.filter((s) => s.counts);
  const done = counted.filter((s) => s.on).length;
  return (
    <section className="page band" data-page="setup">
      <div className="phead">
        <div>
          <h1>Connect your accounts</h1>
          <p>
            {keys
              ? "Your own keys: your YouTube app and channel, and the AI that writes your videos (you pay it directly). Telegram is optional: it sends each video to your phone to approve."
              : "Connect your YouTube channel and you're ready: this site provides the AI and the voice. Review and approve each video in Video drafts."}
          </p>
        </div>
      </div>
      <div id="setup">
        <p className="small" id="setup-count">{done} of {counted.length} connected.</p>
        <ol className="steps">
          {steps.map((s, i) => (
            <Step key={s.k} k={s.k} n={i + 1} on={s.on} title={s.title}>{s.body}</Step>
          ))}
        </ol>
        {keys && <CheckKeys state={state} />}
        <div className="bar">
          <button type="button" className="main" id="setup-done" onClick={() => (localStorage.setItem("setupDone", "1"), go("profile"))}>
            {done === counted.length ? "Done" : "Skip for now"}
          </button>
        </div>
        {keys && <p className="small">Your keys are stored encrypted and never shown again in full. You can change them any time on this page.</p>}
      </div>
    </section>
  );
}

function OwnerSetup(_: PageProps) {
  const { state, refresh } = useAppState();
  const { visible } = useFeatures();
  const [out, setOut] = useState<Partial<Record<Command, string>>>({});
  if (!state) return <section className="page band" data-page="setup" />;
  const c = state.connections;
  const steps = STEPS.filter((s) => (s.k === "telegram" ? visible("telegramBot") : s.k === "youtubeKey" || s.k === "googleVoice" ? visible("apiKeys") : true)); // E21
  const done = steps.filter((s) => c[s.k]).length;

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
        <p className="small" id="setup-count">{done} of {steps.length} connected.</p>
        <ol className="steps">
          {steps.map((s, i) => (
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
            {done === steps.length ? "Done" : "Skip for now"}
          </button>
        </div>
        <p className="small">Keys live only in <code>.env</code> on this computer; the dashboard shows them read-only on Profile &amp; settings.</p>
      </div>
    </section>
  );
}
