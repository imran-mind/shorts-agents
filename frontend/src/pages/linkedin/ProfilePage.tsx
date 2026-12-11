// E36 (S36.2, issue #54): "Here's what we learned about you": setup step 2, and Profile & voice in the LinkedIn menu.
// Every field the AI captured is editable; expertise, content pillars and voice & audience too. The AI writes every
// post from this page.
import { useEffect, useState } from "react";
import type { LinkedInProfile, LiLanguage, LiPillar } from "@contract";
import { ApiFailure, get, post } from "../../api/client.ts";
import { go } from "../../app/router.ts";
import { addChip, LANGUAGES, TONES } from "../../lib/linkedin.ts";
import { Button } from "../../ui/Button.tsx";
import type { PageProps } from "../index.ts";
import { Steps } from "./Steps.tsx";

type Form = Pick<LinkedInProfile, "captured" | "expertise" | "pillars" | "voice">;

function Field({ id, label, value, onChange, wide }: { id: string; label: string; value: string; onChange: (v: string) => void; wide?: boolean }) {
  return (
    <label className={wide ? "wide" : undefined}>
      {label}
      <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function ProfileForm({ start, setup }: { start: LinkedInProfile; setup: boolean }) {
  const [f, setF] = useState<Form>({ captured: start.captured, expertise: start.expertise, pillars: start.pillars, voice: start.voice });
  const [chip, setChip] = useState("");
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const cap = (k: keyof Form["captured"]) => (v: string) => setF((x) => ({ ...x, captured: { ...x.captured, [k]: v } }));
  const pillar = (i: number, p: Partial<LiPillar>) => setF((x) => ({ ...x, pillars: x.pillars.map((q, n) => (n === i ? { ...q, ...p } : q)) }));
  const save = async () => {
    setMsg(null);
    try {
      const years = String(f.captured.years ?? "").trim();
      await post<LinkedInProfile>("/api/linkedin/profile", { ...f, captured: { ...f.captured, years: years === "" ? null : Math.max(0, Math.min(60, Math.round(Number(years)) || 0)) } });
      if (setup) go("li-rhythm", { setup: "1" });
      else setMsg({ text: "Saved", bad: false });
    } catch (e) {
      setMsg({ text: e instanceof ApiFailure || e instanceof Error ? e.message : String(e), bad: true });
    }
  };
  const c = f.captured;
  return (
    <>
      <div className="lirev">
        <div className="licard" id="li-captured">
          <div className="lihead">
            <i aria-hidden="true">{(c.name || "?").slice(0, 1).toUpperCase()}</i>
            <div>
              <b>{c.name || "Your name"}</b>
              <span>{c.headline || "Your headline"}</span>
            </div>
          </div>
          <div className="fgrid">
            <Field id="li-name" label="Name" value={c.name} onChange={cap("name")} />
            <Field id="li-headline" label="Headline" value={c.headline} onChange={cap("headline")} wide />
            <Field id="li-role" label="Role" value={c.role} onChange={cap("role")} />
            <Field id="li-company" label="Company" value={c.company} onChange={cap("company")} />
            <label>
              Experience (years)
              <input id="li-years" inputMode="numeric" value={c.years ?? ""} onChange={(e) => setF((x) => ({ ...x, captured: { ...x.captured, years: (e.target.value.replace(/\D/g, "") || null) as never } }))} />
            </label>
            <Field id="li-location" label="Location" value={c.location} onChange={cap("location")} />
            <Field id="li-industry" label="Industry" value={c.industry} onChange={cap("industry")} />
          </div>
          <label className="lilong">
            Career highlights we'll draw stories from (one per line)
            <textarea id="li-highlights" rows={4} value={c.highlights.join("\n")} onChange={(e) => setF((x) => ({ ...x, captured: { ...x.captured, highlights: e.target.value.split("\n").slice(0, 8) } }))} />
          </label>
          <a className="small" href="/dashboard/li-setup" id="li-newer">Upload a newer PDF</a>
        </div>
        <div className="licol">
          <div className="licard">
            <h2>Your expertise</h2>
            <p>From skills, roles and About</p>
            <ul className="chips" id="li-expertise">
              {f.expertise.map((s) => (
                <li key={s}>
                  {s}
                  <button type="button" aria-label={`Remove ${s}`} onClick={() => setF((x) => ({ ...x, expertise: x.expertise.filter((y) => y !== s) }))}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <form
              className="chipadd"
              onSubmit={(e) => {
                e.preventDefault();
                setF((x) => ({ ...x, expertise: addChip(x.expertise, chip) }));
                setChip("");
              }}
            >
              <label htmlFor="li-chip" className="sr">Add a skill</label>
              <input id="li-chip" value={chip} placeholder="Add a skill" onChange={(e) => setChip(e.target.value)} />
              <button type="submit" id="li-chip-add">+ Add</button>
            </form>
          </div>
          <div className="licard">
            <h2>Content pillars</h2>
            <p>What you'll post about, suggested by AI</p>
            <div id="li-pillars" className="pillars">
              {f.pillars.map((p, i) => (
                <div key={i} className="pillar">
                  <label className="sr" htmlFor={`li-pillar-${i}`}>Pillar {i + 1}</label>
                  <input id={`li-pillar-${i}`} value={p.title} onChange={(e) => pillar(i, { title: e.target.value })} />
                  <label className="sr" htmlFor={`li-pillar-note-${i}`}>What pillar {i + 1} covers</label>
                  <input id={`li-pillar-note-${i}`} className="note" value={p.note} placeholder="What these posts cover" onChange={(e) => pillar(i, { note: e.target.value })} />
                  <button type="button" aria-label={`Remove pillar ${p.title || i + 1}`} onClick={() => setF((x) => ({ ...x, pillars: x.pillars.filter((_, n) => n !== i) }))}>
                    ×
                  </button>
                </div>
              ))}
            </div>
            {f.pillars.length < 6 && (
              <button type="button" id="li-pillar-add" onClick={() => setF((x) => ({ ...x, pillars: [...x.pillars, { title: "", note: "" }] }))}>
                + Add a pillar
              </button>
            )}
          </div>
          <div className="licard">
            <h2>Voice &amp; audience</h2>
            <fieldset className="seg">
              <legend>Language</legend>
              {LANGUAGES.map(([id, name]) => (
                <label key={id}>
                  <input type="radio" name="li-lang" value={id} checked={f.voice.language === id} onChange={() => setF((x) => ({ ...x, voice: { ...x.voice, language: id as LiLanguage } }))} />
                  {name}
                </label>
              ))}
            </fieldset>
            <fieldset className="seg">
              <legend>Tone</legend>
              {TONES.map((t) => (
                <label key={t}>
                  <input type="radio" name="li-tone" value={t} checked={f.voice.tone === t} onChange={() => setF((x) => ({ ...x, voice: { ...x.voice, tone: t } }))} />
                  {t}
                </label>
              ))}
            </fieldset>
            <label className="lilong">
              Who should read your posts?
              <input id="li-audience" value={f.voice.audience} placeholder="Founders, engineers and students in India curious about AI" onChange={(e) => setF((x) => ({ ...x, voice: { ...x.voice, audience: e.target.value } }))} />
            </label>
            <label className="lilong">
              Never post about
              <input id="li-avoid" value={f.voice.avoid} placeholder="My employer's clients, politics" onChange={(e) => setF((x) => ({ ...x, voice: { ...x.voice, avoid: e.target.value } }))} />
            </label>
          </div>
        </div>
      </div>
      {msg && (
        <p className={`small${msg.bad ? " err" : ""}`} id="li-msg" role="status">
          {msg.text}
        </p>
      )}
      <div className="bar">
        {setup && (
          <a className="btnlink" href="/dashboard/li-setup">
            Back
          </a>
        )}
        <Button main id="li-save" action={save}>
          {setup ? "Looks right, next →" : "Save"}
        </Button>
      </div>
    </>
  );
}

export function ProfilePage({ params }: PageProps) {
  const [p, setP] = useState<LinkedInProfile | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    get<LinkedInProfile>("/api/linkedin/profile").then(setP, (e: unknown) => setErr(String(e instanceof Error ? e.message : e)));
  }, []);
  const setup = params.get("setup") === "1" || (p !== null && p.step !== "done");
  return (
    <section className="page band" data-page="li-profile">
      {setup && <Steps at="review" />}
      <h1>{setup ? "Here's what we learned about you" : "Profile & voice"}</h1>
      <p className="lisub">
        {p?.source === "pdf" ? "Read from your profile PDF. " : ""}Fix anything that's off: the AI writes every post from this page.
      </p>
      {err && <p className="small err" role="alert">{err}</p>}
      {p && p.source === null && (
        <p className="dempty" id="li-noprofile">
          We don't know you yet. <a href="/dashboard/li-setup">Upload your LinkedIn PDF</a> first.
        </p>
      )}
      {p && p.source !== null && <ProfileForm start={p} setup={setup} />}
    </section>
  );
}
