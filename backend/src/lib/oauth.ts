// YouTube OAuth: the browser flow (ytconnect.ts) and the desktop `login` (loopback on 127.0.0.1 with PKCE).
// S19.5: with users (MongoDB + SECRETS_KEY) the refresh token lives sealed in the user's `user_secrets` document and
// reaches a job as SHORTS_YT_TOKEN (still sealed); without them it is data/youtube-token.json, as before.
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { readJSON, writeJSON } from "./store.ts";
import { secretBox } from "./secrets.ts";
import { retrying } from "./retry.ts";

export const SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.force-ssl",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
] as const;

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

/** E19: `clientId` is the OAuth client that made the token (a client id isn't secret); older files have none. */
export type SavedToken = { refresh_token: string; scope: string; created: string; clientId?: string };

export const tokenPath = (dataDir: string) => join(dataDir, "youtube-token.json");
/** S19.5: the sealed token in a job's environment (set by envFor), and its name in the user's saved secrets. */
export const TOKEN_ENV = "SHORTS_YT_TOKEN";
export const TOKEN_SECRET = "YT_TOKEN";
type TokenEnv = { SECRETS_KEY?: string; SHORTS_YT_TOKEN?: string };

/** Where a new or removed token goes when it isn't the data folder's file (S19.5: the user's MongoDB document). */
export interface TokenVault {
  save(token: SavedToken): Promise<void>;
  remove(): Promise<void>;
}

const RECONNECT = "Your YouTube connection was made with another Google app: press Connect YouTube again (Profile)";

/**
 * E21: the refresh token is encrypted at rest ({ sealed }, AES-256-GCM with SECRETS_KEY) whenever SECRETS_KEY is set;
 * a plain file from before is read once and rewritten sealed. Without SECRETS_KEY (login off, local) it stays plain.
 */
export function writeToken(dataDir: string, token: SavedToken, env: { SECRETS_KEY?: string } = process.env): void {
  const box = secretBox(env);
  writeJSON(tokenPath(dataDir), box ? { sealed: box.seal(JSON.stringify(token)) } : token);
}

/** Opens a sealed token. */
function openToken(sealed: string, env: TokenEnv): SavedToken {
  const box = secretBox(env);
  if (!box) throw new Error("The YouTube connection is encrypted, but SECRETS_KEY isn't set in backend/.env");
  return JSON.parse(box.open(sealed)) as SavedToken;
}

/**
 * The saved token, or null: the job's SHORTS_YT_TOKEN first (S19.5, from MongoDB), else the data folder's file (sealed
 * or plain; a plain one is sealed on the way when SECRETS_KEY is set).
 */
export function loadToken(dataDir: string, env: TokenEnv = process.env): SavedToken | null {
  if (env.SHORTS_YT_TOKEN?.trim()) return openToken(env.SHORTS_YT_TOKEN.trim(), env);
  return fileToken(dataDir, env);
}

/** Only the data folder's file (the local store, and the old place moved into MongoDB by envFor). */
export function fileToken(dataDir: string, env: TokenEnv = process.env): SavedToken | null {
  const raw = readJSON(tokenPath(dataDir), null) as (SavedToken & { sealed?: string }) | null;
  if (!raw) return null;
  if (typeof raw.sealed === "string") return openToken(raw.sealed, env);
  if (raw.refresh_token && secretBox(env)) writeToken(dataDir, raw, env);
  return raw;
}

/** Whether there is a token at all (without opening it). */
export const hasToken = (dataDir: string, env: TokenEnv = process.env): boolean => !!env.SHORTS_YT_TOKEN?.trim() || existsSync(tokenPath(dataDir));

/** E19: whether the saved token can be refreshed with this client: it exists, and was made by it (or doesn't say). */
export function tokenFits(dataDir: string, clientId: string | undefined, env: TokenEnv = process.env): boolean {
  const saved = loadToken(dataDir, env);
  return !!saved?.refresh_token && (!saved.clientId || saved.clientId === clientId);
}

const base64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function pkce(): { verifier: string; challenge: string } {
  const verifier = base64url(randomBytes(48));
  return { verifier, challenge: base64url(createHash("sha256").update(verifier).digest()) };
}

export function authUrl(clientId: string, redirectUri: string, state: string, challenge: string): string {
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return `${AUTH_URL}?${q}`;
}

/** Scopes we asked for that Google didn't grant. */
export const missingScopes = (granted: string) => SCOPES.filter((s) => !granted.split(/\s+/).includes(s));

export interface OAuthClient {
  clientId?: string;
  clientSecret?: string;
  dataDir: string;
  /** Where the token is read from (SHORTS_YT_TOKEN, SECRETS_KEY); default process.env, as in a job. */
  env?: TokenEnv;
  /** S19.5: a token known already (just exchanged), used instead of reading it. */
  saved?: SavedToken;
  /** S19.5: where a new token is saved instead of the data folder's file. */
  vault?: TokenVault | null;
  fetch?: typeof fetch;
  now?: () => number;
}

function requireClient(c: OAuthClient): { id: string; secret: string } {
  if (!c.clientId || !c.clientSecret)
    throw new Error("No YouTube app to sign in with: add your own in Profile → Connections → YouTube (or, on a server you run, SHARED_YT_CLIENT_ID/SECRET in .env)");
  return { id: c.clientId, secret: c.clientSecret };
}

async function postForm(doFetch: typeof fetch, body: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await doFetch(TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body) });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = String(json.error ?? res.status);
    if (err === "invalid_grant") throw new Error("Your YouTube connection expired or was removed: press Connect YouTube again (Profile)");
    throw new Error(`Google token request failed: ${err}${json.error_description ? ` (${json.error_description})` : ""}`);
  }
  return json;
}

/** Exchanges the redirect's code for tokens and saves the refresh token. */
export async function exchangeCode(c: OAuthClient, code: string, redirectUri: string, verifier: string): Promise<SavedToken> {
  const { id, secret } = requireClient(c);
  const json = await postForm(c.fetch ?? retrying(fetch, { retryWrites: true }), {
    code, client_id: id, client_secret: secret, redirect_uri: redirectUri, grant_type: "authorization_code", code_verifier: verifier,
  });
  if (typeof json.refresh_token !== "string") throw new Error("Google sent no refresh token: remove the app's access at myaccount.google.com/permissions and press Connect YouTube again");
  const scope = String(json.scope ?? "");
  const missing = missingScopes(scope);
  if (missing.length) throw new Error(`Not all permissions were granted (missing: ${missing.map((s) => s.split("/").at(-1)).join(", ")}): press Connect YouTube again and tick every box`);
  const token: SavedToken = { refresh_token: json.refresh_token, scope, created: new Date((c.now ?? Date.now)()).toISOString(), clientId: id };
  if (c.vault) await c.vault.save(token);
  else writeToken(c.dataDir, token, c.env ?? process.env);
  return token;
}

/** Access tokens on demand: refreshed from the saved refresh token and cached until a minute before expiry. */
export function createAuth(c: OAuthClient) {
  let cached: { token: string; until: number } | null = null;
  const now = c.now ?? Date.now;
  return {
    loggedIn: () => hasToken(c.dataDir, c.env ?? process.env),
    async accessToken(): Promise<string> {
      if (cached && cached.until > now()) return cached.token;
      const saved = c.saved ?? loadToken(c.dataDir, c.env ?? process.env);
      if (!saved?.refresh_token) throw new Error("YouTube isn't connected: press Connect YouTube (Profile)");
      const { id, secret } = requireClient(c);
      if (saved.clientId && saved.clientId !== id) throw new Error(RECONNECT);
      const json = await postForm(c.fetch ?? retrying(fetch, { retryWrites: true }), { client_id: id, client_secret: secret, refresh_token: saved.refresh_token, grant_type: "refresh_token" });
      const token = String(json.access_token ?? "");
      if (!token) throw new Error("Google returned no access token");
      cached = { token, until: now() + (Number(json.expires_in ?? 3600) - 60) * 1000 };
      return token;
    },
  };
}
export type Auth = ReturnType<typeof createAuth>;

export type YouTubeStatus = "connected" | "reconnect" | "none";

/**
 * E21: the real state of a user's YouTube connection, for the Profile badge: "connected" only after a token refresh
 * just worked with every permission; "reconnect" when Google refused it (or it was made with another app, or a
 * permission is missing); "none" when there is no connection. One OAuth token call (not a YouTube API call).
 */
export async function checkYouTube(c: OAuthClient): Promise<YouTubeStatus> {
  let saved: SavedToken | null;
  try {
    saved = c.saved ?? loadToken(c.dataDir, c.env ?? process.env);
  } catch {
    return "reconnect";
  }
  if (!saved?.refresh_token) return "none";
  if (!c.clientId || !c.clientSecret || (saved.clientId && saved.clientId !== c.clientId) || missingScopes(saved.scope).length) return "reconnect";
  try {
    await createAuth({ ...c, fetch: c.fetch ?? fetch }).accessToken();
    return "connected";
  } catch {
    return "reconnect";
  }
}

/** Opens a URL in the default browser (no shell). */
export function openBrowser(url: string): void {
  const [cmd, args] =
    process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  spawn(cmd, args, { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
}

/**
 * The `login` command: a one-shot server on 127.0.0.1 receives Google's redirect, checks `state`,
 * and exchanges the code (PKCE). Resolves with the saved token.
 */
export function login(c: OAuthClient, opts: { open?: (url: string) => void; log?: (s: string) => void; timeoutMs?: number } = {}): Promise<SavedToken> {
  const { id } = requireClient(c);
  const log = opts.log ?? console.log;
  const state = base64url(randomBytes(16));
  const { verifier, challenge } = pkce();
  return new Promise((done, fail) => {
    const server = createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname !== "/") return void res.writeHead(404).end();
      const finish = (status: number, text: string) => res.writeHead(status, { "content-type": "text/plain; charset=utf-8" }).end(text);
      const close = () => {
        clearTimeout(timer);
        server.close();
      };
      if (url.searchParams.get("state") !== state) return finish(400, "This sign-in link doesn't match: run `login` again.");
      const error = url.searchParams.get("error");
      if (error) {
        finish(400, `Sign-in cancelled (${error}). You can close this tab.`);
        close();
        return fail(new Error(`YouTube sign-in was cancelled (${error})`));
      }
      try {
        const token = await exchangeCode(c, url.searchParams.get("code") ?? "", redirect, verifier);
        finish(200, "Shorts Agent is signed in to YouTube. You can close this tab.");
        close();
        done(token);
      } catch (e) {
        finish(500, `Sign-in failed: ${e instanceof Error ? e.message : e}`);
        close();
        fail(e);
      }
    });
    let redirect = "";
    const timer = setTimeout(() => {
      server.close();
      fail(new Error("Timed out waiting for the YouTube sign-in (5 minutes): run `login` again"));
    }, opts.timeoutMs ?? 5 * 60_000);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      redirect = `http://127.0.0.1:${port}`;
      const url = authUrl(id, redirect, state, challenge);
      log(`Opening Google sign-in. If no browser opens, visit:\n${url}`);
      (opts.open ?? openBrowser)(url);
    });
  });
}

/** The saved refresh token of a data folder, or null. */
export function readToken(dataDir: string, env: TokenEnv = process.env): SavedToken | null {
  const saved = loadToken(dataDir, env);
  return saved?.refresh_token ? saved : null;
}
