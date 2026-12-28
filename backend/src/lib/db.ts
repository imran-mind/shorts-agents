// MongoDB: users, each user's profile + settings, each user's videos (with their file paths), and the login data
// (auth_users, auth_codes, auth_sessions: hashes only, E13).
// The ONLY module that imports the driver. Without MONGODB_URI the backend uses config.json (lib/store.ts) instead.
import { trackEvent } from "./events.ts";
import { MongoClient, type Collection } from "mongodb";
import { IMPORTED_BEFORE_VOICE } from "./secrets.ts";
import type { AuthStore, AuthUserDoc, CodeDoc, SessionDoc } from "./auth.ts";
import { newUserId, type UserDirectory } from "./users.ts";
import { configSchema, type Config } from "./schemas.ts";
import type { StorageInfo } from "./store.ts";
import type { LinkedInStore } from "./linkedin.ts";
import type { Doc, Kind, PostStore, Stored } from "./posts.ts";
import type { LinkedInPost, LinkedInProfile } from "../api/types.ts";

export interface DbEnv {
  MONGODB_URI?: string;
  MONGODB_DB?: string;
  SHORTS_USER_ID?: string;
}

/** The profile part of the config: who the channel is. Everything else in the config is settings. */
export const PROFILE_KEYS = ["channel", "handle", "niche", "description", "audience"] as const;
type ProfileKey = (typeof PROFILE_KEYS)[number];

export interface UserDoc {
  _id: string;
  /** The login email (E14); unset for a user nobody has signed in as yet. */
  email?: string;
  name: string;
  handle: string;
  createdAt: Date;
  updatedAt: Date;
}
export interface ProfileDoc {
  userId: string;
  profile: Pick<Config, ProfileKey>;
  settings: Omit<Config, ProfileKey>;
  updatedAt: Date;
}
export interface VideoPaths {
  mp4: string;
  cover: string | null;
  sheet: string | null;
  archive: string | null;
  uploadPack: string | null;
}
export interface VideoDoc {
  userId: string;
  episode: string;
  runId: string;
  date: string;
  title: string;
  version: number;
  status: string;
  seconds: number | null;
  costUsd: number;
  makeMs: number | null;
  youtubeId: string | null;
  postAt: string | null;
  paths: VideoPaths;
  createdAt?: Date;
  updatedAt?: Date;
}

/** Where the data lives, for status lines and the dashboard (never the full URI: it can hold a password). */
export type { StorageInfo } from "./store.ts";

export const DEFAULT_DB = "shorts_agent";
export const DEFAULT_USER = "owner";
const USER_ID = /^[a-z0-9][a-z0-9_-]{0,39}$/;

/** The database settings from the environment; null when MONGODB_URI isn't set (file mode). */
export function dbSettings(env: DbEnv): { uri: string; name: string; user: string } | null {
  const uri = env.MONGODB_URI?.trim();
  const user = userIdOf(env);
  if (!uri) return null;
  if (!/^mongodb(\+srv)?:\/\//.test(uri)) throw new Error("MONGODB_URI in backend/.env must start with mongodb:// or mongodb+srv://");
  const name = env.MONGODB_DB?.trim() || DEFAULT_DB;
  if (!/^[A-Za-z0-9_-]{1,63}$/.test(name)) throw new Error("MONGODB_DB in backend/.env may use letters, digits, _ and - only");
  return { uri, name, user };
}

export function userIdOf(env: DbEnv): string {
  const user = env.SHORTS_USER_ID?.trim() || DEFAULT_USER;
  if (!USER_ID.test(user)) throw new Error("SHORTS_USER_ID in backend/.env: lowercase letters, digits, _ and - (up to 40)");
  return user;
}

/** "mongodb://me:secret@db.example.com:27017/x?y" → "db.example.com:27017". */
export function safeHost(uri: string): string {
  const rest = uri.replace(/^mongodb(\+srv)?:\/\//, "");
  return rest.replace(/^[^@/]*@/, "").split(/[/?]/)[0] ?? "";
}

/** Config → the user's profile document (profile keys apart from the settings). */
export function toProfileDoc(userId: string, config: Config, now: Date): ProfileDoc {
  const profile = {} as Record<string, unknown>;
  const settings = { ...config } as Record<string, unknown>;
  for (const k of PROFILE_KEYS) {
    profile[k] = config[k];
    delete settings[k];
  }
  return { userId, profile: profile as ProfileDoc["profile"], settings: settings as ProfileDoc["settings"], updatedAt: now };
}

/** The user's profile document → a validated config (the same shape config.json has). */
export function fromProfileDoc(doc: Pick<ProfileDoc, "profile" | "settings" | "userId">): Config {
  const r = configSchema.safeParse({ ...doc.settings, ...doc.profile });
  if (!r.success) throw new Error(`The MongoDB profile of user "${doc.userId}" isn't a valid config: ${r.error.issues.map((i) => i.path.join(".") + " " + i.message).join("; ")}`);
  return r.data;
}

export interface Database {
  info: StorageInfo;
  /** The user's config, or null when this user has no profile yet. */
  loadConfig(userId: string): Promise<Config | null>;
  /** Saves the user's profile + settings and keeps the user record's name and handle in step. */
  saveConfig(userId: string, config: Config): Promise<void>;
  upsertVideo(doc: VideoDoc): Promise<void>;
  /** Deletes a video's entry (E15: one day after the video was done, with its files). */
  deleteVideo(userId: string, episode: string): Promise<void>;
  videos(userId: string): Promise<VideoDoc[]>;
  countVideos(userId: string): Promise<number>;
  users(): Promise<UserDoc[]>;
  /** Login users, codes and sessions (E13). */
  auth: AuthStore;
  /** Every user's profile, settings, keys and videos, by login email (E14). */
  directory(ownerId: string, ownerEmail: string | undefined): UserDirectory;
  /** E36: each user's LinkedIn profile and posts. */
  linkedin: LinkedInStore;
  /** E45: each user's idea sets and posts. */
  posts: PostStore;
  /** Drops the whole database (tests only). */
  dropDatabase(): Promise<void>;
  close(): Promise<void>;
}

/**
 * Connects when MONGODB_URI is set (null otherwise) and makes sure the indexes exist.
 * A database that can't be reached fails fast with a message that says what to do.
 */
/**
 * A user's saved keys (E14/E16): one document per user, each value sealed (lib/secrets.ts).
 * { userId, keys: { YT_API_KEY: "v1.…", OPENAI_API_KEY: "v1.…" }, importedFromEnv?, updatedAt }
 */
export interface SecretsDoc {
  userId: string;
  keys: Record<string, string>;
  /** When the owner's .env keys were copied in, and which names (each copied once; older records: IMPORTED_BEFORE_VOICE). */
  importedFromEnv?: Date;
  importedNames?: string[];
  updatedAt: Date;
}
/** Key names are upper-case env names: safe as field names (no dots, no $). */
const KEY_NAME = /^[A-Z][A-Z0-9_]*$/;
type OldSecretRow = { _id?: unknown; userId: string; name?: string; sealed?: string; updatedAt?: Date };

/**
 * Before: one document per key ({ userId, name, sealed }). Now: one per user. Moves old rows into their user's document
 * (the "_ENV_IMPORTED" row becomes importedFromEnv), deletes them, and drops the old (userId, name) index. Safe to run again.
 */
export async function migrateUserSecrets(col: Collection<OldSecretRow & Partial<SecretsDoc>>): Promise<number> {
  const old = await col.find({ name: { $exists: true } }).toArray();
  const byUser = new Map<string, OldSecretRow[]>();
  for (const r of old) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);
  if (old.length) await col.dropIndex("userId_1_name_1").catch(() => {}); // it would refuse a second document with no name
  for (const [userId, rows] of byUser) {
    const set: Record<string, unknown> = {};
    for (const r of rows) {
      if (r.name === "_ENV_IMPORTED") set.importedFromEnv = r.updatedAt ?? new Date();
      else if (r.name && KEY_NAME.test(r.name) && typeof r.sealed === "string") set[`keys.${r.name}`] = r.sealed;
    }
    const latest = rows.reduce((t, r) => (r.updatedAt && r.updatedAt > t ? r.updatedAt : t), new Date(0));
    await col.updateOne({ userId, name: { $exists: false } }, { $set: { ...set, updatedAt: latest }, $setOnInsert: { userId } }, { upsert: true });
    await col.deleteMany({ userId, name: { $exists: true } });
  }
  return old.length;
}

export async function connectDb(env: DbEnv, opts: { timeoutMs?: number } = {}): Promise<Database | null> {
  const s = dbSettings(env);
  if (!s) return null;
  const client = new MongoClient(s.uri, { serverSelectionTimeoutMS: opts.timeoutMs ?? 4000, appName: "shorts-agent" });
  try {
    await client.connect();
    await client.db(s.name).command({ ping: 1 });
  } catch (e) {
    await client.close().catch(() => {});
    throw new Error(
      `Can't reach MongoDB at ${safeHost(s.uri)} (MONGODB_URI in backend/.env): ${e instanceof Error ? e.message : e}. ` +
        `Start it (Windows: the "MongoDB" service) or remove MONGODB_URI to use config.json.`,
    );
  }
  const db = client.db(s.name);
  const users: Collection<UserDoc> = db.collection("users");
  const profiles: Collection<ProfileDoc> = db.collection("profiles");
  const videos: Collection<VideoDoc> = db.collection("videos");
  await Promise.all([
    profiles.createIndex({ userId: 1 }, { unique: true }),
    videos.createIndex({ userId: 1, episode: 1 }, { unique: true }),
    videos.createIndex({ userId: 1, date: -1 }),
  ]);
  const authUsers: Collection<AuthUserDoc> = db.collection("auth_users");
  const codes: Collection<CodeDoc> = db.collection("auth_codes");
  const sessions: Collection<SessionDoc> = db.collection("auth_sessions");
  const counts: Collection<{ _id: string; n: number; expiresAt: Date }> = db.collection("auth_counts");
  const userSecrets: Collection<SecretsDoc> = db.collection("user_secrets");
  // E36: one LinkedIn profile per user (posts come with S36.5).
  const liProfiles: Collection<{ userId: string; profile: LinkedInProfile; updatedAt: Date }> = db.collection("linkedin_profiles");
  const liPosts: Collection<LinkedInPost & { userId: string }> = db.collection("linkedin_posts");
  await Promise.all([liProfiles.createIndex({ userId: 1 }, { unique: true }), liPosts.createIndex({ userId: 1, id: 1 }, { unique: true }), liPosts.createIndex({ userId: 1, day: 1 })]);
  const postView = { projection: { _id: 0, userId: 0 } } as const;
  const linkedin: LinkedInStore = {
    profile: async (userId) => (await liProfiles.findOne({ userId }))?.profile ?? null,
    saveProfile: async (userId, profile) =>
      void (await liProfiles.updateOne({ userId }, { $set: { profile, updatedAt: new Date() }, $setOnInsert: { userId } }, { upsert: true })),
    posts: (userId, from, to) => {
      const day: Record<string, string> = {};
      if (from) day.$gte = from;
      if (to) day.$lte = to;
      return liPosts.find({ userId, ...(from || to ? { day } : {}) }, postView).sort({ day: 1, createdAt: 1 }).toArray() as Promise<LinkedInPost[]>;
    },
    post: (userId, id) => liPosts.findOne({ userId, id }, postView) as Promise<LinkedInPost | null>,
    // Keyed by userId + id: a post id from another user can never overwrite theirs (the unique index refuses it).
    savePost: async (userId, post) => void (await liPosts.replaceOne({ userId, id: post.id }, { ...post, userId }, { upsert: true })),
    deletePost: async (userId, id) => (await liPosts.deleteOne({ userId, id })).deletedCount === 1,
  };
  // E45 (#157): the new app's idea sets and posts; a save names the version it read.
  type Row = Stored<Doc> & { userId: string };
  const appCols: Record<Kind, Collection<Row>> = { sets: db.collection<Row>("idea_sets"), posts: db.collection<Row>("app_posts"), usage: db.collection<Row>("app_usage"), mail: db.collection<Row>("app_mail"), numbers: db.collection<Row>("app_numbers") };
  await Promise.all(Object.values(appCols).map((col) => col.createIndex({ userId: 1, id: 1 }, { unique: true })));
  const noIds = { projection: { _id: 0, userId: 0 } };
  const posts: PostStore = {
    list: <T extends Doc>(userId: string, kind: Kind) => appCols[kind].find({ userId }, noIds).toArray() as unknown as Promise<Stored<T>[]>,
    get: <T extends Doc>(userId: string, kind: Kind, id: string) => appCols[kind].findOne({ userId, id }, noIds) as unknown as Promise<Stored<T> | null>,
    put: async (userId, kind, doc, was) => {
      const row = { ...doc, userId } as Row;
      if (was) return (await appCols[kind].replaceOne({ userId, id: doc.id, version: was }, row)).matchedCount === 1;
      // Two first saves at once: the unique index refuses the second.
      return appCols[kind].insertOne(row).then(
        () => true,
        (e: { code?: number }) => {
          if (e.code === 11000) return false;
          throw e;
        },
      );
    },
  };
  await migrateUserSecrets(db.collection("user_secrets"));
  await Promise.all([
    users.createIndex({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: "string" } } }),
    userSecrets.createIndex({ userId: 1 }, { unique: true }),
    authUsers.createIndex({ email: 1 }, { unique: true }),
    codes.createIndex({ email: 1 }, { unique: true }),
    codes.createIndex({ sentAt: 1 }, { expireAfterSeconds: 3600 }), // kept an hour for the hourly cap, then gone
    sessions.createIndex({ tokenHash: 1 }, { unique: true }),
    sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    counts.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }), // a day's counters go two days later
  ]);
  const noId = { projection: { _id: 0 } } as const;
  const auth: AuthStore = {
    getCode: (email) => codes.findOne({ email }, noId),
    putCode: async (doc) => void (await codes.replaceOne({ email: doc.email }, doc, { upsert: true })),
    async login(email, at) {
      const r = await authUsers.updateOne({ email }, { $set: { lastLoginAt: at }, $setOnInsert: { email, createdAt: at } }, { upsert: true });
      return r.upsertedCount > 0;
    },
    putSession: async (doc) => void (await sessions.insertOne({ ...doc })),
    getSession: (tokenHash) => sessions.findOne({ tokenHash }, noId),
    deleteSession: async (tokenHash) => void (await sessions.deleteOne({ tokenHash })),
    isUser: async (email) => (await authUsers.countDocuments({ email }, { limit: 1 })) > 0,
    count: async (key) => (await counts.findOne({ _id: key }))?.n ?? 0,
    async bump(key, cap) {
      try {
        // Only a counter under its cap matches; at the cap the upsert collides with the existing _id: nothing is added.
        const r = await counts.updateOne({ _id: key, n: { $lt: cap } }, { $inc: { n: 1 }, $setOnInsert: { expiresAt: new Date(Date.now() + 2 * 86_400_000) } }, { upsert: true });
        return r.modifiedCount + r.upsertedCount > 0;
      } catch (e) {
        if ((e as { code?: number }).code !== 11000) throw e;
        // The counter exists: either it's at the cap, or another first request of the day created it a moment ago.
        const again = await counts.updateOne({ _id: key, n: { $lt: cap } }, { $inc: { n: 1 } });
        return again.modifiedCount > 0;
      }
    },
  };

  return {
    info: { kind: "mongodb", db: s.name, host: safeHost(s.uri), user: s.user },
    async loadConfig(userId) {
      const doc = await profiles.findOne({ userId }, noId);
      return doc ? fromProfileDoc(doc) : null;
    },
    async saveConfig(userId, config) {
      const now = new Date();
      const doc = toProfileDoc(userId, config, now);
      await profiles.updateOne({ userId }, { $set: doc }, { upsert: true });
      await users.updateOne(
        { _id: userId },
        { $set: { name: config.channel, handle: config.handle, updatedAt: now }, $setOnInsert: { createdAt: now } },
        { upsert: true },
      );
    },
    async deleteVideo(userId, episode) {
      await videos.deleteOne({ userId, episode });
    },
    async upsertVideo(v) {
      const now = new Date();
      const { createdAt: _c, updatedAt: _u, ...fields } = v;
      await videos.updateOne({ userId: v.userId, episode: v.episode }, { $set: { ...fields, updatedAt: now }, $setOnInsert: { createdAt: now } }, { upsert: true });
    },
    videos: (userId) => videos.find({ userId }, noId).sort({ episode: 1 }).toArray(),
    countVideos: (userId) => videos.countDocuments({ userId }),
    users: () => users.find({}).sort({ _id: 1 }).toArray(),
    auth,
    directory(ownerId, ownerEmail) {
      const self = this as Database;
      return {
        info: { ...self.info, user: ownerId },
        async userIdFor(email) {
          const now = new Date();
          if (ownerEmail && email === ownerEmail) {
            // The owner's existing user (SHORTS_USER_ID) gets this login email.
            await users.updateOne({ _id: ownerId }, { $set: { email, updatedAt: now }, $setOnInsert: { name: "", handle: "", createdAt: now } }, { upsert: true });
            return ownerId;
          }
          const found = await users.findOne({ email });
          if (found) return found._id;
          try {
            const id = newUserId();
            await users.insertOne({ _id: id, email, name: "", handle: "", createdAt: now, updatedAt: now });
            trackEvent("SignupCompleted", { userId: id }); // #22: a new account (internal id only)
            return id;
          } catch (e) {
            const again = await users.findOne({ email }); // two first logins at once: the other one won
            if (again) return again._id;
            throw e;
          }
        },
        async userIds() {
          const ids = (await users.find({}, { projection: { _id: 1 } }).toArray()).map((u) => u._id);
          return [ownerId, ...ids.filter((id) => id !== ownerId)];
        },
        async accounts() {
          const rows = await users.find({}, { projection: { _id: 1, email: 1 } }).toArray();
          const owner = rows.find((u) => u._id === ownerId);
          return [{ userId: ownerId, email: owner?.email ?? ownerEmail ?? null }, ...rows.filter((u) => u._id !== ownerId).map((u) => ({ userId: u._id, email: u.email ?? null }))];
        },
        loadConfig: (id) => self.loadConfig(id),
        saveConfig: (id, c) => self.saveConfig(id, c),
        async secrets(userId) {
          return { ...((await userSecrets.findOne({ userId }))?.keys ?? {}) };
        },
        // One field changes in one operation ($set / $unset), so two saves at once never lose each other's key.
        async setSecret(userId, name, sealed) {
          if (!KEY_NAME.test(name)) throw new Error(`"${name}" isn't a key name`);
          const at = new Date();
          if (sealed === null) await userSecrets.updateOne({ userId }, { $unset: { [`keys.${name}`]: "" }, $set: { updatedAt: at } });
          else await userSecrets.updateOne({ userId }, { $set: { [`keys.${name}`]: sealed, updatedAt: at }, $setOnInsert: { userId } }, { upsert: true });
        },
        async envImported(userId) {
          const d = await userSecrets.findOne({ userId });
          return d?.importedFromEnv ? (d.importedNames ?? [...IMPORTED_BEFORE_VOICE]) : null;
        },
        async setEnvImported(userId, at, names) {
          await userSecrets.updateOne({ userId }, { $set: { importedFromEnv: at, importedNames: names, updatedAt: at }, $setOnInsert: { userId } }, { upsert: true });
        },
        upsertVideo: (doc) => self.upsertVideo(doc),
        deleteVideo: (userId, episode) => self.deleteVideo(userId, episode),
        async deleteUser(userId, email) {
          if (userId === ownerId) throw new Error("The owner's account can't be deleted");
          await Promise.all([
            users.deleteOne({ _id: userId }),
            profiles.deleteMany({ userId }),
            videos.deleteMany({ userId }),
            userSecrets.deleteMany({ userId }),
            liProfiles.deleteMany({ userId }),
            liPosts.deleteMany({ userId }),
            // E58 S58.9 (#249): and the new app's ideas, posts, usage, emails and numbers: nothing is left to go out.
            ...Object.values(appCols).map((col) => col.deleteMany({ userId })),
            ...(email ? [authUsers.deleteMany({ email }), codes.deleteMany({ email }), sessions.deleteMany({ email })] : []),
          ]);
        },
      };
    },
    linkedin,
    posts,
    dropDatabase: async () => void (await db.dropDatabase()),
    close: () => client.close(),
  };
}

/** One status line: where profile, settings and videos are kept. */
export function storageLine(info: StorageInfo, videos?: number): string {
  return info.kind === "mongodb"
    ? `Storage: MongoDB ${info.db} at ${info.host} (user ${info.user})${videos == null ? "" : ` · ${videos} video${videos === 1 ? "" : "s"}`}`
    : `Storage: config.json (set MONGODB_URI in backend/.env to use MongoDB; user ${info.user})`;
}
