// E20: path routes. "/" landing, "/login" + "/signup", "/dashboard/<page>?<params>", "/privacy", "/terms".
// Hand-written on the History API: no router library (tech-stack.md). Old "#/<page>" links are moved over on load.
import { useEffect, useState } from "react";
import { dashboardPageOf, dashboardPath, legacyHashTarget } from "../lib/paths.ts";

export const PAGES = [
  ["home", "Pick a workspace"], // E35 (issue #51): the platform picker at /dashboard
  ["profile", "Profile & settings"],
  ["create", "Create videos"],
  ["runs", "Video generation"],
  ["drafts", "Video drafts"],
  ["analytics", "Analytics"],
  ["studio", "Recording Studio"], // E32 (issue #16)
  ["guide", "Monetization guide"], // E28 (issue #26)
  ["setup", "Set up connections"],
  ["admin", "Users"], // E24: the owner only (in the menu only for them; the server checks the role)
  // E35/E36: the LinkedIn workspace (pages starting "li-")
  ["li-setup", "Set up LinkedIn"],
  ["li-calendar", "Posts"], // E44 (issue #150): the posts as cards (was the content calendar)
  ["li-drafts", "Drafts"],
  ["li-profile", "Profile & voice"],
  ["li-rhythm", "Post types & rhythm"],
  ["li-review", "Review a draft"],
  ["li-handoff", "Hand off to LinkedIn"],
  ["li-post", "Post details"], // E44 (issue #148)
  // E45 (issue #155): the new app's own pages (only while sections.unifiedApp is on; "create" is shared)
  ["posts", "Posts"],
  ["calendar", "Calendar"],
  ["results", "Results"],
  ["accounts", "Accounts"],
  ["settings", "Settings"],
  ["welcome", "Two quick questions"], // S46.3: once, not in the menu
  ["parts", "Shared parts"], // S45.2: not in the menu
  ["owner", "Models and AI cost"], // S60.2: the owner only, not in the menu
] as const;
export type PageId = (typeof PAGES)[number][0];
export const TITLE: Record<PageId, string> = Object.fromEntries(PAGES) as Record<PageId, string>;
export const DEFAULT_PAGE: PageId = "runs";

export interface Route {
  page: PageId;
  params: URLSearchParams;
  /** True when the address named no page (the first-visit setup may take over). */
  bare: boolean;
}

/** "/dashboard/drafts" + "?ep=e04" → the dashboard route; an unknown page is the default one. */
export function parsePath(pathname: string, search: string): Route {
  const id = dashboardPageOf(pathname);
  // E35: "/dashboard" alone is the platform picker (App shows the Shorts studio instead when LinkedIn is off).
  const page = !id ? "home" : id in TITLE ? (id as PageId) : DEFAULT_PAGE;
  return { page, params: new URLSearchParams(search), bare: (!id || id === "runs") && !search };
}

const NAV_EVENT = "lgs:navigate";

/** Go to a path inside the site without a reload (replace: no new history entry). */
export function navigate(to: string, replace = false) {
  if (to === location.pathname + location.search + location.hash) return;
  history[replace ? "replaceState" : "pushState"](null, "", to);
  dispatchEvent(new Event(NAV_EVENT));
  if (!replace && !to.includes("#")) scrollTo(0, 0);
}

export const go = (page: PageId, params?: Record<string, string>) => navigate(dashboardPath(page, params));

/** Moves an old "#/<page>" address to its path, once, before the first render. */
export function moveLegacyHash() {
  const to = legacyHashTarget(location.hash);
  if (to) history.replaceState(null, "", to);
}

/** The current pathname and search, following pushState navigations and Back/Forward. */
export function useLocation(): { pathname: string; search: string } {
  const read = () => ({ pathname: location.pathname, search: location.search });
  const [loc, setLoc] = useState(read);
  useEffect(() => {
    const on = () => setLoc((l) => (l.pathname === location.pathname && l.search === location.search ? l : read()));
    addEventListener("popstate", on);
    addEventListener(NAV_EVENT, on);
    return () => {
      removeEventListener("popstate", on);
      removeEventListener(NAV_EVENT, on);
    };
  }, []);
  return loc;
}

export function useRoute(): Route {
  const { pathname, search } = useLocation();
  return parsePath(pathname, search);
}

/**
 * Same-site links (<a href="/dashboard/drafts">) navigate without a reload. Left alone: modified clicks, other
 * targets, downloads, /api and /media, other origins, and an anchor on the same page (the browser scrolls to it).
 */
export function interceptLinks(): () => void {
  const on = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.("a");
    if (!a || !a.href || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
    const url = new URL(a.href);
    if (url.origin !== location.origin || /^\/(api|media)(\/|$)/.test(url.pathname)) return;
    if (url.pathname === location.pathname && url.search === location.search && url.hash) return;
    e.preventDefault();
    navigate(url.pathname + url.search + url.hash);
    if (url.hash) document.getElementById(url.hash.slice(1))?.scrollIntoView();
  };
  document.addEventListener("click", on);
  return () => document.removeEventListener("click", on);
}

/** E35: which workspace a page belongs to. */
export type Workspace = "shorts" | "linkedin";
export const workspaceOf = (page: PageId): Workspace => (page.startsWith("li-") ? "linkedin" : "shorts");
/** E35: where each workspace opens. */
export const WORKSPACE_HOME: Record<Workspace, PageId> = { shorts: "runs", linkedin: "li-calendar" };
