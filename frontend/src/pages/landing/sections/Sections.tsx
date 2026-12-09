// E20 · everything below the hero, loaded as its own chunk: before/after, how it works, features, savings, agents,
// pricing, FAQ and the final call to action. Copy lives in ../content.ts.
import { useEffect, useRef, type ReactNode } from "react";
import { animate, m, useInView, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import { AGENTS, BEFORE_AFTER, FAQ, FEATURES, FINAL_CTA, HERO, PRICING, SAVINGS, SAVINGS_NOTE, STEPS } from "../content.ts";
import { Magnetic } from "../Magnetic.tsx";

const EASE = [0.2, 0.8, 0.2, 1] as const;
/** Fades and lifts in once, when scrolled into view (only the fade with reduced motion: MotionConfig). */
const reveal = (delay = 0) => ({
  initial: { opacity: 0, y: 28 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: "0px 0px -80px 0px" },
  transition: { duration: 0.7, delay, ease: EASE },
});

function Head({ id, kicker, title, sub }: { id: string; kicker: string; title: ReactNode; sub?: string }): ReactNode {
  return (
    <m.div className="sec-head" {...reveal()}>
      <span className="kicker grad-text">{kicker}</span>
      <h2 id={id}>{title}</h2>
      {sub && <p>{sub}</p>}
    </m.div>
  );
}

const ICON: Record<string, ReactNode> = {
  spark: <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Zm6 12 .9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9L18 15Z" />,
  film: <path d="M4 5h16v14H4V5Zm4 0v14M16 5v14M4 9h4m8 0h4M4 15h4m8 0h4" />,
  calendar: <path d="M4 6h16v14H4V6Zm0 4h16M8 3v5m8-5v5m-8 6h3v3H8v-3Z" />,
  share: <path d="M18 8a3 3 0 1 0-2.8-4M6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm12 6a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8.6 13.5l6.8 4M15.4 6.5l-6.8 4" />,
  chart: <path d="M4 20V4m0 16h16M8 16l4-5 3 3 5-7" />,
  voice: <path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Zm-7 9a7 7 0 0 0 14 0M12 19v3" />,
  link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
  target: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-4a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-4a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" />,
  rocket: <path d="M5 15c-1 1-1.5 4-1.5 4s3-.5 4-1.5M9 15l-3-3c1.5-4 5-8 12-8 0 7-4 10.5-8 12l-1-1Zm5-6h.01" />,
};
const Icon = ({ name }: { name: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {ICON[name]}
  </svg>
);

function BeforeAfter(): ReactNode {
  return (
    <section className="sec" aria-labelledby="ba-h">
      <div className="wrap">
        <Head id="ba-h" kicker="The problem → the fix" title={<>Social media shouldn't be a <span className="grad-text">second job.</span></>} sub="Growing an audience takes a post every day. Making them takes hours you don't have." />
        <div className="ba">
          <m.div className="glass ba-col before" {...reveal(0)}>
            <h3>{BEFORE_AFTER.before.title} <span className="tag bad">The grind</span></h3>
            <ul>
              {BEFORE_AFTER.before.items.map((t) => (
                <li key={t}><i aria-hidden="true">✕</i>{t}</li>
              ))}
            </ul>
          </m.div>
          <m.div className="glass ba-col after" {...reveal(0.12)}>
            <h3>{BEFORE_AFTER.after.title} <span className="tag good">Frictionless</span></h3>
            <ul>
              {BEFORE_AFTER.after.items.map((t) => (
                <li key={t}><i aria-hidden="true">✓</i>{t}</li>
              ))}
            </ul>
          </m.div>
        </div>
      </div>
    </section>
  );
}

function HowItWorks(): ReactNode {
  const icons = ["link", "target", "rocket"];
  return (
    <section className="sec" id="how" aria-labelledby="how-h">
      <div className="wrap">
        <Head id="how-h" kicker="How it works" title={<>Three steps. Then it <span className="grad-text">runs itself.</span></>} />
        <ol className="steps" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {STEPS.map((s, i) => (
            <m.li key={s.n} className="glass step" {...reveal(0.15 * i)}>
              <span className="n grad-text">{s.n}</span>
              <span className="ico"><Icon name={icons[i]!} /></span>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </m.li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function TiltCard({ children, delay }: { children: ReactNode; delay: number }): ReactNode {
  const reduce = useReducedMotion();
  const rx = useSpring(useMotionValue(0), { stiffness: 200, damping: 20 });
  const ry = useSpring(useMotionValue(0), { stiffness: 200, damping: 20 });
  const move = (e: React.PointerEvent<HTMLElement>) => {
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    el.style.setProperty("--mx", `${px * 100}%`);
    el.style.setProperty("--my", `${py * 100}%`);
    if (reduce || e.pointerType !== "mouse") return;
    ry.set((px - 0.5) * 10);
    rx.set((0.5 - py) * 10);
  };
  const leave = () => {
    rx.set(0);
    ry.set(0);
  };
  return (
    <m.article className="glass feature" style={{ rotateX: rx, rotateY: ry }} onPointerMove={move} onPointerLeave={leave} {...reveal(delay)}>
      {children}
    </m.article>
  );
}

function Features(): ReactNode {
  return (
    <section className="sec" id="features" aria-labelledby="features-h">
      <div className="wrap">
        <Head id="features-h" kicker="Features" title={<>A whole social team, <span className="grad-text">in agents.</span></>} sub="Everything it takes to show up every day, handled for you." />
        <div className="features">
          {FEATURES.map((f, i) => (
            <TiltCard key={f.title} delay={0.06 * i}>
              <span className="ico"><Icon name={f.icon} /></span>
              <h3>{f.title}</h3>
              <p>{f.body}</p>
            </TiltCard>
          ))}
        </div>
      </div>
    </section>
  );
}

function Counter({ to, prefix, suffix }: { to: number; prefix: string; suffix: string }): ReactNode {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const reduce = useReducedMotion();
  const fmt = (n: number) => `${prefix}${Math.round(n).toLocaleString("en-US")}${suffix}`;
  useEffect(() => {
    const el = ref.current;
    if (!el || !inView) return;
    if (reduce) {
      el.textContent = fmt(to);
      return;
    }
    const c = animate(0, to, { duration: 1.8, ease: "easeOut", onUpdate: (v) => (el.textContent = fmt(v)) });
    return () => c.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inView, reduce, to]);
  return (
    <span className="big grad-text" ref={ref} aria-label={fmt(to)}>
      {fmt(0)}
    </span>
  );
}

function Savings(): ReactNode {
  return (
    <section className="sec" id="savings" aria-labelledby="savings-h">
      <div className="wrap">
        <Head id="savings-h" kicker="Save time · energy · money" title={<>Get your <span className="grad-text">life back.</span></>} />
        <div className="savings">
          {SAVINGS.map((s, i) => (
            <m.div key={s.key} className="glass saving" {...reveal(0.12 * i)}>
              <span className="icon" aria-hidden="true">{s.icon}</span>
              <span className="label">{s.label}</span>
              <Counter to={s.value} prefix={s.prefix} suffix={s.suffix} />
              <p>{s.detail}</p>
            </m.div>
          ))}
        </div>
        <p className="note">{SAVINGS_NOTE}</p>
      </div>
    </section>
  );
}

function Agents(): ReactNode {
  return (
    <section className="sec" id="agents" aria-labelledby="agents-h">
      <div className="wrap">
        <Head id="agents-h" kicker="Meet your AI agents" title={<>Your new team <span className="grad-text">never sleeps.</span></>} sub="Each agent owns one job, and they hand work to each other like a real team." />
        <div className="agents">
          {AGENTS.map((a, i) => (
            <m.article key={a.name} className="glass agent" {...reveal(0.1 * i)}>
              <div className={`avatar ${a.hue}`} aria-hidden="true" />
              <h3>{a.name}</h3>
              <p>{a.role}</p>
              <span className="status">On duty</span>
            </m.article>
          ))}
        </div>
      </div>
    </section>
  );
}

function Pricing(): ReactNode {
  return (
    <section className="sec" id="pricing" aria-labelledby="pricing-h">
      <div className="wrap">
        <Head id="pricing-h" kicker="Pricing" title={<>Simple plans. <span className="grad-text">Start free.</span></>} sub="Pricing is being finalized. Start free today." />
        <div className="prices">
          {PRICING.map((p, i) => (
            <m.article key={p.name} className={`glass price${p.featured ? " featured" : ""}`} {...reveal(0.1 * i)}>
              <h3>
                {p.name}
                {p.featured && <span className="tag good">Popular</span>}
              </h3>
              <div className="amount">
                {p.price === "TODO" ? "Coming soon" : <>{p.price}<small>{p.period}</small></>}
              </div>
              <p className="blurb">{p.blurb}</p>
              <ul>
                {p.features.filter((f) => !f.startsWith("TODO")).map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
              <a className={`btn${p.featured ? " primary" : ""}`} href="/signup">{p.cta}</a>
            </m.article>
          ))}
        </div>
      </div>
    </section>
  );
}

function Faq(): ReactNode {
  return (
    <section className="sec" id="faq" aria-labelledby="faq-h">
      <div className="wrap">
        <Head id="faq-h" kicker="FAQ" title={<>Questions, <span className="grad-text">answered.</span></>} />
        <div className="faq">
          {FAQ.map((f, i) => (
            <m.details key={f.q} {...reveal(0.04 * i)}>
              <summary>
                {f.q}
                <span className="pm" aria-hidden="true">+</span>
              </summary>
              <p className="a">{f.a}{f.q === "What happens to my data?" && <> <a href="/privacy">Read the privacy policy</a>.</>}</p>
            </m.details>
          ))}
        </div>
      </div>
    </section>
  );
}

function FinalCta(): ReactNode {
  return (
    <section className="sec" aria-labelledby="cta-h">
      <div className="wrap">
        <m.div className="cta-band" {...reveal()}>
          <h2 id="cta-h">{FINAL_CTA.title}</h2>
          <p>{FINAL_CTA.sub}</p>
          <Magnetic>
            <a className="btn lg primary" href={HERO.primary.href} id="cta-start">
              {FINAL_CTA.cta} <span className="arrow" aria-hidden="true">→</span>
            </a>
          </Magnetic>
        </m.div>
      </div>
    </section>
  );
}

export default function Sections(): ReactNode {
  // A visit to "/#faq" (or a footer link from another page): scroll once the sections exist.
  useEffect(() => {
    const id = location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);
  return (
    <>
      <BeforeAfter />
      <HowItWorks />
      <Features />
      <Savings />
      <Agents />
      <Pricing />
      <Faq />
      <FinalCta />
    </>
  );
}
