// Several users (E14): each login email is one user with their own profile + settings (MongoDB), their own data
// folder (runs, collections, YouTube token, logs) and their own keys. The owner (OWNER_EMAIL) is the existing user:
// `SHORTS_USER_ID` (default "owner") with backend/data/ as before; everyone else gets data/users/<userId>/.
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { liveLock } from "../autorun.ts";
import type { Config } from "./schemas.ts";
import { PRIVATE_SECRET_NAMES, secretBox, USER_SECRET_NAMES, type SecretBox } from "./secrets.ts";
import { createStore, type StorageInfo, type Store } from "./store.ts";
import { runLockAlive } from "./lock.ts";
import type { VideoDoc } from "./db.ts";
import { videoDocOf } from "./videos.ts";
import { syncVideo } from "./videofiles.ts";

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
  c.research = { ...c.research, searches: [], channels: [] };
  c.reply = { ...c.reply, guideLink: "" };
  // Archived masters go to the user's own folder inside the archive.
  c.archive = { ...c.archive, root: `${c.archive.root.replace(/[/\\]+$/, "")}/users/${userId}` };
  return c;
}

/** Profile, settings, keys and videos of every user (MongoDB, or memory in tests and the e2e fixture). */
export interface UserDirectory {
  info: StorageInfo;
  /** The user for a login email: the owner's id for OWNER_EMAIL, else this email's user (created on first sight). */
  userIdFor(email: string): Promise<string>;
  /** Every user id, the owner's first. */
  userIds(): Promise<string[]>;
  loadConfig(userId: string): Promise<Config | null>;
  saveConfig(userId: string, config: Config): Promise<void>;
  /** The user's saved keys, still sealed. */
  secrets(userId: string): Promise<Record<string, string>>;
  setSecret(userId: string, name: string, sealed: string | null): Promise<void>;
  upsertVideo?(doc: VideoDoc): Promise<void>;
  deleteVideo?(userId: string, episode: string): Promise<void>;
}

/** A UserDirectory in memory (tests, e2e fixture). */
export function memoryDirectory(ownerId: string, ownerEmail: string, configs: Record<string, Config> = {}): UserDirectory & { emails: Map<string, string> } {
  const emails = new Map<string, string>();
  const cfgs = new Map(Object.entries(configs));
  const secrets = new Map<string, Record<string, string>>();
  return {
    emails,
    info: { kind: "file", db: null, host: null, user: ownerId },
    async userIdFor(email) {
      if (email === ownerEmail) return ownerId;
      let id = emails.get(email);
      if (!id) emails.set(email, (id = newUserId()));
      return id;
    },
    userIds: async () => [ownerId, ...emails.values()],
    loadConfig: async (id) => (cfgs.has(id) ? structuredClone(cfgs.get(id)!) : null),
    saveConfig: async (id, c) => void cfgs.set(id, structuredClone(c)),
    secrets: async (id) => ({ ...(secrets.get(id) ?? {}) }),
    async setSecret(id, name, sealed) {
      const s = { ...(secrets.get(id) ?? {}) };
      if (sealed === null) delete s[name];
      else s[name] = sealed;
      secrets.set(id, s);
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
     * The environment a user's job runs with: app keys from .env, replaced by the user's own where they saved them
     * (their Google app, S14.9); Telegram is only ever the user's own (never the owner's).
     */
    async envFor(u: Pick<UserContext, "userId" | "owner" | "store">): Promise<NodeJS.ProcessEnv> {
      const env: NodeJS.ProcessEnv = { ...deps.env, SHORTS_USER_ID: u.userId, SHORTS_DATA_DIR: u.store.dataDir };
      if (!u.owner) for (const n of PRIVATE_SECRET_NAMES) delete env[n];
      const saved = await deps.dir.secrets(u.userId);
      const b = Object.keys(saved).length ? sealer() : null;
      for (const n of USER_SECRET_NAMES) if (saved[n] && b) env[n] = b.open(saved[n]);
      return env;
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
