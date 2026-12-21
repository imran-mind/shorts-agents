// Connect Instagram from Profile (epic #123, story #124): the same shape as ytconnect.ts. The site's own Instagram app
// (IG_APP_ID / IG_APP_SECRET from Secret Manager) serves every user; `state` is random, kept 10 minutes, and checked on
// the way back. The connection (long-lived token + account) is sealed with SECRETS_KEY in the user's MongoDB document.
import { randomBytes } from "node:crypto";
import { authUrl, fetchProfile, isProfessional, exchangeCode, InstagramError, longLivedToken, refreshToken, SWITCH_STEPS, type IgAccountType } from "./instagram.ts";
import { secLog } from "./seclog.ts";
import { trackEvent } from "./events.ts";

export const IG_SECRET = "IG_CONNECTION";
export const IG_REDIRECT = "http://127.0.0.1:4789/api/instagram/callback";

export interface IgConnection {
  igUserId: string;
  username: string;
  accountType: IgAccountType;
  avatar: string | null;
  /** The long-lived token. Never sent to the browser. */
  token: string;
  /** ISO time the token stops working unless refreshed. */
  expiresAt: string;
  connectedAt: string;
  /** ISO time of the last refresh (the background job, story #125). */
  refreshedAt?: string;
  /** Set when Instagram refused the token: the Profile card asks to reconnect, and publishing stops. */
  needsReconnect?: boolean;
}

/** Where a user's Instagram connection is kept: sealed in MongoDB (null when there is no SECRETS_KEY). */
export interface IgVault {
  load(): Promise<IgConnection | null>;
  save(c: IgConnection): Promise<void>;
  remove(): Promise<void>;
}

export interface IgConnectDeps {
  env: { IG_APP_ID?: string; IG_APP_SECRET?: string; IG_REDIRECT_URL?: string; SHORTS_KEYS?: string };
  fetch?: typeof fetch;
  now?: () => number;
}

interface Pending {
  userId: string;
  at: number;
}

export const isIgConfigured = (env: IgConnectDeps["env"]): boolean => !!env.IG_APP_ID?.trim() && !!env.IG_APP_SECRET?.trim();

export function createInstagramConnect(deps: IgConnectDeps) {
  const pending = new Map<string, Pending>();
  const now = deps.now ?? Date.now;
  const redirect = () => deps.env.IG_REDIRECT_URL?.trim() || IG_REDIRECT;
  const doFetch = deps.fetch ?? fetch;

  return {
    redirect,
    /** Google-style URL for one user; throws a message the user can act on when Instagram isn't set up. */
    start(userId: string): string {
      if (!isIgConfigured(deps.env)) throw new Error("Connecting Instagram isn't available right now: the site's Instagram app isn't set up yet. Please tell the site owner");
      for (const [k, p] of pending) if (now() - p.at > 10 * 60_000) pending.delete(k);
      const state = randomBytes(24).toString("base64url");
      pending.set(state, { userId, at: now() });
      return authUrl({ clientId: deps.env.IG_APP_ID!.trim(), redirectUri: redirect(), state });
    },
    /** Instagram's redirect: checks `state`, exchanges the code, makes the token long-lived, and checks the account. */
    async finish(params: URLSearchParams, vault: (userId: string) => IgVault | null): Promise<{ userId: string; connection: IgConnection }> {
      const state = params.get("state") ?? "";
      const p = pending.get(state);
      pending.delete(state);
      if (!p || now() - p.at > 10 * 60_000) throw new InstagramError("This Instagram sign-in link has expired: press Connect Instagram again", "AUTH");
      const error = params.get("error_reason") ?? params.get("error");
      if (error) throw new InstagramError(error === "user_denied" ? "Instagram wasn't connected: the permissions weren't allowed" : `Instagram said: ${error}`, "AUTH");
      const code = params.get("code") ?? "";
      if (!code) throw new InstagramError("Instagram didn't send a code: press Connect Instagram again", "AUTH");
      const appId = deps.env.IG_APP_ID!.trim();
      const secret = deps.env.IG_APP_SECRET!.trim();
      const short = await exchangeCode({ clientId: appId, clientSecret: secret, redirectUri: redirect(), code, fetch: doFetch });
      const long = await longLivedToken({ clientSecret: secret, accessToken: short.accessToken, fetch: doFetch });
      const profile = await fetchProfile(long.accessToken, doFetch);
      if (!isProfessional(profile)) throw new InstagramError(`@${profile.username} is a personal account. ${SWITCH_STEPS}`, "NOT_PROFESSIONAL");
      const t = new Date(now());
      const connection: IgConnection = {
        igUserId: profile.id,
        username: profile.username,
        accountType: profile.accountType,
        avatar: profile.avatar,
        token: long.accessToken,
        expiresAt: new Date(t.getTime() + long.expiresIn * 1000).toISOString(),
        connectedAt: t.toISOString(),
      };
      const v = vault(p.userId);
      if (!v) throw new InstagramError("Connecting Instagram needs SECRETS_KEY in backend/.env (ask the site owner)", "AUTH");
      await v.save(connection);
      return { userId: p.userId, connection };
    },
  };
}
export type InstagramConnect = ReturnType<typeof createInstagramConnect>;

// ---------- Status, refresh and disconnect (#125) ----------

/** connected: a test call worked · reconnect: Instagram refused the token · unreachable: couldn't reach Instagram just now · none. */
export type IgStatus = "connected" | "reconnect" | "none" | "unreachable";
export interface IgStatusView {
  status: IgStatus;
  username: string | null;
  avatar: string | null;
}

const DAY = 24 * 60 * 60_000;
/** Refresh once the token is at least a day old and expires within 15 days (Meta allows a refresh only after a day). */
export const IG_REFRESH_AFTER_MS = DAY;
export const IG_REFRESH_WINDOW_MS = 15 * DAY;

/**
 * The badge's state. Green only when a real profile call works (never from the stored data alone). An expired or
 * refused token → reconnect, and the saved connection is flagged so the banner and publishing know.
 */
export async function igStatus(vault: IgVault | null, o: { now: number; fetch?: typeof fetch }): Promise<IgStatusView> {
  const none: IgStatusView = { status: "none", username: null, avatar: null };
  if (!vault) return none;
  const c = await vault.load();
  if (!c) return none;
  const reconnect: IgStatusView = { status: "reconnect", username: c.username, avatar: c.avatar };
  if (c.needsReconnect || Date.parse(c.expiresAt) <= o.now) return reconnect;
  try {
    const p = await fetchProfile(c.token, o.fetch ?? fetch);
    return { status: "connected", username: p.username, avatar: p.avatar };
  } catch (e) {
    if (e instanceof InstagramError && e.code === "AUTH") {
      await vault.save({ ...c, needsReconnect: true });
      secLog("instagram.token-refresh-failed", { reason: "refused" });
      trackEvent("InstagramTokenRefreshFailed", { platform: "instagram", reason: "refused" });
      return reconnect;
    }
    return { status: "unreachable", username: c.username, avatar: c.avatar };
  }
}

export type RefreshResult = "none" | "skipped" | "refreshed" | "needs-reconnect" | "unreachable";

/** Refreshes the long-lived token when it is due (a day old, within 15 days of expiry). Never throws; never logs the token. */
export async function refreshIfDue(vault: IgVault | null, o: { now: number; fetch?: typeof fetch }): Promise<RefreshResult> {
  if (!vault) return "none";
  const c = await vault.load();
  if (!c) return "none";
  if (c.needsReconnect) return "needs-reconnect";
  const last = Date.parse(c.refreshedAt ?? c.connectedAt);
  const expires = Date.parse(c.expiresAt);
  if (o.now - last < IG_REFRESH_AFTER_MS || expires - o.now > IG_REFRESH_WINDOW_MS) return "skipped";
  try {
    const r = await refreshToken({ accessToken: c.token, fetch: o.fetch ?? fetch });
    await vault.save({ ...c, token: r.accessToken, expiresAt: new Date(o.now + r.expiresIn * 1000).toISOString(), refreshedAt: new Date(o.now).toISOString(), needsReconnect: false });
    return "refreshed";
  } catch (e) {
    if (e instanceof InstagramError && e.code === "AUTH") {
      await vault.save({ ...c, needsReconnect: true });
      secLog("instagram.token-refresh-failed", { reason: "refused" });
      trackEvent("InstagramTokenRefreshFailed", { platform: "instagram", reason: "refused" });
      return "needs-reconnect";
    }
    secLog("instagram.token-refresh-failed", { reason: "unreachable" });
    trackEvent("InstagramTokenRefreshFailed", { platform: "instagram", reason: "unreachable" });
    return "unreachable";
  }
}

/** Disconnect: forgets the token here (stops every Instagram publish for this user). Meta keeps its own grant until the user removes the app. */
export async function disconnectInstagram(vault: IgVault | null): Promise<void> {
  await vault?.remove();
}
