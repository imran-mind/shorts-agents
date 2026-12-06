// The login gate (E13), then routes the hash to a page, and on a first visit with something not connected opens Set up connections.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AppStateProvider, useAppState } from "../api/AppState.tsx";
import { Shell } from "./Shell.tsx";
import { AuthGate } from "./Auth.tsx";
import { go, useRoute, type PageId } from "./router.ts";
import { PAGE_COMPONENTS } from "../pages/index.ts";
import { LegalPage } from "../pages/legal/LegalPage.tsx";
import { legalPageOf } from "../lib/legal.ts";

function FirstVisit() {
  const { state } = useAppState();
  const route = useRoute();
  const done = useRef(false);
  useEffect(() => {
    if (!state || done.current) return;
    done.current = true;
    const missing = Object.values(state.connections).some((v) => !v);
    if (missing && !localStorage.getItem("setupDone") && route.bare) go("setup");
  }, [state, route.bare]);
  return null;
}

function Pages() {
  const route = useRoute();
  const Page = PAGE_COMPONENTS[route.page];
  return (
    <Shell route={route}>
      <FirstVisit />
      <Page params={route.params} />
    </Shell>
  );
}

/** The hash's public page (privacy, terms), or null; follows the hash as it changes. */
function useLegalPage() {
  const [page, setPage] = useState(() => legalPageOf(location.hash));
  useEffect(() => {
    const on = () => setPage(legalPageOf(location.hash));
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return page;
}

export function App(): ReactNode {
  // E17: privacy and terms are public: shown before the login gate, signed in or not.
  const legal = useLegalPage();
  if (legal) return <LegalPage which={legal} />;
  return (
    <AuthGate>
      <AppStateProvider>
        <Pages />
      </AppStateProvider>
    </AuthGate>
  );
}

export type { PageId };
