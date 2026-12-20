// E20 / issue #110 · the hero background video. The poster is the LCP image. The video mounts after the page is idle,
// plays muted and looped, pauses when the hero is off screen or the tab is hidden, and the poster stays for reduced
// motion, data saver, slow connections, blocked autoplay and load errors.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useReducedMotion } from "motion/react";

const BASE = (import.meta.env.VITE_HERO_MEDIA_BASE as string | undefined) ?? "/hero-media";
const PHONE = "(max-width: 767px)"; // the phone video and poster: the full frame across the width, so no text is cut
const KEY = "hero-video-paused";

type NetInfo = { saveData?: boolean; effectiveType?: string };

/** True when the visitor asked to save data or is on a slow connection. */
export function isSlowOrSaving(): boolean {
  const c = (navigator as Navigator & { connection?: NetInfo }).connection;
  return !!c && (c.saveData === true || /(^|-)(2g|3g)$/.test(c.effectiveType ?? ""));
}

export function HeroVideo({ idle, hero }: { idle: boolean; hero: RefObject<HTMLElement | null> }): ReactNode {
  const reduce = useReducedMotion();
  const video = useRef<HTMLVideoElement>(null);
  const [inView, setInView] = useState(true);
  const [hidden, setHidden] = useState(() => document.visibilityState === "hidden");
  const [failed, setFailed] = useState(false);
  const [live, setLive] = useState(false);
  const [playing, setPlaying] = useState(false);
  // The visitor's choice, kept for the session. Off for reduced motion and data saver (poster + Play button).
  const [wanted, setWanted] = useState<boolean>(() => {
    const saved = sessionStorage.getItem(KEY);
    if (saved !== null) return saved === "0";
    return !reduce && !isSlowOrSaving();
  });
  // The <video> is mounted once it is wanted, and stays mounted after a pause.
  const [armed, setArmed] = useState(wanted);

  useEffect(() => {
    const el = hero.current;
    if (!el || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [hero]);

  useEffect(() => {
    const onVis = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const shouldPlay = wanted && inView && !hidden && !failed;
  useEffect(() => {
    const v = video.current;
    if (!v || !live) return;
    if (shouldPlay) {
      // Autoplay can still be blocked (iOS Low Power Mode): the poster and the button stay.
      v.play().catch(() => setPlaying(false));
    } else {
      v.pause();
    }
  }, [shouldPlay, live]);

  const toggle = () => {
    const next = !wanted;
    setWanted(next);
    if (next) setArmed(true);
    sessionStorage.setItem(KEY, next ? "0" : "1");
  };

  const mount = idle && !failed && armed;
  return (
    <>
      <div className="hero-media">
        <picture>
          <source media={PHONE} srcSet={`${BASE}/hero-poster-mobile.webp`} type="image/webp" width={720} height={1280} />
          <img className="hero-poster" src={`${BASE}/hero-poster.webp`} alt="" width={1280} height={720} fetchPriority="high" decoding="async" />
        </picture>
        {mount && (
          <video
            ref={video}
            className={live ? "hero-video is-live" : "hero-video"}
            muted
            loop
            playsInline
            preload="metadata"
            aria-hidden="true"
            onCanPlay={() => setLive(true)}
            onPlaying={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            // A <source> that fails (e.g. the one the viewport does not use) is not the video failing: only the video itself counts.
            onError={(e) => { if (e.target === e.currentTarget) setFailed(true); }}
          >
            <source media={PHONE} src={`${BASE}/hero-mobile.mp4`} type="video/mp4" />
            <source src={`${BASE}/hero-desktop.mp4`} type="video/mp4" />
          </video>
        )}
      </div>
      {/* Outside .hero-media: that layer is under the shade and the text, where a tap would not reach the button. */}
      {idle && !failed && (
        <button type="button" className="hero-video-btn" onClick={toggle}>
          {wanted && playing ? "❚❚ Pause video" : "▶ Play video"}
        </button>
      )}
    </>
  );
}
