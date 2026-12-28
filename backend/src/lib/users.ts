// Several users (E14): each login email is one user with their own profile + settings (MongoDB), their own data
// folder (runs, collections, YouTube token, logs) and their own keys. The owner (OWNER_EMAIL) is the existing user:
// `SHORTS_USER_ID` (default "owner") with backend/data/ as before; everyone else gets data/users/<userId>/.
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { liveLock } from "../autorun.ts";
import { configSchema, type Config } from "./schemas.ts";
import { checkSecret, hasSharedYouTube, OWN_ONLY_NAMES, secretBox, SHARED_YT_NAMES, USER_SECRET_NAMES, type SecretBox } from "./secrets.ts";

import { createStore, type StorageInfo, type Store } from "./store.ts";
import { limitFor, validTimezone } from "./quota.ts";
import { claudeLoginHere } from "./llm.ts";
import { CLONE, SARVAM_DEFAULT } from "./voices.ts";
import { defaultChoices, features, providerKeyNames, savedKeyUsable } from "./features.ts";
import { runLockAlive } from "./lock.ts";
import { fileToken, TOKEN_ENV, TOKEN_SECRET, tokenPath, type SavedToken, type TokenVault } from "./oauth.ts";
import type { VideoDoc } from "./db.ts";
import { videoDocOf } from "./videos.ts";
import { syncVideo } from "./videofiles.ts";
import { SOCIAL_SECRET, type Social, type SocialConnection, type SocialVault } from "./social.ts";
import { IG_SECRET, type IgConnection, type IgVault } from "./igconnect.ts";

export const USER_ID = /^[a-z0-9][a-z0-9_-]{0,39}$/;

/** A user's data folder: the owner keeps data/, every other user gets data/users/<userId>/. */
export function userDataDir(root: string, userId: string, ownerId: string): string {
  if (!USER_ID.test(userId)) throw new Error(`"${userId}" isn't a valid user id`);
  return userId === ownerId ? join(root, "data") : join(root, "data", "users", userId);
}

export { dataDirFromEnv } from "./store.ts";

/** A new user's first config: the app's settings with an empty profile and none of the owner's own lists. */
export function newUserConfig(base: Config, userId: string): Config {
  const c = structuredClone(base);
  Object.assign(c, { channel: "", handle: "", niche: "", description: "", audience: "" });
  // S19.7: the picture and id of the owner's channel are the owner's too.
  delete c.avatar;
  delete c.channelId;
  c.research = { ...c.research, searches: [], channels: [] };
  delete c.reply; // S19.6: unused; never the owner's
  // E18: a cloned voice is the owner's own voice: never copied. E21: a new user starts on the feature config's
  // defaults (voice provider and model, writer, video model), never the owner's choices; with no clone yet, Fish
  // speaks with the free Kokoro voice until they record their own.
  const d = defaultChoices();
  c.llm = { ...c.llm, provider: d.llm.provider as Config["llm"]["provider"], openaiModel: d.llm.openaiModel || c.llm.openaiModel, geminiModel: d.llm.geminiModel || c.llm.geminiModel };
  c.models = { ...c.models, text: d.models.text || c.models.text, research: d.models.research || c.models.research, video: d.models.video };
  c.video = {
    ...c.video,
    clones: {},
    engine: d.video.engine as Config["video"]["engine"],
    ...(d.video.fishModel ? { fishModel: d.video.fishModel as Config["video"]["fishModel"] } : {}),
    // S18.6: never the owner's Sarvam voice choice if it is their clone.
    sarvamVoice: c.video.sarvamVoice === CLONE ? SARVAM_DEFAULT.english : c.video.sarvamVoice,
    sarvamHinglishVoice: c.video.sarvamHinglishVoice === CLONE ? SARVAM_DEFAULT.hinglish : c.video.sarvamHinglishVoice,
  };
  // E24: none of the owner's quota settings (global default, audit, their own limits): a new user starts on the default.
  c.quota = configSchema.shape.quota.parse(undefined);
  // Archived masters go to the user's own folder inside the archive.
  c.archive = { ...c.archive, root: `${c.archive.root.replace(/[/\\]+$/, "")}/users/${userId}` };
  return c;
}

/**
 * S19.7: accounts made before new users stopped getting the owner's channel picture and id: true when this profile
 * still carries them (no channel of its own, or the owner's id without a YouTube connection).
 */
export const hasBorrowedChannel = (c: Config, owner: Config, connected: boolean): boolean =>
  !connected && !!(c.avatar || c.channelId) && (!c.channel.trim() || (!!c.channelId && c.channelId === owner.channelId));

/** Profile, settings, keys and videos of every user (MongoDB, or memory in tests and the e2e fixture). */
export interface UserDirectory {
  info: StorageInfo;
  /** The user for a login email: the owner's id for OWNER_EMAIL, else this email's user (created on first sight). */
  userIdFor(email: string): Promise<string>;
  /** Every user id, the owner's first. */
  userIds(): Promise<string[]>;
  /** E24: every user with their login email (null before their first login), the owner's first: Admin → Users. */
  accounts(): Promise<{ userId: string; email: string | null }[]>;
  loadConfig(userId: string): Promise<Config | null>;
  saveConfig(userId: string, config: Config): Promise<void>;
  /** The user's saved keys, still sealed. */
  secrets(userId: string): Promise<Record<string, string>>;
  setSecret(userId: string, name: string, sealed: string | null): Promise<void>;
  /** E16: the key names already copied in from the owner's .env (each name once), or null if never. */
  envImported(userId: string): Promise<string[] | null>;
  setEnvImported(userId: string, at: Date, names: string[]): Promise<void>;
  upsertVideo?(doc: VideoDoc): Promise<void>;
  deleteVideo?(userId: string, episode: string): Promise<void>;
  /** S19.11: every record of this user: account, profile, videos, keys, LinkedIn, and their login (codes, sessions). */
  deleteUser(userId: string, email: string | null): Promise<void>;
}

/** A UserDirectory in memory (tests, e2e fixture). */
export function memoryDirectory(ownerId: string, ownerEmail: string, configs: Record<string, Config> = {}): UserDirectory & { emails: Map<string, string> } {
  const emails = new Map<string, string>();
  const cfgs = new Map(Object.entries(configs));
  const secrets = new Map<string, Record<string, string>>();
  const imported = new Map<string, string[]>();
  return {
    envImported: async (id) => imported.get(id) ?? null,
    setEnvImported: async (id, _at, names) => void imported.set(id, [...names]),
    emails,
    info: { kind: "file", db: null, host: null, user: ownerId },
    async userIdFor(email) {
      if (email === ownerEmail) return ownerId;
      let id = emails.get(email);
      if (!id) emails.set(email, (id = newUserId()));
      return id;
    },
    userIds: async () => [ownerId, ...emails.values()],
    accounts: async () => [{ userId: ownerId, email: ownerEmail || null }, ...[...emails].map(([email, userId]) => ({ userId, email }))],
    loadConfig: async (id) => (cfgs.has(id) ? structuredClone(cfgs.get(id)!) : null),
    saveConfig: async (id, c) => void cfgs.set(id, structuredClone(c)),
    secrets: async (id) => ({ ...(secrets.get(id) ?? {}) }),
    async setSecret(id, name, sealed) {
      const s = { ...(secrets.get(id) ?? {}) };
      if (sealed === null) delete s[name];
      else s[name] = sealed;
      secrets.set(id, s);
    },
    async deleteUser(id) {
      cfgs.delete(id);
      secrets.delete(id);
      imported.delete(id);
      for (const [e, u] of emails) if (u === id) emails.delete(e);
    },
  };
}

export const newUserId = () => `u-${randomBytes(6).toString("base64url").toLowerCase().replace(/[^a-z0-9]/g, "x").slice(0, 8)}`;

/** One signed-in user, as the API and the tick see them. */
export interface UserContext {
  userId: string;
  email: string | null;
  owner: boolean;
  store: Store;
}

export interface UsersDeps {
  root: string;
  dir: UserDirectory;
  /** The owner's user id (SHORTS_USER_ID, default "owner") and their already-open store. */
  ownerId: string;
  ownerStore: Store;
  env: NodeJS.ProcessEnv;
  now?: () => Date;
}

/** Looks users up and keeps one open store per user. */
export function createUsers(deps: UsersDeps) {
  const stores = new Map<string, Store>([[deps.ownerId, deps.ownerStore]]);
  const byEmail = new Map<string, string>();
  let box: SecretBox | null | undefined;
  const sealer = () => (box === undefined ? (box = secretBox(deps.env)) : box);

  async function storeOf(userId: string): Promise<Store> {
    const open = stores.get(userId);
    if (open) return open;
    const s = createStore(deps.root, deps.now, userDataDir(deps.root, userId, deps.ownerId));
    let config = await deps.dir.loadConfig(userId);
    if (!config) {
      config = newUserConfig(deps.ownerStore.cfg(), userId);
      await deps.dir.saveConfig(userId, config);
    } else if (hasBorrowedChannel(config, deps.ownerStore.cfg(), !!(await deps.dir.secrets(userId))[TOKEN_SECRET])) {
      delete config.avatar;
      delete config.channelId;
      await deps.dir.saveConfig(userId, config);
    }
    s.attach({
      info: { ...deps.dir.info, user: userId },
      config,
      saveConfig: (c) => deps.dir.saveConfig(userId, c),
      ...(deps.dir.upsertVideo ? { onRunSaved: videoSaver(userId, deps.dir) } : {}),
      close: async () => {},
    });
    stores.set(userId, s);
    return s;
  }

  /**
   * S19.5: the user's sealed YouTube token from MongoDB. A token still in the data folder (before S19.5, or the CLI's
   * `login`) is moved in once: sealed into the user's document, then the file is deleted. Null when there is none.
   */
  async function sealedToken(userId: string, dataDir: string, saved: Record<string, string>): Promise<string | null> {
    const b = sealer();
    if (!b) return null;
    if (saved[TOKEN_SECRET]) return saved[TOKEN_SECRET];
    let old: SavedToken | null = null;
    try {
      old = fileToken(dataDir, deps.env);
    } catch {
      return null; // sealed with another SECRETS_KEY: left alone, Connect YouTube makes a new one
    }
    if (!old?.refresh_token) return null;
    const sealed = b.seal(JSON.stringify(old));
    await deps.dir.setSecret(userId, TOKEN_SECRET, sealed);
    rmSync(tokenPath(dataDir), { force: true });
    console.log(`youtube (${userId}): the connection moved from the data folder into MongoDB (encrypted)`);
    return sealed;
  }

  return {
    ownerId: deps.ownerId,
    async forEmail(email: string): Promise<UserContext> {
      let id = byEmail.get(email);
      if (!id) byEmail.set(email, (id = await deps.dir.userIdFor(email)));
      return { userId: id, email, owner: id === deps.ownerId, store: await storeOf(id) };
    },
    async forId(userId: string): Promise<UserContext> {
      return { userId, email: null, owner: userId === deps.ownerId, store: await storeOf(userId) };
    },
    /**
     * The environment a user's job runs with, the same rule for everyone, the owner included (E16): only the keys they
     * saved in Set up (YouTube app, Claude, OpenAI, Telegram). The .env values of those, and Claude's
     * other sign-ins (this machine's login), are taken out; .env keeps the app's own settings (MongoDB, SMTP, voice…).
     * E19: a user with no YouTube app of their own gets the site's shared one (SHARED_YT_* → YT_*, SHORTS_YT_APP).
     */
    async envFor(u: Pick<UserContext, "userId" | "owner" | "store">): Promise<NodeJS.ProcessEnv> {
      const env: NodeJS.ProcessEnv = { ...deps.env, SHORTS_USER_ID: u.userId, SHORTS_DATA_DIR: u.store.dataDir };
      delete env[TOKEN_ENV]; // S19.5: never another user's (the CLI's own env may carry the owner's)
      // Locally (claudeLoginHere) this computer's Claude login stays: Claude runs on it, not on a key.
      const login = claudeLoginHere(deps.env) ? [] : ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_AUTH_TOKEN"];
      for (const n of [...OWN_ONLY_NAMES, ...login]) delete env[n];
      env.SHORTS_OWN_KEYS = "1";
      env.SHORTS_OWNER = u.owner ? "1" : "0"; // E17: only the owner's edits may change the shared scene library
      // E17: the user's daily video limit travels with their jobs (the scheduled day and `run --new` check it).
      // E24: the owner's settings hold the global default and the day's timezone; the user's own hold their limit.
      const global = deps.ownerStore.cfg().quota;
      const limit = limitFor(u.owner, u.store.cfg().quota, global, deps.env);
      env.SHORTS_DAILY_VIDEOS = limit === null ? "none" : String(limit);
      env.SHORTS_QUOTA_TZ = validTimezone(global.timezone);
      env.SHORTS_QUOTA_REFUND = global.refundFailed ? "1" : "0";
      const saved = await deps.dir.secrets(u.userId);
      const b = Object.keys(saved).length ? sealer() : null;
      // E21: features.yml decides which saved keys count (platform mode: the site's keys; hidden sections: none).
      for (const n of USER_SECRET_NAMES) if (saved[n] && b && savedKeyUsable(n)) env[n] = b.open(saved[n]);
      if (features().keys.mode === "platform") {
        env.SHORTS_KEYS = "platform";
        for (const n of [...providerKeyNames(), "FAL_KEY"]) if (deps.env[n]?.trim()) env[n] = deps.env[n]!.trim();
      }
      // E19: no YouTube app of their own → the site's shared one (the OAuth pair together; the API key on its own).
      if (!(env.YT_CLIENT_ID && env.YT_CLIENT_SECRET) && hasSharedYouTube(deps.env)) {
        env.YT_CLIENT_ID = deps.env.SHARED_YT_CLIENT_ID!.trim();
        env.YT_CLIENT_SECRET = deps.env.SHARED_YT_CLIENT_SECRET!.trim();
        env.SHORTS_YT_APP = "shared";
      } else if (env.YT_CLIENT_ID && env.YT_CLIENT_SECRET) env.SHORTS_YT_APP = "own";
      if (!env.YT_API_KEY && deps.env.SHARED_YT_API_KEY?.trim()) {
        env.YT_API_KEY = deps.env.SHARED_YT_API_KEY.trim();
        env.SHORTS_YT_KEY = "shared";
      }
      for (const n of Object.values(SHARED_YT_NAMES)) delete env[n];
      // S19.5: the YouTube token travels sealed; the job opens it with SECRETS_KEY only when it calls YouTube.
      const token = await sealedToken(u.userId, u.store.dataDir, saved);
      if (token) env[TOKEN_ENV] = token;
      return env;
    },
    /** S19.5: where this user's YouTube token is saved (sealed in MongoDB); null without SECRETS_KEY (the file, as before). */
    tokens(userId: string, dataDir: string): TokenVault | null {
      const b = sealer();
      if (!b) return null;
      return {
        async save(token: SavedToken) {
          await deps.dir.setSecret(userId, TOKEN_SECRET, b.seal(JSON.stringify(token)));
          rmSync(tokenPath(dataDir), { force: true });
        },
        async remove() {
          await deps.dir.setSecret(userId, TOKEN_SECRET, null);
          rmSync(tokenPath(dataDir), { force: true });
        },
      };
    },
    /** E52 (#206, #207): LinkedIn and X, sealed like Instagram; null without SECRETS_KEY. */
    social(userId: string, platform: Social): SocialVault | null {
      const b = sealer();
      if (!b) return null;
      const name = SOCIAL_SECRET[platform];
      return {
        async load() {
          const sealed = (await deps.dir.secrets(userId))[name];
          return sealed ? (JSON.parse(b.open(sealed)) as SocialConnection) : null;
        },
        async save(c: SocialConnection) {
          await deps.dir.setSecret(userId, name, b.seal(JSON.stringify(c)));
        },
        async remove() {
          await deps.dir.setSecret(userId, name, null);
        },
      };
    },
    /** Instagram (#124): the user's connection (token + account), sealed in their MongoDB document; null without SECRETS_KEY. */
    instagram(userId: string): IgVault | null {
      const b = sealer();
      if (!b) return null;
      return {
        async load() {
          const sealed = (await deps.dir.secrets(userId))[IG_SECRET];
          return sealed ? (JSON.parse(b.open(sealed)) as IgConnection) : null;
        },
        async save(c: IgConnection) {
          await deps.dir.setSecret(userId, IG_SECRET, b.seal(JSON.stringify(c)));
        },
        async remove() {
          await deps.dir.setSecret(userId, IG_SECRET, null);
        },
      };
    },
    /**
     * S19.11 Delete Profile: removes every record of a user (never the owner) and their folders: data (runs, collections,
     * recordings, logs) and archive. Calls at providers (YouTube, cloned voices, stored videos) come first, in the API.
     */
    /** E60: where the owner's site-wide files are. */
    ownerStoreDir: deps.ownerStore.dataDir,
    async deleteAccount(userId: string): Promise<void> {
      if (userId === deps.ownerId) throw new Error("The owner's account can't be deleted");
      const email = (await deps.dir.accounts()).find((a) => a.userId === userId)?.email ?? null;
      const store = await storeOf(userId);
      const archive = resolve(deps.root, store.cfg().archive.root);
      await deps.dir.deleteUser(userId, email);
      stores.delete(userId);
      for (const [e, id] of byEmail) if (id === userId) byEmail.delete(e);
      rmSync(store.dataDir, { recursive: true, force: true });
      if (archive.includes(`users`) && archive.endsWith(userId)) rmSync(archive, { recursive: true, force: true });
    },
    /** The key names this user saved themselves (not the shared ones). */
    async ownKeys(userId: string): Promise<string[]> {
      return Object.keys(await deps.dir.secrets(userId)).filter((n) => (USER_SECRET_NAMES as readonly string[]).includes(n));
    },
    async saveSecret(userId: string, name: string, value: string | null): Promise<void> {
      if (value === null) return deps.dir.setSecret(userId, name, null);
      const b = sealer();
      if (!b) throw new Error("Saving keys needs SECRETS_KEY in backend/.env (ask the owner of this dashboard)");
      await deps.dir.setSecret(userId, name, b.seal(value));
    },
    userIds: () => deps.dir.userIds(),
    accounts: () => deps.dir.accounts(),
    /**
     * Once (E16): the owner's personal keys from .env are copied, sealed, into their saved keys, so switching to one rule
     * for everyone stops nothing. importedFromEnv keeps it once: a key the owner later removes is never brought back. Returns
     * what happened, for one start-up line.
     */
    async importOwnerKeys(): Promise<string> {
      const done = (await deps.dir.envImported(deps.ownerId)) ?? [];
      const todo = USER_SECRET_NAMES.filter((n) => !done.includes(n)); // a key name added later is copied once too
      if (!todo.length) return "";
      const saved = await deps.dir.secrets(deps.ownerId);
      if (!sealer()) return "Keys: SECRETS_KEY isn't set in backend/.env, so your .env keys can't be copied into MongoDB";
      const copied: string[] = [];
      const skipped: string[] = [];
      for (const n of todo) {
        const v = deps.env[n]?.trim();
        if (!v || saved[n]) continue;
        if (checkSecret(n, v)) skipped.push(n);
        else (await deps.dir.setSecret(deps.ownerId, n, sealer()!.seal(v)), copied.push(n));
      }
      await deps.dir.setEnvImported(deps.ownerId, new Date(), [...done, ...todo]);
      return [
        copied.length ? `Keys: copied your ${copied.join(", ")} from .env into MongoDB (edit them in Set up)` : "",
        skipped.length ? `Keys: not copied, they don't look right: ${skipped.join(", ")} (add them in Set up)` : "",
      ].filter(Boolean).join("\n");
    },
  };
}
export type Users = ReturnType<typeof createUsers>;

/** Every run save keeps the user's video document up to date (as lib/persist.ts does for the owner). */
function videoSaver(userId: string, dir: UserDirectory) {
  return async (run: Parameters<NonNullable<import("./store.ts").StoreBackend["onRunSaved"]>>[0]) => {
    await syncVideo(run, videoDocOf(userId, run), { upsert: (d) => dir.upsertVideo!(d), remove: async (ep) => dir.deleteVideo?.(userId, ep) });
  };
}

/** Every user's data folder that exists: data/ and data/users/<id>/. */
export function allDataDirs(root: string): string[] {
  const base = join(root, "data");
  const users = join(base, "users");
  return [base, ...(existsSync(users) ? readdirSync(users).filter((d) => USER_ID.test(d)).map((d) => join(users, d)) : [])];
}

/** A video being made anywhere (any user's pipeline or scheduled day): the one-at-a-time limit (JOBS_PARALLEL). */
export function busyJobs(root: string): number {
  return allDataDirs(root).reduce((n, d) => n + (runLockAlive(join(d, "run.lock")) || liveLock(d) ? 1 : 0), 0);
}
