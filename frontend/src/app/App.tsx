// The dashboard (/dashboard/<page>): the login gate (E13), then routes the path to a page, and on a first visit with
// something not connected opens Set up connections. E20: its own chunk, with its own stylesheet.
import { useEffect, useRef, type ReactNode } from "react";
import { AppStateProvider, useAppState } from "../api/AppState.tsx";
import { Shell } from "./Shell.tsx";
import { AuthGate } from "./Auth.tsx";
import { go, useRoute, type PageId } from "./router.ts";
import { PAGE_COMPONENTS } from "../pages/index.ts";
import "../ui/app.css";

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

export default function App(): ReactNode {
  return (
    <AuthGate>
      <AppStateProvider>
        <Pages />
      </AppStateProvider>
    </AuthGate>
  );
}

export type { PageId };
