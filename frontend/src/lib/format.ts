// Pure formatting helpers (unit-tested with node:test in format.test.ts). No React, no DOM.

const WORK: Record<string, string> = {
  save: "Saving…", add: "Adding…", approve: "Approving…", reject: "Rejecting…", delete: "Deleting…", post: "Posting…",
  skip: "Skipping…", rewrite: "Rewriting…", show: "Loading…", generate: "Starting…", plan: "Starting…", run: "Starting…",
  tick: "Starting…", sign: "Opening…", find: "Checking…", let: "Starting…", upload: "Uploading…",
};
/** The busy label for a button's text: "Save" → "Saving…", "Approve e04 v1" → "Approving…"; "" for icon buttons. */
export function workLabel(text: string): string {
  const t = text.trim();
  if (t.length < 2) return "";
  return WORK[t.split(/\s+/)[0]!.toLowerCase()] ?? "Working…";
}

export const pad = (n: number) => String(n).padStart(2, "0");
/** Local calendar date as YYYY-MM-DD. */
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** A YYYY-MM-DD (or YYYY-MM) as a local Date at midnight. */
export const asDate = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y!, (m ?? 1) - 1, d || 1);
};
/** "Fri 4 Dec" */
export const dayLabel = (s: string) => asDate(s).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

/** "$1.06"; tiny non-zero amounts read "$<0.01". */
/** 1 → "1st", 2 → "2nd", 11 → "11th" (a place in the line for the server, E17). */
export function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${s}`;
}

export const money = (n: number) => (n > 0 && n < 0.01 ? "$<0.01" : `$${n.toFixed(2)}`);

/** "13 min", "< 1 min", "1 h 5 min", "—" when unknown; "≈ " when estimated. */
export function took(ms: number | null, estimated = false): string {
  if (ms == null) return "—";
  const m = Math.round(ms / 60000);
  const t = m < 1 ? "< 1 min" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
  return (estimated ? "≈ " : "") + t;
}

/** 1234 → "1,234"; null → "—". */
export const fmt = (n: number | null | undefined) => (n == null ? "—" : Math.round(n).toLocaleString("en-US"));

/** Only https: links become clickable (nothing from data can make a javascript: link). */
export const safeUrl = (u: string | undefined | null) => (u && /^https:\/\//i.test(u) ? u : null);

/** A YYYY-MM-DD moved by n days (calendar arithmetic, no time zone shifts). */
export function addDays(d: string, n: number): string {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
/** "Today", "Tomorrow", else "Mon 7 Dec". */
export const relDay = (d: string, today: string) =>
  d === today ? "Today" : d === addDays(today, 1) ? "Tomorrow" : new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

const STEP_NAMES: Record<string, string> = { factcheck: "Fact check", framecheck: "Frame check", hooks: "Hooks", hello: "Hello" };

/** E23: one step's cost line on a draft: "Script · $0.02 · GPT-6 Luna", "(fallback)" when another AI answered. */
export function stepCostLine(c: { step: string; usd: number; model: string | null; fallback: boolean }): string {
  const name = STEP_NAMES[c.step] ?? c.step.charAt(0).toUpperCase() + c.step.slice(1);
  const usd = c.usd > 0 && c.usd < 0.01 ? `$${c.usd.toFixed(3)}` : money(c.usd);
  return [name, usd, c.model ? `${c.model}${c.fallback ? " (fallback)" : ""}` : null].filter(Boolean).join(" · ");
}
