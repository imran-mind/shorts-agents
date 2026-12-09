// E20 · the public landing page at "/". The hero (with its storyline animation) loads first; the sections below it
// are a separate chunk. Motion: Framer Motion's lightweight `m` + domAnimation, and the visitor's reduced-motion setting.
import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { domAnimation, LazyMotion, MotionConfig } from "motion/react";
import { Backdrop, Footer } from "./SiteParts.tsx";
import { Navbar } from "./Navbar.tsx";
import { Hero, useIdle } from "./hero/Hero.tsx";
import "./landing.css";

const Sections = lazy(() => import("./sections/Sections.tsx"));

export default function LandingPage(): ReactNode {
  const idle = useIdle();
  useEffect(() => {
    document.title = "Let's Go Social: Your social media, run by AI agents";
  }, []);
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">
        <div className="site landing" id="top">
          <a className="skip" href="#main">Skip to content</a>
          <Backdrop />
          <Navbar />
          <main id="main">
            <Hero />
            <Suspense fallback={<div className="sections-wait" />}>
              {idle ? <Sections /> : <div className="sections-wait" />}
            </Suspense>
          </main>
          <Footer />
        </div>
      </MotionConfig>
    </LazyMotion>
  );
}
