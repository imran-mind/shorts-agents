// S46.5 (#268): the landing page while the new app is on. Same styles as LandingPage, plain sections, no hero video.
import { useEffect, type ReactNode } from "react";
import { Backdrop, Footer } from "./SiteParts.tsx";
import { Navbar } from "./Navbar.tsx";
import { NEW_FAQ, NEW_FEATURES, NEW_HERO, NEW_NAV, NEW_STEPS, TITLE } from "./newContent.ts";
import "./landing.css";

export default function NewLanding({ price }: { price: string | null }): ReactNode {
  useEffect(() => {
    document.title = TITLE;
  }, []);
  const start = (
    <a className="btn lg primary" href="/signup">Get started</a>
  );
  return (
    <div className="site landing" id="top">
      <a className="skip" href="#main">Skip to content</a>
      <Backdrop />
      <Navbar links={NEW_NAV} start="Get started" />
      <main id="main">
        <section className="sec" aria-labelledby="hero-h" style={{ paddingTop: 140 }}>
          <div className="wrap sec-head">
            <span className="kicker grad-text">{NEW_HERO.eyebrow}</span>
            <h1 id="hero-h">{NEW_HERO.title[0]} <span className="grad-text">{NEW_HERO.title[1]}</span></h1>
            <p>{NEW_HERO.sub}</p>
            {price && <p>Plans from {price} a month.</p>}
            <p>{start}</p>
          </div>
        </section>
        <section className="sec" id="how" aria-labelledby="how-h">
          <div className="wrap">
            <div className="sec-head"><h2 id="how-h">How it works</h2></div>
            <ol className="steps" style={{ listStyle: "none", padding: 0, margin: 0 }}>
              {NEW_STEPS.map((s, i) => (
                <li key={s.title} className="glass step">
                  <span className="n grad-text">{i + 1}</span>
                  <h3>{s.title}</h3>
                  <p>{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>
        <section className="sec" id="features" aria-labelledby="features-h">
          <div className="wrap">
            <div className="sec-head"><h2 id="features-h">What you get</h2></div>
            <div className="features">
              {NEW_FEATURES.map((f) => (
                <article key={f.title} className="glass feature">
                  <h3>{f.title}</h3>
                  <p>{f.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
        <section className="sec" id="faq" aria-labelledby="faq-h">
          <div className="wrap">
            <div className="sec-head"><h2 id="faq-h">Questions</h2></div>
            <div className="faq">
              {NEW_FAQ.map((f) => (
                <details key={f.q}>
                  <summary>{f.q}<span className="pm" aria-hidden="true">+</span></summary>
                  <p className="a">{f.a}{f.q.includes("delete") && <> <a href="/delete-data">Delete your data</a>.</>}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>
      <Footer isNew />
    </div>
  );
}
