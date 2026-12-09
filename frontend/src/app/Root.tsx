// E20: the site's top-level switch. Sign-in, legal and the dashboard are their own chunks, so the landing page never
// loads dashboard code.
import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { areaOf } from "../lib/paths.ts";
import { interceptLinks, navigate, useLocation } from "./router.ts";
// The landing page is what most visitors open first: it ships with the entry, one round trip fewer.
import LandingPage from "../pages/landing/LandingPage.tsx";

const LoginRoute = lazy(() => import("../pages/login/LoginRoute.tsx"));
const LegalRoute = lazy(() => import("../pages/legal/LegalRoute.tsx"));
const App = lazy(() => import("./App.tsx"));

export function Root(): ReactNode {
  const { pathname } = useLocation();
  const area = areaOf(pathname);
  useEffect(() => interceptLinks(), []);
  useEffect(() => {
    if (!area) navigate("/", true);
  }, [area]);
  return (
    <Suspense fallback={null}>
      {area === "landing" && <LandingPage />}
      {(area === "login" || area === "signup") && <LoginRoute mode={area} />}
      {(area === "privacy" || area === "terms") && <LegalRoute which={area} />}
      {area === "dashboard" && <App />}
    </Suspense>
  );
}
