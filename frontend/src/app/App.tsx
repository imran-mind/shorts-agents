// The dashboard (/dashboard/<page>): the login gate (E13), then routes the path to a page, and on a first visit with
// something not connected opens Set up connections. E20: its own chunk, with its own stylesheet.
// E21: the feature config loads before any page (FeaturesProvider): hidden pages redirect, hidden sections never show.
import { useEffect, useRef, type ReactNode } from "react";
import type { AppSettingsView, Connections } from "@contract";
import { get } from "../api/client.ts";
import { AppStateProvider, useAppState } from "../api/AppState.tsx";
import { Shell } from "./Shell.tsx";
import { AuthGate, useAuth } from "./Auth.tsx";
import { FeaturesProvider, useFeatures } from "./Features.tsx";
import { DEFAULT_PAGE, TITLE, go, navigate, useRoute, workspaceOf, WORKSPACE_HOME, type PageId, type Route } from "./router.ts";
import { lastWorkspace } from "../lib/workspaces.ts";
import { dashboardPageOf, dashboardPath } from "../lib/paths.ts";
import { PAGE_COMPONENTS } from "../pages/index.ts";
import { UNIFIED_COMPONENTS } from "../pages/unified/pages.tsx";
import { UnifiedShell } from "./UnifiedShell.tsx";
import { NotFound } from "../ui/states.tsx";
import { isUnifiedOnly, needsWelcome, unifiedPage } from "../lib/unified.ts";
import "../ui/app.css";

/** E21: the connections a user can make themselves here: YouTube always; Telegram and keys only when shown. */
function missingConnection(c: Connections, visible: (id: "telegramBot" | "apiKeys") => boolean): boolean {
  if (!c.youtubeLogin) return true;
  if (visible("telegramBot") && !c.telegram) return true;
  return visible("apiKeys") && (!c.youtubeKey || !c.googleVoice);
}

function FirstVisit() {
  const { state } = useAppState();
  const { visible } = useFeatures();
  const route = useRoute();
  const done = useRef(false);
  useEffect(() => {
    if (!state || done.current) return;
    done.current = true;
    if (!visible("setupPage")) return;
    if (missingConnection(state.connections, visible) && !localStorage.getItem("setupDone") && route.bare) go("setup");
  }, [state, route.bare, visible]);
  return null;
}

/** E45: the new app (sections.unifiedApp): "/dashboard" opens Create; old pages still open by their direct link. */
/** S46.3: "/dashboard" asks a new user the two questions once, then is Create. */
function UnifiedStart() {
  useEffect(() => {
    let live = true;
    get<AppSettingsView>(`/api/app/settings?lang=${encodeURIComponent(navigator.language)}`).then(
      (v) => live && navigate(dashboardPath(needsWelcome(v.settings) ? "welcome" : "create"), true),
      () => live && navigate(dashboardPath("create"), true),
    );
    return () => void (live = false);
  }, []);
  return null;
}

function UnifiedPages() {
  const routed = useRoute();
  const page = unifiedPage(routed.page);
  useEffect(() => {
    if (page !== routed.page && routed.page !== "home") navigate(dashboardPath(page), true);
  }, [page, routed.page]);
  const Page = page === "create" ? UNIFIED_COMPONENTS.create : PAGE_COMPONENTS[page];
  const id = dashboardPageOf(location.pathname);
  if (routed.page === "home") return <UnifiedStart />;
  return (
    <UnifiedShell page={page}>
      {id && !(id in TITLE) ? <NotFound /> : <Page params={routed.params} />}
    </UnifiedShell>
  );
}

function Pages() {
  // Only an explicit true: a config without the flag is the app as it was.
  return useFeatures().f.sections.unifiedApp === true ? <UnifiedPages /> : <ClassicPages />;
}

function ClassicPages() {
  const routed = useRoute();
  const { visible } = useFeatures();
  // E35: the platform picker only while the LinkedIn workspace is on; otherwise "/dashboard" is the Shorts studio.
  const { me } = useAuth();
  const off = !visible("linkedin") && (routed.page === "home" || workspaceOf(routed.page) === "linkedin");
  // E35: "/dashboard" alone opens the workspace this user was last in; "/dashboard/home" (the ⇄ switch) always asks.
  const last = !off && routed.page === "home" && !dashboardPageOf(location.pathname) ? lastWorkspace(localStorage, me.email) : null;
  const route: Route = off || isUnifiedOnly(routed.page) ? { ...routed, page: DEFAULT_PAGE } : last ? { ...routed, page: WORKSPACE_HOME[last] } : routed;
  useEffect(() => {
    if (last) navigate(dashboardPath(WORKSPACE_HOME[last]), true);
  }, [last]);
  const hidden = route.page === "setup" && !visible("setupPage");
  useEffect(() => {
    if (hidden) navigate(dashboardPath("profile"), true); // replace: Back never returns to the hidden page
  }, [hidden]);
  // E45: the new app's addresses don't exist while the flag is off.
  const newOnly = isUnifiedOnly(routed.page);
  useEffect(() => {
    if (newOnly) navigate(dashboardPath(DEFAULT_PAGE), true);
  }, [newOnly]);
  if (hidden) return null;
  const Page = PAGE_COMPONENTS[route.page];
  // E35: the picker is a page of its own, outside the studio's sidebar.
  if (route.page === "home") return <Page params={route.params} />;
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
      <FeaturesProvider>
        <AppStateProvider>
          <Pages />
        </AppStateProvider>
      </FeaturesProvider>
    </AuthGate>
  );
}

export type { PageId };
