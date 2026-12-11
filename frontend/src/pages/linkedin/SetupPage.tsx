// E36 (S36.1, issue #53): "Tell us who you are on LinkedIn": the profile PDF (recommended) or a few typed lines.
// The AI reads it once; the next step shows what it captured. Connect with LinkedIn comes with S36.3.
import { useRef, useState, type DragEvent } from "react";
import type { LinkedInProfile } from "@contract";
import { ApiFailure, post, postPdf } from "../../api/client.ts";
import { go } from "../../app/router.ts";
import { pdfProblem } from "../../lib/linkedin.ts";
import { Button } from "../../ui/Button.tsx";
import type { PageProps } from "../index.ts";
import { Steps } from "./Steps.tsx";

const message = (e: unknown) => (e instanceof ApiFailure || e instanceof Error ? e.message : String(e));

export function SetupPage(_: PageProps) {
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [typed, setTyped] = useState("");
  const input = useRef<HTMLInputElement>(null);

  async function upload(file: File | undefined) {
    if (!file || busy) return;
    const bad = pdfProblem(file);
    if (bad) return setMsg({ text: bad, bad: true });
    setBusy(true);
    setMsg({ text: `Reading ${file.name}… this takes about half a minute`, bad: false });
    try {
      await postPdf<LinkedInProfile>("/api/linkedin/profile/pdf", file);
      go("li-profile", { setup: "1" });
    } catch (e) {
      setMsg({ text: message(e), bad: true });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void upload(e.dataTransfer.files[0]);
  };

  return (
    <section className="page band lisetup" data-page="li-setup">
      <Steps at="profile" />
      <h1>Tell us who you are on LinkedIn</h1>
      <p className="lisub">We read your experience once and learn your expertise, topics and voice. Every post is written from this, so the more we know, the more it sounds like you.</p>
      <div className="licards">
        <div className="licard main">
          <h2>
            Upload profile PDF <em className="tag">Recommended</em>
          </h2>
          <p>Gives us your full experience, skills, education and About section.</p>
          <label
            className={`lidrop${over ? " over" : ""}`}
            id="li-drop"
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={drop}
          >
            <b>{busy ? "Reading your profile…" : "Drop Profile.pdf here"}</b>
            <span>or click to choose · PDF up to 5 MB</span>
            <input ref={input} id="li-pdf" type="file" accept="application/pdf,.pdf" disabled={busy} onChange={(e) => void upload(e.target.files?.[0])} />
          </label>
          <details className="lihelp">
            <summary>How do I get this PDF?</summary>
            <p>On LinkedIn, open your profile → Resources (or More) → Save to PDF. It downloads as Profile.pdf.</p>
          </details>
        </div>
        <div className="licard">
          <h2>Or write a few lines</h2>
          <p>No PDF handy? Tell us your role, what you do and what you've built.</p>
          <label htmlFor="li-typed" className="sr">Your work, in a few lines</label>
          <textarea id="li-typed" rows={6} maxLength={4000} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="I'm a staff engineer at … in Pune. I lead … and recently …" />
          <Button
            id="li-typed-go"
            disabled={busy || typed.trim().length < 40}
            action={async () => {
              setMsg(null);
              try {
                await post<LinkedInProfile>("/api/linkedin/profile/typed", { text: typed });
                go("li-profile", { setup: "1" });
              } catch (e) {
                setMsg({ text: message(e), bad: true });
              }
            }}
          >
            Use these lines
          </Button>
        </div>
      </div>
      {msg && (
        <p className={`small${msg.bad ? " err" : ""}`} id="li-msg" role="status">
          {msg.text}
        </p>
      )}
      <p className="small lifoot">We store your profile and preferences in your Let's Go Social account only. The PDF is deleted as soon as it's read. You can edit or delete what we keep any time in Profile &amp; voice.</p>
    </section>
  );
}
