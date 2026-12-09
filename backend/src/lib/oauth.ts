// YouTube OAuth for a desktop app: loopback redirect on 127.0.0.1 with PKCE, refresh token in data/youtube-token.json.
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { readJSON, writeJSON } from "./store.ts";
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

const RECONNECT = "Your YouTube connection was made with another Google app: press Connect YouTube again (Profile)";

/** E19: whether the saved token can be refreshed with this client: it exists, and was made by it (or doesn't say). */
export function tokenFits(dataDir: string, clientId: string | undefined): boolean {
  const saved = readJSON(tokenPath(dataDir), null) as SavedToken | null;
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
  writeJSON(tokenPath(c.dataDir), token);
  return token;
}

/** Access tokens on demand: refreshed from the saved refresh token and cached until a minute before expiry. */
export function createAuth(c: OAuthClient) {
  let cached: { token: string; until: number } | null = null;
  const now = c.now ?? Date.now;
  return {
    loggedIn: () => existsSync(tokenPath(c.dataDir)),
    async accessToken(): Promise<string> {
      if (cached && cached.until > now()) return cached.token;
      const saved = readJSON(tokenPath(c.dataDir), null) as SavedToken | null;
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
export function readToken(dataDir: string): SavedToken | null {
  const saved = readJSON(tokenPath(dataDir), null) as SavedToken | null;
  return saved?.refresh_token ? saved : null;
}
