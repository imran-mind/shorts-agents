// Login (E13): your email, then the 6-digit code it receives. E20: on /login and /signup (the same code flow creates
// the account), on the brand background; ids and the flow are unchanged.
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ApiMessage, AuthRequestBody, AuthSignedIn, AuthVerifyBody } from "@contract";
import { post } from "../../api/client.ts";
import { cleanCode, cleanEmail, resendLabel, secondsLeft } from "../../lib/auth.ts";
import { Button } from "../../ui/Button.tsx";
import { SiteFrame } from "../landing/SiteParts.tsx";

type Note = { text: string; cls: "ok" | "err" } | null;

type Props = { onSignedIn: (email: string) => void; mode?: "login" | "signup" };

export function LoginPage(props: Props) {
  return (
    <SiteFrame>
      <div className="wrap auth" data-page="login">
        <LoginForm {...props} />
      </div>
    </SiteFrame>
  );
}

/** The email-code form (also the small second choice on the new sign-in screen). */
export function LoginForm({ onSignedIn, mode = "login", heading: H = "h1" }: Props & { heading?: "h1" | "h2" }) {
  const signup = mode === "signup";
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState(""); // step 2 once a code went out
  const [code, setCode] = useState("");
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const codeBox = useRef<HTMLInputElement>(null);
  const left = sentTo ? secondsLeft(sentAt, now) : 0;

  useEffect(() => {
    document.title = `${signup ? "Create your account" : "Sign in"} · Let's Go Social`;
  }, [signup]);
  useEffect(() => {
    if (!sentTo) return;
    codeBox.current?.focus();
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sentTo]);

  async function send(to: string) {
    const clean = cleanEmail(to);
    if (!clean) return setNote({ text: "Type a valid email address", cls: "err" });
    try {
      const r = await post<ApiMessage>("/api/auth/request", { email: clean } satisfies AuthRequestBody);
      setSentTo(clean);
      setSentAt(Date.now());
      setNow(Date.now());
      setCode("");
      setNote({ text: r.message, cls: "ok" });
    } catch (x) {
      setNote({ text: (x as Error).message, cls: "err" });
    }
  }

  async function verify() {
    if (code.length !== 6) return setNote({ text: "The code is 6 digits", cls: "err" });
    try {
      const r = await post<AuthSignedIn>("/api/auth/verify", { email: sentTo, code } satisfies AuthVerifyBody);
      onSignedIn(r.email);
    } catch (x) {
      setNote({ text: (x as Error).message, cls: "err" });
      setCode("");
      codeBox.current?.focus();
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    void (sentTo ? verify() : send(email)).finally(() => setBusy(false));
  };

  return (
        <form className="card" id="login" onSubmit={submit} noValidate aria-labelledby="login-h">
          <H id="login-h">{signup ? "Create your account" : "Sign in"}</H>
          {!sentTo ? (
            <>
              <p className="lead">{signup ? "Your AI agents are one email away. We send you a 6-digit code. No password." : "We email you a 6-digit code. No password."}</p>
              <label htmlFor="login-email">Email</label>
              <input id="login-email" type="email" autoComplete="email" inputMode="email" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@gmail.com" />
              <Button main type="submit" id="b-send-code" busy={busy} busyLabel="Sending…">Send code</Button>
            </>
          ) : (
            <>
              <p className="lead">
                Type the code we sent to <b id="login-to">{sentTo}</b>. It works once, for 10 minutes.
              </p>
              <label htmlFor="login-code">Code</label>
              <input
                id="login-code"
                ref={codeBox}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={7}
                required
                value={code}
                onChange={(e) => setCode(cleanCode(e.target.value))}
                placeholder="123456"
              />
              <Button main type="submit" id="b-verify" busy={busy} busyLabel="Checking…">Verify</Button>
              <div className="bar">
                <Button id="b-resend" disabled={left > 0 || busy} action={() => send(sentTo)}>{resendLabel(left)}</Button>
                <Button
                  id="b-other-email"
                  disabled={busy}
                  onClick={() => {
                    setSentTo("");
                    setCode("");
                    setNote(null);
                  }}
                >
                  Use another email
                </Button>
              </div>
            </>
          )}
          <p className={["small", note?.cls ?? ""].join(" ")} id="login-msg" role="status">{note?.text ?? ""}</p>
          <p className="small switch">{signup ? <>Already have an account? <a href="/login">Sign in</a></> : <>New here? <a href="/signup">Create your account</a></>}</p>
          <nav className="small legal-links" aria-label="Legal">
            <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a>
          </nav>
        </form>
  );
}
