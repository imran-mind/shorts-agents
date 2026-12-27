// E52 S52.4, S52.5 (#206, #207): sign in with LinkedIn and X (OAuth 2; X with PKCE). The site's own apps serve every
// user; without their client id and secret the platform shows "Coming soon". The connection is sealed with SECRETS_KEY
// in the user's document and no token is ever sent to the browser or logged.
import { createHash, randomBytes } from "node:crypto";

export type Social = "linkedin" | "x";
export const SOCIAL_SECRET: Record<Social, string> = { linkedin: "LI_CONNECTION", x: "X_CONNECTION" };

export interface SocialConnection {
  accountId: string;
  /** LinkedIn: the person's name. X: @username. */
  name: string;
  token: string;
  /** X only: each use gives a new one. */
  refresh?: string;
  expiresAt: string;
  connectedAt: string;
  needsReconnect?: boolean;
}

export interface SocialVault {
  load(): Promise<SocialConnection | null>;
  save(c: SocialConnection): Promise<void>;
  remove(): Promise<void>;
}

export interface SocialEnv {
  LINKEDIN_CLIENT_ID?: string;
  LINKEDIN_CLIENT_SECRET?: string;
  LINKEDIN_REDIRECT_URL?: string;
  X_CLIENT_ID?: string;
  X_CLIENT_SECRET?: string;
  X_REDIRECT_URL?: string;
  /** "off" turns X off (its cost) without removing the keys. */
  X_CONNECT?: string;
}

export class SocialError extends Error {}

const SITE = {
  linkedin: { name: "LinkedIn", authorize: "https://www.linkedin.com/oauth/v2/authorization", token: "https://www.linkedin.com/oauth/v2/accessToken", revoke: "https://www.linkedin.com/oauth/v2/revoke", scope: "openid profile w_member_social" },
  x: { name: "X", authorize: "https://x.com/i/oauth2/authorize", token: "https://api.x.com/2/oauth2/token", revoke: "https://api.x.com/2/oauth2/revoke", scope: "tweet.read users.read tweet.write media.write offline.access" },
} as const;

function keys(env: SocialEnv, p: Social): { id: string; secret: string; redirect: string } | null {
  if (p === "x" && env.X_CONNECT?.trim() === "off") return null;
  const id = (p === "x" ? env.X_CLIENT_ID : env.LINKEDIN_CLIENT_ID)?.trim();
  const secret = (p === "x" ? env.X_CLIENT_SECRET : env.LINKEDIN_CLIENT_SECRET)?.trim();
  const redirect = (p === "x" ? env.X_REDIRECT_URL : env.LINKEDIN_REDIRECT_URL)?.trim() || `http://127.0.0.1:4789/api/${p === "x" ? "x" : "linkedin-account"}/callback`;
  return id && secret ? { id, secret, redirect } : null;
}
export const socialReady = (env: SocialEnv, p: Social) => !!keys(env, p);

interface Tokens {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
}

/** A form post to the platform's token or revoke address. X wants the app's keys in the header, LinkedIn in the form. */
async function form(env: SocialEnv, p: Social, url: string, body: Record<string, string>, doFetch: typeof fetch): Promise<Response> {
  const k = keys(env, p)!;
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" };
  if (p === "x") headers.authorization = `Basic ${Buffer.from(`${k.id}:${k.secret}`).toString("base64")}`;
  return doFetch(url, { method: "POST", headers, body: new URLSearchParams(p === "x" ? body : { ...body, client_id: k.id, client_secret: k.secret }), signal: AbortSignal.timeout(20_000) });
}

async function tokens(env: SocialEnv, p: Social, body: Record<string, string>, doFetch: typeof fetch): Promise<Tokens> {
  const r = await form(env, p, SITE[p].token, body, doFetch);
  const j = (await r.json().catch(() => null)) as Tokens | null;
  if (!r.ok || !j?.access_token) throw new SocialError(`${SITE[p].name} refused the sign-in: press Connect again`);
  return j;
}

async function who(p: Social, token: string, doFetch: typeof fetch): Promise<{ accountId: string; name: string }> {
  const r = await doFetch(p === "x" ? "https://api.x.com/2/users/me" : "https://api.linkedin.com/v2/userinfo", { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
  const j = (await r.json().catch(() => null)) as { data?: { id?: string; username?: string }; sub?: string; name?: string } | null;
  const id = p === "x" ? j?.data?.id : j?.sub;
  const name = p === "x" ? (j?.data?.username ? `@${j.data.username}` : "") : j?.name;
  if (!r.ok || !id) throw new SocialError(`${SITE[p].name} didn't say who signed in: press Connect again`);
  return { accountId: id, name: name || SITE[p].name };
}

/** X's access token lasts two hours; LinkedIn's sixty days. */
const expiry = (now: number, t: Tokens, p: Social) => new Date(now + (t.expires_in ?? (p === "x" ? 7200 : 60 * 86_400)) * 1000).toISOString();

export function createSocialConnect(deps: { env: SocialEnv; fetch?: typeof fetch; now?: () => number }) {
  const pending = new Map<string, { userId: string; platform: Social; verifier: string; at: number }>();
  const now = deps.now ?? Date.now;
  const doFetch = deps.fetch ?? fetch;
  return {
    ready: (p: Social) => socialReady(deps.env, p),
    start(userId: string, p: Social): string {
      const k = keys(deps.env, p);
      if (!k) throw new SocialError(`Connecting ${SITE[p].name} isn't open yet`);
      for (const [s, v] of pending) if (now() - v.at > 10 * 60_000) pending.delete(s);
      const state = randomBytes(24).toString("base64url");
      const verifier = randomBytes(48).toString("base64url");
      pending.set(state, { userId, platform: p, verifier, at: now() });
      const u = new URL(SITE[p].authorize);
      u.search = new URLSearchParams({ response_type: "code", client_id: k.id, redirect_uri: k.redirect, state, scope: SITE[p].scope, ...(p === "x" ? { code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" } : {}) }).toString();
      return u.toString();
    },
    async finish(p: Social, params: URLSearchParams, vault: (userId: string) => SocialVault | null): Promise<{ userId: string }> {
      const state = params.get("state") ?? "";
      const s = pending.get(state);
      pending.delete(state);
      if (!s || s.platform !== p || now() - s.at > 10 * 60_000) throw new SocialError("This sign-in link has expired: press Connect again");
      const code = params.get("code") ?? "";
      if (params.get("error") || !code) throw new SocialError(`${SITE[p].name} wasn't connected`);
      const k = keys(deps.env, p);
      const v = vault(s.userId);
      if (!k || !v) throw new SocialError(`Connecting ${SITE[p].name} isn't open yet`);
      const t = await tokens(deps.env, p, { grant_type: "authorization_code", code, redirect_uri: k.redirect, ...(p === "x" ? { code_verifier: s.verifier } : {}) }, doFetch);
      await v.save({ ...(await who(p, t.access_token, doFetch)), token: t.access_token, ...(t.refresh_token ? { refresh: t.refresh_token } : {}), expiresAt: expiry(now(), t, p), connectedAt: new Date(now()).toISOString() });
      return { userId: s.userId };
    },
    /** Revokes at the platform (best effort), then forgets our copy, so nothing can be sent from that second on. */
    async disconnect(p: Social, vault: SocialVault | null): Promise<void> {
      const c = await vault?.load();
      if (c && socialReady(deps.env, p)) await form(deps.env, p, SITE[p].revoke, { token: c.refresh ?? c.token }, doFetch).catch(() => undefined);
      await vault?.remove();
    },
  };
}
export type SocialConnect = ReturnType<typeof createSocialConnect>;

const refreshing = new Map<SocialVault | string, Promise<SocialConnection>>();

/** X: a new access token when the old one has run out. One at a time per user, because each refresh token works once. */
export function freshToken(env: SocialEnv, userId: string, vault: SocialVault, o: { now: number; fetch?: typeof fetch }): Promise<SocialConnection> {
  const busy = refreshing.get(userId);
  if (busy) return busy;
  const run = (async () => {
    const c = await vault.load();
    if (!c) throw new SocialError("X isn't connected");
    if (Date.parse(c.expiresAt) - o.now > 60_000) return c;
    try {
      const t = await tokens(env, "x", { grant_type: "refresh_token", refresh_token: c.refresh ?? "" }, o.fetch ?? fetch);
      const next = { ...c, token: t.access_token, refresh: t.refresh_token ?? c.refresh, expiresAt: expiry(o.now, t, "x"), needsReconnect: false };
      await vault.save(next);
      return next;
    } catch (e) {
      if (e instanceof SocialError) await vault.save({ ...c, needsReconnect: true });
      throw e;
    }
  })().finally(() => refreshing.delete(userId));
  refreshing.set(userId, run);
  return run;
}

/** connected, or again: LinkedIn a week before its access ends, X when a refresh was refused. */
export async function socialState(env: SocialEnv, p: Social, userId: string, vault: SocialVault | null, o: { now: number; fetch?: typeof fetch }): Promise<{ state: "soon" | "off" | "connected" | "again" | "unchecked"; account: string | null }> {
  if (!socialReady(env, p) || !vault) return { state: "soon", account: null };
  let c = await vault.load();
  if (!c) return { state: "off", account: null };
  const account = p === "linkedin" ? `${c.name}, personal page` : c.name;
  if (p === "x" && !c.needsReconnect) {
    try {
      c = await freshToken(env, userId, vault, o);
    } catch (e) {
      return { state: e instanceof SocialError ? "again" : "unchecked", account };
    }
  }
  const ends = p === "linkedin" && Date.parse(c.expiresAt) - o.now < 7 * 86_400_000;
  return { state: c.needsReconnect || ends ? "again" : "connected", account };
}
