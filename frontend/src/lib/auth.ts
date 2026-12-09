// Login page helpers (E13): pure, tested in auth.test.ts.

/** Seconds before a new code may be asked for (the backend's resend wait). */
export const RESEND_SECONDS = 60;

/** A plain email address, trimmed and lower-cased; "" when it doesn't look like one. */
export function cleanEmail(s: string): string {
  const e = s.trim().toLowerCase();
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e) && e.length <= 254 ? e : "";
}

/** What was typed or pasted into the code box: digits only, at most 6 ("123 456" → "123456"). */
export const cleanCode = (s: string) => s.replace(/\D/g, "").slice(0, 6);

/** The Resend button's label: "Resend in 42 s", then "Resend code". */
export const resendLabel = (left: number) => (left > 0 ? `Resend in ${left} s` : "Resend code");

/** Seconds left of the resend wait, from when the code was sent. */
export const secondsLeft = (sentAt: number, now: number) => Math.max(0, Math.ceil((sentAt + RESEND_SECONDS * 1000 - now) / 1000));

/** The note after Connect YouTube comes back (/dashboard/profile?youtube=connected or an error to show). */
export function youtubeNote(param: string | null): { text: string; cls: "ok" | "err" } | null {
  if (!param) return null;
  return param === "connected" ? { text: "YouTube connected: your channel is filled in, and your Shorts are being measured", cls: "ok" } : { text: param.slice(0, 300), cls: "err" };
}

/**
 * E16: with login on, every user (the owner too) keeps their own keys, saved encrypted and edited in Profile →
 * Connections. Login off (one person on one computer): the keys are read-only from backend/.env.
 */
export const keysInDb = (me: { enabled: boolean }): boolean => me.enabled === true;
