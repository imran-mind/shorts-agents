// E28 (issue #26): how the Monetization Safety check reads on screen. Guidance only: YouTube decides monetization.
import type { SafetyFactor, SafetyVerdict } from "@contract";

export const VERDICT: Record<SafetyVerdict, { text: string; cls: string; icon: string }> = {
  safe: { text: "Safe", cls: "ok", icon: "✅" },
  review: { text: "Review", cls: "warn", icon: "⚠️" },
  high: { text: "High risk", cls: "bad", icon: "⛔" },
};
export const LEVEL: Record<SafetyFactor["level"], string> = { ok: "✅", warn: "⚠️", risk: "⛔" };

/** The line under every safety badge. */
export const GUIDANCE = "Guidance only: YouTube decides monetization. These checks help you make original, valuable videos.";

/** Risks first, then warnings, then what's fine. */
export function sortedFactors(f: readonly SafetyFactor[]): SafetyFactor[] {
  const rank = { risk: 0, warn: 1, ok: 2 } as const;
  return [...f].sort((a, b) => rank[a.level] - rank[b.level]);
}

/** Script lines from the review editor's textarea: one per line, blanks dropped, spaces tidied. */
export function linesOf(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/\s+/g, " "))
    .filter(Boolean);
}

/** How many lines the creator changed, added or removed (by position). */
export function changedLines(before: readonly string[], after: readonly string[]): number {
  let n = Math.abs(before.length - after.length);
  for (let i = 0; i < Math.min(before.length, after.length); i++) if (before[i] !== after[i]) n++;
  return n;
}

/** What the editor says it will send ("Approve as written" vs "Approve with 2 changed lines"). */
export function approveText(before: readonly string[], after: readonly string[]): string {
  const n = changedLines(before, after);
  return n ? `Approve with ${n} changed line${n === 1 ? "" : "s"}` : "Approve script";
}

/** The Template gallery's tip for categories where advice and accuracy matter most. */
const SENSITIVE_CATEGORIES = new Set(["finance", "health", "real-estate", "news", "true-crime"]);
export const isSensitiveCategory = (id: string | null | undefined) => !!id && SENSITIVE_CATEGORIES.has(id);
export const SENSITIVE_TIP =
  "This topic needs extra care: check every claim, add your own experience, and never promise results. Videos here get a short “for information only” note.";
