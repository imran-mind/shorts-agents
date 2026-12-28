// E20: the site's top-level switch. Sign-in, legal and the dashboard are their own chunks, so the landing page never
// loads dashboard code.
import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { areaOf } from "../lib/paths.ts";
import { interceptLinks, navigate, useLocation } from "./router.ts";
// The landing page is what most visitors open first: it ships with the entry, one round trip fewer.
import LandingPage from "../pages/landing/LandingPage.tsx";
import { useNewSite } from "../pages/landing/useNewSite.ts";

const LoginRoute = lazy(() => import("../pages/login/LoginRoute.tsx"));
const LegalRoute = lazy(() => import("../pages/legal/LegalRoute.tsx"));
const App = lazy(() => import("./App.tsx"));

const NewLanding = lazy(() => import("../pages/landing/NewLanding.tsx"));

/** S46.5: the new promise while the new app is on; nothing is drawn until the API says which. */
function Landing(): ReactNode {
  const site = useNewSite();
  if (site === undefined) return null;
  return site ? <NewLanding price={site.price} /> : <LandingPage />;
}

export function Root(): ReactNode {
  const { pathname } = useLocation();
  const area = areaOf(pathname);
  useEffect(() => interceptLinks(), []);
  useEffect(() => {
    if (!area) navigate("/", true);
  }, [area]);
  return (
    <Suspense fallback={null}>
      {area === "landing" && <Landing />}
      {(area === "login" || area === "signup") && <LoginRoute mode={area} />}
      {(area === "privacy" || area === "terms" || area === "delete-data") && <LegalRoute which={area} />}
      {area === "dashboard" && <App />}
    </Suspense>
  );
}
