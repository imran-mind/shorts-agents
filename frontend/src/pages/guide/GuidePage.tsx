// E28 (issue #26): the Monetization guide: how to keep AI-assisted videos original and valuable, in English and Hindi.
// Guidance only: no promise of monetization; YouTube decides. Links go to YouTube's own pages.
import { useState } from "react";
import type { PageProps } from "../index.ts";
import { GUIDE, GUIDE_LINKS, type GuideLang } from "../../lib/guide.ts";

export function GuidePage(_: PageProps) {
  const [lang, setLang] = useState<GuideLang>("en");
  const g = GUIDE[lang];
  return (
    <section className="page band" data-page="guide" id="guide" lang={lang === "hi" ? "hi" : "en"}>
      <div className="phead">
        <div>
          <h1>{g.title}</h1>
          <p>{g.lede}</p>
        </div>
      </div>
      <div className="bar" role="group" aria-label="Language">
        <button type="button" id="guide-en" aria-pressed={lang === "en"} onClick={() => setLang("en")}>English</button>
        <button type="button" id="guide-hi" aria-pressed={lang === "hi"} onClick={() => setLang("hi")}>हिंदी</button>
      </div>
      <p className="note warn" id="guide-note" role="note">{g.note}</p>
      <div className="guide-grid">
        {g.sections.map((s) => (
          <section className="panel" key={s.id} id={`guide-${s.id}`}>
            <h3>{s.title}</h3>
            <ul>
              {s.points.map((p, i) => <li key={i}>{p}</li>)}
            </ul>
          </section>
        ))}
      </div>
      <section className="panel" id="guide-links">
        <h3>{g.linksTitle}</h3>
        <ul>
          <li><a href={GUIDE_LINKS.ypp} target="_blank" rel="noopener noreferrer">{g.links.ypp}</a></li>
          <li><a href={GUIDE_LINKS.disclosure} target="_blank" rel="noopener noreferrer">{g.links.disclosure}</a></li>
          <li><a href={GUIDE_LINKS.guidelines} target="_blank" rel="noopener noreferrer">{g.links.guidelines}</a></li>
        </ul>
      </section>
    </section>
  );
}
