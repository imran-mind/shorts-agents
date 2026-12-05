// Opens the store's storage: with MONGODB_URI, MongoDB holds the user's profile + settings (seeded from config.json
// the first time); without it, config.json does, exactly as before. Called once by every entry point (cli.ts).
import { join } from "node:path";
import { connectDb, userIdOf, type Database, type DbEnv } from "./db.ts";
import { configSchema } from "./schemas.ts";
import { videoDocOf } from "./videos.ts";
import { syncVideo } from "./videofiles.ts";
import { writeJSON, type Store, type StorageInfo } from "./store.ts";

export interface Opened {
  info: StorageInfo;
  /** The open database (null in file mode). The store closes it on store.close(). */
  db: Database | null;
  /** True when this call created the user's profile from config.json. */
  seeded: boolean;
}

export async function openStore(store: Store, env: DbEnv): Promise<Opened> {
  const user = userIdOf(env);
  const db = await connectDb(env);
  if (!db) {
    store.setUser(user);
    return { info: store.storage(), db: null, seeded: false };
  }
  let config = await db.loadConfig(user);
  let seeded = false;
  if (!config) {
    config = store.cfg(); // config.json is the seed (and the defaults) for a user's first profile
    await db.saveConfig(user, config);
    seeded = true;
  }
  store.attach({
    info: db.info,
    config,
    saveConfig: (c) => db.saveConfig(user, c),
    // Every run save keeps the user's video document (paths, status, cost) up to date.
    onRunSaved: async (run) => {
      // An expired run (E15) deletes its entry instead: the files are gone too.
      await syncVideo(run, videoDocOf(user, run), { upsert: (d) => db.upsertVideo(d), remove: (ep) => db.deleteVideo(user, ep) });
    },
    close: () => db.close(),
  });
  return { info: db.info, db, seeded };
}

/** `db export`: the user's MongoDB profile + settings → config.json (to go back to file mode, or to look at it). */
export async function exportConfig(db: Database, root: string): Promise<string> {
  const user = db.info.user;
  const config = await db.loadConfig(user);
  if (!config) throw new Error(`MongoDB has no profile for user "${user}" yet: run \`db sync\` first`);
  const path = join(root, "config.json");
  writeJSON(path, configSchema.parse(config));
  return path;
}

/** `db sync`: every run file's video → the `videos` collection (idempotent). Returns how many videos it wrote. */
export async function syncVideos(store: Store, db: Database): Promise<number> {
  let n = 0;
  for (const id of store.allRuns()) {
    const doc = videoDocOf(db.info.user, store.runState(id));
    if (doc) {
      await db.upsertVideo(doc);
      n++;
    }
  }
  return n;
}
