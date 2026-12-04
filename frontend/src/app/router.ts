// Hash routes: #/<page>?<params>. No router library (tech-stack.md).
import { useEffect, useState } from "react";

export const PAGES = [
  ["profile", "Profile & settings"],
  ["create", "Create videos"],
  ["runs", "Video generation"],
  ["drafts", "Video drafts"],
  ["analytics", "Analytics"],
  ["comments", "Comments"],
  ["setup", "Set up connections"],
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

export function parseHash(hash: string): Route {
  const m = /^#\/(\w+)(?:\?(.*))?$/.exec(hash);
  const page = m && m[1]! in TITLE ? (m[1] as PageId) : DEFAULT_PAGE;
  return { page, params: new URLSearchParams(m?.[2] ?? ""), bare: !hash || hash === "#/" || hash === "#/runs" };
}

export const go = (page: PageId, params?: Record<string, string>) => {
  const q = params ? new URLSearchParams(params).toString() : "";
  location.hash = `#/${page}${q ? `?${q}` : ""}`;
};

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(location.hash));
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return route;
}
