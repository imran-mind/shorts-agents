// E20 · the hero: the background video (issue #110) with a dark gradient over it, and the headline, rotating word and CTAs.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { HERO } from "../content.ts";
import { Magnetic } from "../Magnetic.tsx";
import { HeroVideo } from "./HeroVideo.tsx";

function RotatingWord(): ReactNode {
  const reduce = useReducedMotion();
  const [i, setI] = useState(0);
  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => setI((n) => (n + 1) % HERO.rotating.length), 2200);
    return () => clearInterval(t);
  }, [reduce]);
  return (
    <span className="rotator" aria-hidden="true">
      <span className="tail">{HERO.rotatingLead}</span>{" "}
      <AnimatePresence mode="wait" initial={false}>
        <m.span
          key={HERO.rotating[i]}
          className="word grad-text"
          initial={{ y: "70%", opacity: 0, filter: "blur(6px)" }}
          animate={{ y: "0%", opacity: 1, filter: "blur(0px)" }}
          exit={{ y: "-70%", opacity: 0, filter: "blur(6px)" }}
          transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}
        >
          {HERO.rotating[i]}.
        </m.span>
      </AnimatePresence>
    </span>
  );
}

const rise = (d: number, fade = true) => ({
  initial: { opacity: fade ? 0 : 1, y: 22 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.7, delay: d, ease: [0.2, 0.8, 0.2, 1] as const },
});

/** True once the page has painted and the browser is idle: heavy decoration waits for it. */
export function useIdle(): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!window.requestIdleCallback) {
      const t = setTimeout(() => setIdle(true), 300);
      return () => clearTimeout(t);
    }
    const id = requestIdleCallback(() => setIdle(true), { timeout: 1200 });
    return () => cancelIdleCallback(id);
  }, []);
  return idle;
}

export function Hero(): ReactNode {
  const idle = useIdle();
  const heroEl = useRef<HTMLElement>(null);
  return (
    <section className="hero" aria-labelledby="hero-h" ref={heroEl}>
      <div className="hero-media"><HeroVideo idle={idle} hero={heroEl} /></div>
      <div className="hero-shade" aria-hidden="true" />
      <div className="wrap hero-in">
        <div className="hero-copy">
          <m.p className="eyebrow" {...rise(0)}>
            <span className="dot" aria-hidden="true" />
            {HERO.eyebrow}
          </m.p>
          <m.h1 id="hero-h" {...rise(0, false)}>
            {HERO.title[0]} <span className="grad-text">{HERO.title[1]}</span>
          </m.h1>
          <m.p className="rotate-line" {...rise(0.14)}>
            <span className="sr-only">{`${HERO.rotatingLead} ${HERO.rotating.join(", ")}.`}</span>
            <RotatingWord />
          </m.p>
          <m.p className="lead" {...rise(0.2)}>{HERO.sub}</m.p>
          <m.div className="hero-ctas" {...rise(0.28)}>
            <Magnetic>
              <a className="btn lg primary" href={HERO.primary.href} id="hero-start">
                {HERO.primary.label} <span className="arrow" aria-hidden="true">→</span>
              </a>
            </Magnetic>
            <Magnetic>
              <a className="btn lg" href={HERO.secondary.href} id="hero-how">{HERO.secondary.label}</a>
            </Magnetic>
          </m.div>
          <m.p className="hero-note" {...rise(0.36)}>{HERO.note}</m.p>
        </div>
      </div>
    </section>
  );
}
