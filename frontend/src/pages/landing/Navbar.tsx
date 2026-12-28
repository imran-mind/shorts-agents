// E20 · the sticky navbar: logo, section anchors, Sign in + Get started; glass once the page scrolls; a menu on phones.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { NAV_LINKS } from "./content.ts";
import { Logo } from "./SiteParts.tsx";

export function Navbar({ links = NAV_LINKS, start = "Get started free" }: { links?: readonly { href: string; label: string }[]; start?: string }): ReactNode {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const burger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const on = () => setScrolled(scrollY > 8);
    on();
    addEventListener("scroll", on, { passive: true });
    return () => removeEventListener("scroll", on);
  }, []);

  // The phone menu: Escape closes it, Tab stays inside it, and a wide window closes it.
  useEffect(() => {
    if (!open) return;
    const box = menu.current;
    box?.querySelector<HTMLElement>("a")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        burger.current?.focus();
      }
      if (e.key !== "Tab" || !box) return;
      const items = [burger.current, ...box.querySelectorAll<HTMLElement>("a")].filter(Boolean) as HTMLElement[];
      const i = items.indexOf(document.activeElement as HTMLElement);
      const nextI = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === items.length - 1 ? 0 : i + 1;
      e.preventDefault();
      items[nextI]!.focus();
    };
    const wide = matchMedia("(min-width: 901px)");
    const close = () => wide.matches && setOpen(false);
    document.addEventListener("keydown", key);
    wide.addEventListener("change", close);
    return () => {
      document.removeEventListener("keydown", key);
      wide.removeEventListener("change", close);
    };
  }, [open]);

  return (
    <header className={`nav${scrolled || open ? " glass" : ""}`}>
      <div className="wrap nav-in">
        <Logo href="#top" />
        <nav aria-label="Sections">
          <ul className="nav-links">
            {links.map((l) => (
              <li key={l.href}><a href={l.href}>{l.label}</a></li>
            ))}
          </ul>
        </nav>
        <div className="nav-cta">
          <a className="btn sm hide-m" href="/login" id="nav-signin">Sign in</a>
          <a className="btn sm primary" href="/signup" id="nav-start">Get started</a>
          <button ref={burger} type="button" className="burger" id="nav-burger" aria-expanded={open} aria-controls="mnav" aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen((o) => !o)}>
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
        </div>
      </div>
      <div className="mnav" id="mnav" ref={menu} hidden={!open} onClick={(e) => (e.target as Element).closest("a") && setOpen(false)}>
        <nav aria-label="Menu">
          <ul>
            {links.map((l) => (
              <li key={l.href}><a href={l.href}>{l.label}</a></li>
            ))}
          </ul>
        </nav>
        <div className="btns">
          <a className="btn" href="/login">Sign in</a>
          <a className="btn primary" href="/signup">{start}</a>
        </div>
      </div>
    </header>
  );
}
