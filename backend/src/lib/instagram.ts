// Instagram (epic #123, story #124): the Instagram API with Instagram Login. Pure helpers + Graph calls with an injected fetch.
// No Facebook Page is needed. Only professional accounts (Business or Creator) can publish through the API.
// Tokens never go into URLs we log: the short- and long-lived tokens travel in headers, except the two Meta endpoints that
// take the app secret in the query string (the long-lived exchange and refresh), which are never logged.

export const IG_OAUTH_URL = "https://www.instagram.com/oauth/authorize";
export const IG_TOKEN_URL = "https://api.instagram.com/oauth/access_token";
export const IG_GRAPH = "https://graph.instagram.com/v23.0";
export const IG_SCOPES = ["instagram_business_basic", "instagram_business_content_publish"] as const;
/** Long-lived tokens last 60 days; refresh them once they're older than a day and within 15 days of expiry. */
export const IG_TOKEN_DAY = 24 * 60 * 60_000;

export type IgAccountType = "BUSINESS" | "MEDIA_CREATOR" | "PERSONAL" | "";

export class InstagramError extends Error {
  constructor(
    message: string,
    /** NOT_PROFESSIONAL: a personal account; AUTH: token or permission problem; RETRY: try again later; API: other. */
    readonly code: "NOT_PROFESSIONAL" | "AUTH" | "RETRY" | "API",
  ) {
    super(message);
    this.name = "InstagramError";
  }
}

export interface IgProfile {
  id: string;
  username: string;
  accountType: IgAccountType;
  avatar: string | null;
}

/** Instagram's consent screen (Business Login for Instagram). `state` must be kept and checked on the way back. */
export function authUrl(o: { clientId: string; redirectUri: string; state: string }): string {
  const q = new URLSearchParams({
    client_id: o.clientId,
    redirect_uri: o.redirectUri,
    response_type: "code",
    scope: IG_SCOPES.join(","),
    state: o.state,
    force_authentication: "1",
  });
  return `${IG_OAUTH_URL}?${q}`;
}

/** Instagram's redirect carries `code` with a trailing "#_" that isn't part of it. */
export const cleanCode = (code: string): string => code.replace(/#_$/, "");

/** A readable reason from a Meta error body, without anything secret in it. */
async function metaError(res: Response, what: string): Promise<InstagramError> {
  const body = (await res.json().catch(() => null)) as { error_message?: string; error?: { message?: string; code?: number } } | null;
  const msg = body?.error_message ?? body?.error?.message ?? `HTTP ${res.status}`;
  const code = res.status === 429 || res.status >= 500 ? "RETRY" : res.status === 400 || res.status === 401 || res.status === 403 ? "AUTH" : "API";
  return new InstagramError(`Instagram didn't ${what} (${msg.slice(0, 200)})`, code);
}

/** Step 1 of the connection: the code becomes a short-lived token. */
export async function exchangeCode(o: { clientId: string; clientSecret: string; redirectUri: string; code: string; fetch?: typeof fetch }): Promise<{ accessToken: string; igUserId: string }> {
  const body = new URLSearchParams({ client_id: o.clientId, client_secret: o.clientSecret, grant_type: "authorization_code", redirect_uri: o.redirectUri, code: cleanCode(o.code) });
  const res = await (o.fetch ?? fetch)(IG_TOKEN_URL, { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded" } });
  if (!res.ok) throw await metaError(res, "finish signing you in");
  const json = (await res.json()) as { data?: { access_token?: string; user_id?: number | string }[] };
  const d = json.data?.[0];
  if (!d?.access_token || d.user_id === undefined) throw new InstagramError("Instagram didn't return a token", "AUTH");
  return { accessToken: d.access_token, igUserId: String(d.user_id) };
}

/** Step 2: the short-lived token becomes a long-lived one (60 days). */
export async function longLivedToken(o: { clientSecret: string; accessToken: string; fetch?: typeof fetch }): Promise<{ accessToken: string; expiresIn: number }> {
  const q = new URLSearchParams({ grant_type: "ig_exchange_token", client_secret: o.clientSecret });
  const res = await (o.fetch ?? fetch)(`${IG_GRAPH}/access_token?${q}`, { headers: { authorization: `Bearer ${o.accessToken}` } });
  if (!res.ok) throw await metaError(res, "give a long-lived token");
  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) throw new InstagramError("Instagram didn't return a long-lived token", "AUTH");
  return { accessToken: json.access_token, expiresIn: json.expires_in ?? 60 * 24 * 60 * 60 };
}

/** Refreshes a long-lived token (allowed once it is at least 24 hours old and not yet expired). */
export async function refreshToken(o: { accessToken: string; fetch?: typeof fetch }): Promise<{ accessToken: string; expiresIn: number }> {
  const res = await (o.fetch ?? fetch)(`${IG_GRAPH}/refresh_access_token?grant_type=ig_refresh_token`, { headers: { authorization: `Bearer ${o.accessToken}` } });
  if (!res.ok) throw await metaError(res, "refresh the connection");
  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) throw new InstagramError("Instagram didn't refresh the connection", "AUTH");
  return { accessToken: json.access_token, expiresIn: json.expires_in ?? 60 * 24 * 60 * 60 };
}

/** The account behind a token. This is also the "is it really working" test: a green badge needs this to succeed. */
export async function fetchProfile(accessToken: string, fetchFn: typeof fetch = fetch): Promise<IgProfile> {
  const q = new URLSearchParams({ fields: "user_id,username,account_type,profile_picture_url" });
  const res = await fetchFn(`${IG_GRAPH}/me?${q}`, { headers: { authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw await metaError(res, "return your account");
  const j = (await res.json()) as { user_id?: string | number; id?: string | number; username?: string; account_type?: string; profile_picture_url?: string };
  const id = j.user_id ?? j.id;
  if (id === undefined || !j.username) throw new InstagramError("Instagram didn't return your account", "AUTH");
  const type = (j.account_type ?? "").toUpperCase();
  const accountType: IgAccountType = type === "BUSINESS" || type === "MEDIA_CREATOR" ? type : type === "PERSONAL" ? "PERSONAL" : "";
  return { id: String(id), username: j.username, accountType, avatar: j.profile_picture_url && /^https:\/\//.test(j.profile_picture_url) ? j.profile_picture_url : null };
}

/** Publishing needs a professional account; a personal one gets the switch-over steps instead. */
export const isProfessional = (p: Pick<IgProfile, "accountType">): boolean => p.accountType === "BUSINESS" || p.accountType === "MEDIA_CREATOR";

export const SWITCH_STEPS = "Switch to a professional account in Instagram: Settings → Account type and tools → Switch to professional account (free). Choose Creator or Business, then press Try again.";
