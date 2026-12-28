// E20 · pieces shared by the landing page, sign-in and the legal pages: logo, footer, background, slim header.
import { useId, type ReactNode } from "react";
import { BRAND, NAV_LINKS, SOCIALS } from "./content.ts";
import { NEW_NAV } from "./newContent.ts";
import "./tokens.css";
import "./site.css";

export function LogoMark(): ReactNode {
  const id = useId();
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8b5cf6" />
          <stop offset=".55" stopColor="#ec4899" />
          <stop offset="1" stopColor="#fb923c" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${id})`} />
      <path d="M11 22.5V9.5l11 6.5-11 6.5Z" fill="#fff" />
      <circle cx="23.5" cy="9" r="2.6" fill="#fff" />
    </svg>
  );
}

export function Logo({ href = "/" }: { href?: string }): ReactNode {
  return (
    <a className="logo" href={href} aria-label={`${BRAND} home`}>
      <LogoMark />
      <span>{BRAND}</span>
    </a>
  );
}

export function Backdrop(): ReactNode {
  return (
    <>
      <div className="grain" aria-hidden="true" />
      <div className="blob v" aria-hidden="true" style={{ width: 620, height: 620, left: "-10%", top: -180 }} />
      <div className="blob p" aria-hidden="true" style={{ width: 520, height: 520, right: "-12%", top: 360 }} />
    </>
  );
}

const SOCIAL_ICONS: Record<(typeof SOCIALS)[number]["name"], ReactNode> = {
  YouTube: <path d="M3 8.5a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-7Zm7 .5v6l5-3-5-3Z" fill="currentColor" />,
  Instagram: (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="1.8" />
    </>
  ),
  X: <path d="M5 4h3.5l11 16H16L5 4Zm.5 16 5.6-6.4M18.5 4l-5.3 6" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" />,
  LinkedIn: <path d="M4 9h3.5v11H4V9Zm1.75-5.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4ZM10 9h3.3v1.6c.5-.9 1.7-1.8 3.4-1.8 3.4 0 3.8 2.2 3.8 5V20H17v-5.4c0-1.3 0-3-1.8-3s-2 1.4-2 2.9V20H10V9Z" fill="currentColor" />,
};

export function Footer({ home = "", isNew = false }: { home?: string; isNew?: boolean }): ReactNode {
  const socials = SOCIALS.filter((s) => s.url);
  return (
    <footer className="foot">
      <div className="wrap">
        <div className="foot-grid">
          <div className="about">
            <Logo />
            <p>{isNew ? "One idea in, a week of teaching posts out." : "AI agents that run your social media, so you can go social without the grind."}</p>
            {socials.length > 0 && (
              <div className="socials">
                {socials.map((s) => (
                  <a key={s.name} href={s.url} target="_blank" rel="noopener noreferrer" aria-label={`${BRAND} on ${s.name}`}>
                    <svg viewBox="0 0 24 24" aria-hidden="true">{SOCIAL_ICONS[s.name]}</svg>
                  </a>
                ))}
              </div>
            )}
          </div>
          <nav aria-label="Product">
            <h2>Product</h2>
            <ul>
              {(isNew ? NEW_NAV : NAV_LINKS).map((l) => (
                <li key={l.href}><a href={home + l.href}>{l.label}</a></li>
              ))}
            </ul>
          </nav>
          <nav aria-label="Account">
            <h2>Account</h2>
            <ul>
              <li><a href="/login">Sign in</a></li>
              <li><a href="/signup">Get started</a></li>
              <li><a href="/dashboard">Dashboard</a></li>
            </ul>
          </nav>
          <nav aria-label="Legal">
            <h2>Legal</h2>
            <ul>
              <li><a href="/privacy">Privacy</a></li>
              <li><a href="/terms">Terms</a></li>
              {isNew && <li><a href="/delete-data">Delete your data</a></li>}
            </ul>
          </nav>
        </div>
        <div className="foot-base">
          <span>© {new Date().getFullYear()} {BRAND}. All rights reserved.</span>
          <span>{isNew ? "Made for coaches and teachers." : "Made for creators who'd rather create."}</span>
        </div>
      </div>
    </footer>
  );
}

/** Sign-in and legal pages: the brand background, a slim header with the logo, the page, the footer. */
export function SiteFrame({ children, isNew }: { children: ReactNode; isNew?: boolean }): ReactNode {
  return (
    <div className="site">
      <a className="skip" href="#main">Skip to content</a>
      <Backdrop />
      <header className="wrap site-top">
        <Logo />
        <a className="back" href="/">← Back to home</a>
      </header>
      <main id="main">{children}</main>
      <Footer home="/" isNew={isNew} />
    </div>
  );
}
