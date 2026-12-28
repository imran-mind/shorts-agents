// #24 (security): one JSON line per security event on stderr (the VM's Docker log; New Relic later, #22).
// Never a code, token, key, cookie or password: emails are masked, IPs kept (for abuse), paths and reasons short.

export type SecEvent = "login.code-requested" | "login.failed" | "login.ok" | "forbidden" | "rate-limited" | "admin" | "error" | "instagram.connect-failed" | "instagram.token-refresh-failed" | "instagram.publish-forbidden" | "posting.stop" | "account.deleted";

/** "amy@example.com" → "a***@example.com". */
export function maskEmail(email: unknown): string | undefined {
  if (typeof email !== "string" || !email.includes("@")) return undefined;
  const [name, domain] = email.trim().toLowerCase().split("@") as [string, string];
  return `${name.slice(0, 1)}***@${domain.slice(0, 100)}`;
}

let sink: (line: string) => void = (l) => process.stderr.write(`${l}\n`);
/** Tests capture the lines. */
export function setSecSink(f: (line: string) => void) {
  sink = f;
}

export function secLog(event: SecEvent, fields: Record<string, string | number | boolean | undefined> = {}) {
  const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined).map(([k, v]) => [k, typeof v === "string" ? v.slice(0, 200) : v]));
  sink(JSON.stringify({ at: new Date().toISOString(), security: event, ...clean }));
}

/** An error message safe for a client in production: no file paths or stack lines. */
export function publicError(message: string): string {
  return message
    .split("\n")[0]!
    .replace(/(?:[A-Za-z]:)?(?:[\\/][\w.@-]+){2,}/g, "[path]")
    .slice(0, 300);
}

/** An error's message with any email address in it hidden, for logs. */
export const maskEmails = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]");
