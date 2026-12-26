// E46 S46.2 (#163): Continue with Google (OpenID Connect, authorization code, plain fetch). Separate from Connect
// YouTube: the scopes are name, email and photo only. The id_token comes straight from Google's token endpoint over
// TLS, so its claims are checked without checking the signature (OpenID Connect Core 3.1.3.7). No token is stored,
// logged or sent to the browser.
import { randomBytes } from "node:crypto";

const AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
export const GOOGLE_COOKIE = "lgs_google";

export interface GoogleDeps {
  env: { GOOGLE_SIGNIN_CLIENT_ID?: string; GOOGLE_SIGNIN_CLIENT_SECRET?: string; GOOGLE_SIGNIN_REDIRECT_URL?: string };
  fetch?: typeof fetch;
  now?: () => Date;
}

export function createGoogleSignIn(deps: GoogleDeps) {
  const id = deps.env.GOOGLE_SIGNIN_CLIENT_ID?.trim() ?? "";
  const secret = deps.env.GOOGLE_SIGNIN_CLIENT_SECRET?.trim() ?? "";
  const redirect = deps.env.GOOGLE_SIGNIN_REDIRECT_URL?.trim() || "http://127.0.0.1:4789/api/auth/google/callback";
  const now = deps.now ?? (() => new Date());
  return {
    on: !!(id && secret),
    /** Where to send the browser, and the short-lived cookie that ties the answer to it (Lax: Google sends them back). */
    start(): { url: string; cookie: string } {
      const state = randomBytes(24).toString("base64url");
      const nonce = randomBytes(24).toString("base64url");
      const q = new URLSearchParams({ client_id: id, redirect_uri: redirect, response_type: "code", scope: "openid email profile", state, nonce, prompt: "select_account" });
      const secure = redirect.startsWith("https://") ? "; Secure" : "";
      return { url: `${AUTHORIZE}?${q}`, cookie: `${GOOGLE_COOKIE}=${state}.${nonce}; HttpOnly; SameSite=Lax; Path=/api/auth/google; Max-Age=600${secure}` };
    },
    /** The verified email Google answered with; throws otherwise. */
    async finish(cookies: string | undefined, query: URLSearchParams): Promise<string> {
      const kept = new RegExp(`(?:^|;\\s*)${GOOGLE_COOKIE}=([\\w-]+)\\.([\\w-]+)`).exec(cookies ?? "");
      const code = query.get("code");
      if (!kept || !code || query.get("state") !== kept[1]) throw new Error("state");
      const res = await (deps.fetch ?? fetch)(TOKEN, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: redirect, grant_type: "authorization_code" }),
      });
      if (!res.ok) throw new Error(`token ${res.status}`);
      const token = ((await res.json()) as { id_token?: string }).id_token ?? "";
      const c = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { iss?: string; aud?: string; exp?: number; nonce?: string; email?: string; email_verified?: boolean };
      if (c.iss !== "https://accounts.google.com" && c.iss !== "accounts.google.com") throw new Error("issuer");
      if (c.aud !== id) throw new Error("audience");
      if (!c.exp || c.exp * 1000 < now().getTime()) throw new Error("expired");
      if (c.nonce !== kept[2]) throw new Error("nonce");
      if (c.email_verified !== true || !c.email) throw new Error("email not verified");
      return c.email;
    },
  };
}
