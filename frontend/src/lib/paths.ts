// E20: the site's paths. "/" is the public landing page, "/login" and "/signup" the sign-in form, "/dashboard/<page>"
// the app, "/privacy" and "/terms" the legal pages. Pure helpers, so the router and its tests share them.

export type Area = "landing" | "login" | "signup" | "dashboard" | "privacy" | "terms" | "delete-data";

/** Which part of the site a pathname belongs to; null for an unknown path (the router sends it home). */
export function areaOf(pathname: string): Area | null {
  const p = pathname.replace(/\/+$/, "") || "/";
  if (p === "/") return "landing";
  if (p === "/login" || p === "/signup" || p === "/privacy" || p === "/terms" || p === "/delete-data") return p.slice(1) as Area;
  if (p === "/dashboard" || /^\/dashboard\/[\w-]+$/.test(p)) return "dashboard";
  return null;
}

/** The page id in "/dashboard/<page>", or "" for "/dashboard". */
export function dashboardPageOf(pathname: string): string {
  return /^\/dashboard\/([\w-]+)\/?$/.exec(pathname)?.[1] ?? "";
}

/** "/dashboard/drafts?ep=e04" from a page id and query params. */
export function dashboardPath(page: string, params?: Record<string, string> | URLSearchParams): string {
  const q = params ? new URLSearchParams(params).toString() : "";
  return `/dashboard/${page}${q ? `?${q}` : ""}`;
}

/**
 * An address from before E20 ("/#/profile?youtube=connected", "/#/privacy") → its new path; null when the hash
 * isn't an old route (a landing-page anchor like "#features" stays as it is).
 */
export function legacyHashTarget(hash: string): string | null {
  const m = /^#\/(\w*)(?:\?(.*))?$/.exec(hash);
  if (!m) return null;
  const [, page = "", q] = m;
  if (page === "privacy" || page === "terms") return `/${page}`;
  return `${page ? `/dashboard/${page}` : "/dashboard"}${q ? `?${q}` : ""}`;
}

/** Where to go after signing in: the "next" param when it is a dashboard path, else "/dashboard". */
export function safeNext(next: string | null | undefined): string {
  if (!next || !/^\/dashboard(?:[/?]|$)/.test(next) || next.startsWith("//") || /[\\\s]/.test(next)) return "/dashboard";
  return next;
}

/** "/login?next=<the dashboard address>" for a signed-out visit to the dashboard. */
export function loginFor(pathname: string, search: string): string {
  const here = pathname + search;
  return areaOf(pathname) === "dashboard" && here !== "/dashboard" ? `/login?next=${encodeURIComponent(here)}` : "/login";
}
