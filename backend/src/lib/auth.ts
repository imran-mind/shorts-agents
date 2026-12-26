// Login with an email code (E13): codes, users and sessions. The rules live here; the data lives in an AuthStore
// (MongoDB in lib/db.ts, in memory for tests and the e2e fixture). Codes and session tokens are never stored,
// logged or returned in plain text: only hashes go in the store.
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { isEmail, mailSettings, smtpMailer, type Mailer, type MailEnv, type MailSettings } from "./mail.ts";

export const CODE_MINUTES = 10;
export const MAX_ATTEMPTS = 5;
export const RESEND_SECONDS = 60;
export const CODES_PER_HOUR = 5;
export const SESSION_DAYS = 30;
export const IP_REQUESTS = 10;
export const IP_WINDOW_MINUTES = 10;
/** E17: daily caps for an open sign-up (AUTH_CODES_PER_DAY, AUTH_NEW_USERS_PER_DAY). Codes stay under Gmail's ~500 a day. */
export const CODES_PER_DAY = 400;
export const NEW_USERS_PER_DAY = 50;

export interface AuthUserDoc {
  email: string;
  createdAt: Date;
  lastLoginAt: Date;
}
export interface CodeDoc {
  email: string;
  /** sha256(salt + code); "" once the code is used up or burned (the doc stays for the cooldown and hourly cap). */
  codeHash: string;
  salt: string;
  sentAt: Date;
  expiresAt: Date;
  attempts: number;
  /** Codes sent to this email in the hour that started at `hourStart`. */
  hourStart: Date;
  hourCount: number;
}
export interface SessionDoc {
  tokenHash: string;
  email: string;
  createdAt: Date;
  expiresAt: Date;
  userAgent: string;
}

/** Where users, codes and sessions are kept. */
export interface AuthStore {
  getCode(email: string): Promise<CodeDoc | null>;
  /** Saves the email's code doc, replacing the one before. */
  putCode(doc: CodeDoc): Promise<void>;
  /** Saves a login: creates the user the first time, else updates lastLoginAt. Returns true when the user is new. */
  login(email: string, at: Date): Promise<boolean>;
  putSession(doc: SessionDoc): Promise<void>;
  getSession(tokenHash: string): Promise<SessionDoc | null>;
  deleteSession(tokenHash: string): Promise<void>;
  /** E17: whether this email already has an account. */
  isUser(email: string): Promise<boolean>;
  /** E17: a day's counter ("codes:2026-12-06"). count() reads it; bump() adds one only while under cap (atomic), true if added. */
  count(key: string): Promise<number>;
  bump(key: string, cap: number): Promise<boolean>;
}

/** An answer the API turns into its HTTP status. */
export class AuthError extends Error {
  constructor(
    readonly status: 400 | 401 | 429,
    message: string,
  ) {
    super(message);
  }
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const normalEmail = (s: unknown) => (typeof s === "string" ? s.trim().toLowerCase() : "");

/** AUTH_ALLOWED_EMAILS: a comma-separated list; empty means anyone may sign in. */
export function allowedEmails(env: { AUTH_ALLOWED_EMAILS?: string }): string[] {
  return (env.AUTH_ALLOWED_EMAILS ?? "").split(",").map(normalEmail).filter(Boolean);
}

function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

export interface AuthDeps {
  store: AuthStore;
  send: Mailer;
  now?: () => Date;
  /** The 6-digit code (fixed in tests). */
  newCode?: () => string;
  /** Emails that may sign in; empty = anyone. */
  allowed?: string[];
  /** E17: login codes sent per day (all emails), and new accounts per day. */
  codesPerDay?: number;
  newUsersPerDay?: number;
}

export interface Auth {
  /** Sends a code. A refused email gets the same quiet success, so the answer doesn't tell who may sign in. */
  request(email: unknown, ip: string): Promise<void>;
  /** Checks the code; on success returns the new session's token (for the cookie) and the email. */
  verify(email: unknown, code: unknown, userAgent: string): Promise<{ token: string; email: string; maxAgeSeconds: number }>;
  /** E46: a session for an email someone else verified (Google). The same caps and allow list as a code. */
  signInVerified(email: string, userAgent: string): Promise<{ token: string; email: string; maxAgeSeconds: number; isNew: boolean }>;
  /** The signed-in email for a session token, or null. */
  session(token: string | undefined): Promise<string | null>;
  logout(token: string | undefined): Promise<void>;
}

export function createAuth(deps: AuthDeps): Auth {
  const now = deps.now ?? (() => new Date());
  const newCode = deps.newCode ?? (() => String(randomInt(0, 1_000_000)).padStart(6, "0"));
  const allowed = deps.allowed ?? [];
  const perIp = new Map<string, number[]>();
  const codesPerDay = deps.codesPerDay ?? CODES_PER_DAY;
  const newUsersPerDay = deps.newUsersPerDay ?? NEW_USERS_PER_DAY;
  const day = (d: Date) => d.toISOString().slice(0, 10); // UTC

  function checkIp(ip: string, t: number) {
    const from = t - IP_WINDOW_MINUTES * 60_000;
    const recent = (perIp.get(ip) ?? []).filter((x) => x > from);
    if (recent.length >= IP_REQUESTS) throw new AuthError(429, `Too many code requests from here: try again in ${IP_WINDOW_MINUTES} minutes`);
    recent.push(t);
    perIp.set(ip, recent);
    if (perIp.size > 10_000) perIp.clear(); // a memory guard; the per-email limits still hold
  }

  async function startSession(email: string, at: Date, userAgent: string) {
    const isNew = await deps.store.login(email, at);
    if (isNew) await deps.store.bump(`newUsers:${day(at)}`, Number.MAX_SAFE_INTEGER);
    const token = randomBytes(32).toString("base64url");
    const maxAgeSeconds = SESSION_DAYS * 86_400;
    await deps.store.putSession({ tokenHash: sha256(token), email, createdAt: at, expiresAt: new Date(at.getTime() + maxAgeSeconds * 1000), userAgent: userAgent.slice(0, 200) });
    return { token, email, maxAgeSeconds, isNew };
  }

  return {
    async signInVerified(raw, userAgent) {
      const email = normalEmail(raw);
      const at = now();
      if (!isEmail(email) || (allowed.length && !allowed.includes(email))) throw new AuthError(401, "This email can't sign in here");
      if (!(await deps.store.isUser(email)) && (await deps.store.count(`newUsers:${day(at)}`)) >= newUsersPerDay)
        throw new AuthError(429, "Sign-ups are full for today: try again tomorrow");
      return startSession(email, at, userAgent);
    },

    async request(raw, ip) {
      const email = normalEmail(raw);
      if (!isEmail(email)) throw new AuthError(400, "Type a valid email address");
      const at = now();
      checkIp(ip || "unknown", at.getTime());
      if (allowed.length && !allowed.includes(email)) return;
      const old = await deps.store.getCode(email);
      if (old) {
        const wait = Math.ceil((old.sentAt.getTime() + RESEND_SECONDS * 1000 - at.getTime()) / 1000);
        if (wait > 0) throw new AuthError(429, `Wait ${wait} s before asking for a new code`);
      }
      const sameHour = old && at.getTime() - old.hourStart.getTime() < 3_600_000;
      const hourCount = sameHour ? old.hourCount : 0;
      if (hourCount >= CODES_PER_HOUR) throw new AuthError(429, "Too many codes for this email: try again in an hour");
      // E17: an open sign-up has daily caps: new accounts (checked here, counted when the account is made) and codes.
      if (!(await deps.store.isUser(email)) && (await deps.store.count(`newUsers:${day(at)}`)) >= newUsersPerDay)
        throw new AuthError(429, "Sign-ups are full for today: try again tomorrow");
      if (!(await deps.store.bump(`codes:${day(at)}`, codesPerDay))) throw new AuthError(429, "Login codes are paused for today: try again tomorrow");
      const code = newCode();
      const salt = randomBytes(16).toString("hex");
      await deps.store.putCode({
        email,
        codeHash: sha256(salt + code),
        salt,
        sentAt: at,
        expiresAt: new Date(at.getTime() + CODE_MINUTES * 60_000),
        attempts: 0,
        hourStart: sameHour ? old.hourStart : at,
        hourCount: hourCount + 1,
      });
      await deps.send({
        to: email,
        subject: `Your Shorts Agent login code: ${code}`,
        text: `Your Shorts Agent login code is ${code}\n\nIt works once, for ${CODE_MINUTES} minutes. If you didn't ask for it, ignore this email: nobody can sign in without the code.\n`,
      });
    },

    async verify(raw, rawCode, userAgent) {
      const email = normalEmail(raw);
      const code = typeof rawCode === "string" ? rawCode.replace(/\s+/g, "") : "";
      if (!isEmail(email)) throw new AuthError(400, "Type a valid email address");
      if (!/^\d{6}$/.test(code)) throw new AuthError(400, "The code is 6 digits");
      const at = now();
      const doc = await deps.store.getCode(email);
      const wrong = new AuthError(401, "That code is wrong or has expired: ask for a new one");
      if (!doc || !doc.codeHash || doc.expiresAt <= at) throw wrong;
      if (!sameHash(doc.codeHash, sha256(doc.salt + code))) {
        const attempts = doc.attempts + 1;
        const burned = attempts >= MAX_ATTEMPTS;
        await deps.store.putCode({ ...doc, attempts, ...(burned ? { codeHash: "" } : {}) });
        throw burned ? new AuthError(401, "Too many wrong tries: ask for a new code") : new AuthError(401, `That code is wrong: ${MAX_ATTEMPTS - attempts} tries left`);
      }
      await deps.store.putCode({ ...doc, codeHash: "" }); // works once
      const { isNew: _, ...session } = await startSession(email, at, userAgent);
      return session;
    },

    async session(token) {
      if (!token || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
      const s = await deps.store.getSession(sha256(token));
      return s && s.expiresAt > now() ? s.email : null;
    },

    async logout(token) {
      if (token) await deps.store.deleteSession(sha256(token));
    },
  };
}

/** An AuthStore in memory: tests and the e2e fixture. */
export function memoryAuthStore(): AuthStore & { users: Map<string, AuthUserDoc>; codes: Map<string, CodeDoc>; sessions: Map<string, SessionDoc> } {
  const users = new Map<string, AuthUserDoc>();
  const codes = new Map<string, CodeDoc>();
  const sessions = new Map<string, SessionDoc>();
  const counts = new Map<string, number>();
  return {
    isUser: async (email) => users.has(email),
    count: async (key) => counts.get(key) ?? 0,
    async bump(key, cap) {
      const n = counts.get(key) ?? 0;
      if (n >= cap) return false;
      counts.set(key, n + 1);
      return true;
    },
    users,
    codes,
    sessions,
    getCode: async (email) => (codes.has(email) ? { ...codes.get(email)! } : null),
    putCode: async (doc) => void codes.set(doc.email, { ...doc }),
    async login(email, at) {
      const u = users.get(email);
      if (u) u.lastLoginAt = at;
      else users.set(email, { email, createdAt: at, lastLoginAt: at });
      return !u;
    },
    putSession: async (doc) => void sessions.set(doc.tokenHash, { ...doc }),
    getSession: async (h) => sessions.get(h) ?? null,
    deleteSession: async (h) => void sessions.delete(h),
  };
}

/** The session cookie. */
export const COOKIE = "shorts_session";

/** The value of our cookie in a Cookie header. */
export function sessionCookie(header: string | undefined): string | undefined {
  for (const part of (header ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === COOKIE) return v.join("=");
  }
  return undefined;
}

/** Set-Cookie for a new session (Secure when the page is https), or to clear it (maxAge 0). */
export function setCookie(token: string, maxAgeSeconds: number, secure: boolean): string {
  return `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSeconds}${secure ? "; Secure" : ""}`;
}

/** Login for the dashboard from the environment: on only with MongoDB (the store) and SMTP; the line says which and why. */
/** A positive whole number from the environment, else the default. */
function dailyCap(raw: string | undefined, fallback: number): number {
  const n = Number.parseInt(raw ?? "", 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function loginFromEnv(
  env: { AUTH_ALLOWED_EMAILS?: string; AUTH_CODES_PER_DAY?: string; AUTH_NEW_USERS_PER_DAY?: string } & MailEnv,
  store: AuthStore | null,
  send?: (s: MailSettings) => Mailer,
): { auth: Auth | null; line: string } {
  if (!store) return { auth: null, line: "Login: off (needs MongoDB: set MONGODB_URI in backend/.env)" };
  const s = mailSettings(env);
  if (!s) return { auth: null, line: "Login: off (needs email: set SMTP_USER and SMTP_PASS in backend/.env)" };
  const allowed = allowedEmails(env);
  const codesPerDay = dailyCap(env.AUTH_CODES_PER_DAY, CODES_PER_DAY);
  const newUsersPerDay = dailyCap(env.AUTH_NEW_USERS_PER_DAY, NEW_USERS_PER_DAY);
  const who = allowed.length ? `${allowed.length} allowed email${allowed.length === 1 ? "" : "s"}` : `open to anyone: ${newUsersPerDay} new users a day`;
  return {
    auth: createAuth({ store, send: (send ?? smtpMailer)(s), allowed, codesPerDay, newUsersPerDay }),
    line: `Login: on (codes from ${s.user} · ${who} · ${codesPerDay} codes a day)`,
  };
}
