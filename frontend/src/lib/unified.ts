// E45 (issue #155): the new app's menu and its Posts count. Pure, so the shell and its tests share them.

export const UNIFIED_NAV = ["create", "posts", "calendar", "results", "accounts", "settings"] as const;
export type UnifiedId = (typeof UNIFIED_NAV)[number];
/** The phone's bottom menu: Accounts is a row inside Settings there. */
export const UNIFIED_TABS = ["create", "posts", "calendar", "results", "settings"] as const;

/** Pages that only exist in the new app ("create" is in both). */
export const isUnifiedOnly = (page: string): boolean => page === "parts" || page === "owner" || page === "welcome" || (page !== "create" && (UNIFIED_NAV as readonly string[]).includes(page));

/** Which page the new app shows: "/dashboard" (the old workspace picker) is Create. */
export const unifiedPage = <P extends string>(page: P): P | "create" => (page === "home" ? "create" : page);

/** The two questions are for someone who never answered or skipped them and has no topic yet. */
export const needsWelcome = (s: { welcomed: boolean; topics: string[] }): boolean => !s.welcomed && !s.topics.length;

export interface PostsBadge {
  count: number;
  tone: "waiting" | "failed";
  label: string;
}

/** The count on Posts: red with failed + waiting when a post failed, else yellow with the waiting ideas, else none. */
export function postsBadge(waiting: number, failed: number): PostsBadge | null {
  if (failed > 0) return { count: failed + waiting, tone: "failed", label: `${failed} ${failed === 1 ? "post" : "posts"} failed` };
  return waiting > 0 ? { count: waiting, tone: "waiting", label: "Waiting for you" } : null;
}
