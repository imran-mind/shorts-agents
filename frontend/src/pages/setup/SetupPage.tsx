// Set up connections (#/setup): opened on the first visit while something isn't connected. Keys stay in backend/.env;
// "Sign in with Google" and "Find my chat ID" run the backend's login / telegram-id and show their output here.
import { useState, type ReactNode } from "react";
import type { Command, Connections, LogChunk } from "@contract";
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

export function SetupPage(_: PageProps) {
  const { state, refresh } = useAppState();
  const [out, setOut] = useState<Partial<Record<Command, string>>>({});
  if (!state) return <section className="page band" data-page="setup" />;
  const c = state.connections;
  const done = STEPS.filter((s) => c[s.k]).length;

  /** Runs login / telegram-id and streams its output under the step until it ends. */
  const run = async (cmd: Command) => {
    const show = (text: string, add = false) => setOut((o) => ({ ...o, [cmd]: add ? (o[cmd] ?? "") + text : text }));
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
  };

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
