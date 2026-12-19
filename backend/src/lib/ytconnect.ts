// Connect YouTube from the browser (E14): each user signs in to their own Google account with an OAuth client: their
// own (Profile → Connections) or, E19, the site's shared one (SHARED_YT_* in .env, given as YT_* by envFor). Google redirects back to YT_REDIRECT_URL (default the local dashboard's
// /api/youtube/callback); the refresh token is saved sealed in the user's MongoDB document (S19.5; without it, their data
// folder), and their channel fills the profile.
import { randomBytes } from "node:crypto";
import { rmSync } from "node:fs";
import { z } from "zod";
import { authUrl, createAuth, exchangeCode, pkce, readToken, tokenPath, type OAuthClient, type TokenVault } from "./oauth.ts";

export const DEFAULT_REDIRECT = "http://127.0.0.1:4789/api/youtube/callback";

export interface MyChannel {
  id: string;
  title: string;
  /** "@name", or "" when the channel has no handle. */
  handle: string;
  description: string;
  avatar: string | null;
  subscribers: number | null;
  videoCount: number;
}

const mine = z.looseObject({
  items: z
    .array(
      z.looseObject({
        id: z.string(),
        snippet: z.looseObject({
          title: z.string(),
          description: z.string().optional(),
          customUrl: z.string().optional(),
          thumbnails: z.looseObject({}).catchall(z.looseObject({ url: z.string() })).optional(),
        }),
        statistics: z.looseObject({ subscriberCount: z.string().optional(), videoCount: z.string().optional(), hiddenSubscriberCount: z.boolean().optional() }).optional(),
      }),
    )
    .default([]),
});

/** The channel of whoever the access token belongs to; null when that Google account has no channel. */
export async function myChannel(accessToken: string, doFetch: typeof fetch = fetch): Promise<MyChannel | null> {
  const res = await doFetch("https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true", { headers: { authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error(`YouTube didn't return your channel (HTTP ${res.status})`);
  const item = mine.parse(await res.json()).items[0];
  if (!item) return null;
  const t = item.snippet.thumbnails ?? {};
  const avatar = (t.high ?? t.medium ?? t.default)?.url ?? null;
  const handle = item.snippet.customUrl ? (item.snippet.customUrl.startsWith("@") ? item.snippet.customUrl : `@${item.snippet.customUrl}`) : "";
  const s = item.statistics;
  return {
    id: item.id,
    title: item.snippet.title,
    handle,
    description: item.snippet.description ?? "",
    avatar: avatar && /^https:\/\//.test(avatar) ? avatar : null,
    subscribers: s?.hiddenSubscriberCount || s?.subscriberCount === undefined ? null : Number(s.subscriberCount),
    videoCount: Number(s?.videoCount ?? 0),
  };
}

interface Pending {
  userId: string;
  dataDir: string;
  /** The OAuth client that started it (the user's own, S14.9, or the site's shared one, E19): the code is exchanged with the same one. */
  clientId: string;
  clientSecret: string;
  verifier: string;
  at: number;
}

export interface ConnectDeps {
  env: { YT_CLIENT_ID?: string; YT_CLIENT_SECRET?: string; YT_REDIRECT_URL?: string; SHORTS_KEYS?: string };
  fetch?: typeof fetch;
  now?: () => number;
}

/** Who a token belongs to, for Disconnect: `env` is the user's job env (it carries their sealed token, S19.5). */
export interface TokenOwner {
  userId: string;
  dataDir: string;
  env?: { SECRETS_KEY?: string; SHORTS_YT_TOKEN?: string };
  /** Where it is kept (sealed in MongoDB); null: the data folder's file only. */
  vault?: TokenVault | null;
}

/** S19.5: a user's token vault (Users.tokens), or null for the data folder's file. */
export type Vaults = (userId: string, dataDir: string) => TokenVault | null;

/** The connect flow: start() gives Google's URL for one user; finish() checks `state` and saves the token. */
export function createConnect(deps: ConnectDeps) {
  const pending = new Map<string, Pending>();
  const now = deps.now ?? Date.now;
  const redirect = () => deps.env.YT_REDIRECT_URL?.trim() || DEFAULT_REDIRECT;
  const client = (p: Pick<Pending, "dataDir" | "clientId" | "clientSecret">): OAuthClient => ({ clientId: p.clientId, clientSecret: p.clientSecret, dataDir: p.dataDir, ...(deps.fetch ? { fetch: deps.fetch } : {}) });

  return {
    redirect,
    /** `env`: the user's job env (envFor): their own Google app, else the site's shared one (E19). */
    start(userId: string, dataDir: string, env: ConnectDeps["env"] = deps.env): string {
      const clientId = env.YT_CLIENT_ID?.trim() ?? "";
      const clientSecret = env.YT_CLIENT_SECRET?.trim() ?? "";
      // S19.7: where the site brings the keys, a user can't add any: this is the site owner's to fix (SHARED_YT_*).
      if ((!clientId || !clientSecret) && env.SHORTS_KEYS === "platform") throw new Error("Connecting YouTube isn't available right now: the site's YouTube app isn't set up. Please tell the site owner");
      if (!clientId || !clientSecret) throw new Error("Add your YouTube app keys (client ID and client secret) in Profile → Connections first");
      for (const [k, p] of pending) if (now() - p.at > 10 * 60_000) pending.delete(k); // links last 10 minutes
      const state = randomBytes(24).toString("base64url");
      const { verifier, challenge } = pkce();
      pending.set(state, { userId, dataDir, clientId, clientSecret, verifier, at: now() });
      return authUrl(clientId, redirect(), state, challenge);
    },
    /** Google's redirect: the token is saved (vaults: sealed in MongoDB, else the user's data folder); returns their user id and channel. */
    async finish(params: URLSearchParams, vaults?: Vaults): Promise<{ userId: string; channel: MyChannel | null }> {
      const state = params.get("state") ?? "";
      const p = pending.get(state);
      pending.delete(state);
      if (!p || now() - p.at > 10 * 60_000) throw new Error("This YouTube sign-in link has expired: press Connect YouTube again");
      const error = params.get("error");
      if (error) throw new Error(error === "access_denied" ? "YouTube wasn't connected: the permissions weren't allowed" : `Google said: ${error}`);
      const saved = await exchangeCode({ ...client(p), vault: vaults?.(p.userId, p.dataDir) ?? null }, params.get("code") ?? "", redirect(), p.verifier);
      const token = await createAuth({ ...client(p), saved }).accessToken();
      return { userId: p.userId, channel: await myChannel(token, deps.fetch ?? fetch) };
    },
    /** Disconnect: asks Google to revoke the token (best effort) and deletes it. */
    async disconnect(who: TokenOwner): Promise<void> {
      let saved = null;
      try {
        saved = readToken(who.dataDir, who.env ?? process.env);
      } catch {
        // can't be opened: nothing to revoke, it is removed below all the same
      }
      if (saved) await (deps.fetch ?? fetch)(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(saved.refresh_token)}`, { method: "POST" }).catch(() => undefined);
      if (who.vault) await who.vault.remove();
      rmSync(tokenPath(who.dataDir), { force: true });
    },
  };
}
export type Connect = ReturnType<typeof createConnect>;
