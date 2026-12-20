// The data access layer: config (config.json, or MongoDB once attached: lib/persist.ts), shared collections, and one
// state file per run. Agents use it synchronously; a database attaches behind the same calls.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { z } from "zod";
import {
  channelStatsSchema,
  configSchema,
  contentMapSchema,
  discoveredChannelsSchema,
  genreFileSchema,
  hookBankSchema,
  ideasSchema,
  lessonsSchema,
  postedSchema,
  runDataSchema,
  telegramOffsetSchema,
  type Config,
  type CostWho,
  type Provider,
  type RunData,
} from "./schemas.ts";
import { withOverrides } from "./overrides.ts";

export const ROOT = join(import.meta.dirname, "..", "..");

/**
 * The data folder a CLI process works in (E14): SHORTS_DATA_DIR (set by the dashboard and the tick for one user's
 * job), else data/. It must be data/ itself or one folder directly under data/users/.
 */
export function dataDirFromEnv(root: string, env: { SHORTS_DATA_DIR?: string }): string {
  const base = join(root, "data");
  const asked = env.SHORTS_DATA_DIR?.trim();
  if (!asked) return base;
  const dir = resolve(asked);
  if (dir === resolve(base)) return dir;
  const rel = relative(join(base, "users"), dir);
  if (!rel || rel.startsWith("..") || isAbsolute(rel) || /[/\\]/.test(rel)) throw new Error(`SHORTS_DATA_DIR must be backend/data or a folder in backend/data/users (got ${asked})`);
  return dir;
}

// ---------- JSON files ----------

/** Returns the parsed file, or `fallback` when the file doesn't exist. Callers validate. */
export function readJSON(path: string, fallback?: unknown): unknown {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new Error(`${path} is not valid JSON: fix or delete it (${e instanceof Error ? e.message : e})`);
  }
}

/** Atomic: writes a temp file next to the target, then renames it into place. */
export function writeJSON(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n");
    renameWithRetry(tmp, path);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

// Windows briefly refuses a rename while another process (antivirus, sync client) holds the file.
function renameWithRetry(from: string, to: string): void {
  for (let attempt = 1; ; attempt++) {
    try {
      return renameSync(from, to);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? "";
      if (attempt >= 5 || !["EPERM", "EACCES", "EBUSY"].includes(code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * attempt);
    }
  }
}

function parseAs<T>(schema: z.ZodType<T>, value: unknown, path: string): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new Error(`${path} has invalid content:\n${z.prettifyError(r.error)}`);
  return r.data;
}

// ---------- Runs ----------

export interface RunMethods {
  save(): void;
  /** Adds a step to `done` (once) and saves. */
  mark(step: string): void;
  /** Adds a timestamped log line, prints it and saves. */
  note(msg: string): void;
  /** Adds one Claude call's cost and duration and saves. */
  /** who: who was paid (E16; left out for Claude), and (E23) the model and whether it was a fallback. */
  addCost(usd: number, ms: number, step: string, who?: CostWho | Provider): void;
}
export type Run = RunData & RunMethods;

/** Local calendar date as YYYY-MM-DD. */
export function localDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const RUN_ID = /^(\d{4}-\d{2}-\d{2})(?:-(\d+))?$/;

function parseRunId(id: string): { date: string; n: number } | null {
  const m = RUN_ID.exec(id);
  return m?.[1] ? { date: m[1], n: Number(m[2] ?? 1) } : null;
}

// ---------- Store ----------

export interface Collection<T> {
  get(): T;
  set(value: T): void;
}

/** Where profile, settings and videos live (lib/db.ts fills it in for MongoDB). */
export interface StorageInfo {
  kind: "mongodb" | "file";
  db: string | null;
  host: string | null;
  user: string;
}

/** A database behind the store: it holds the config and hears about every run save. */
export interface StoreBackend {
  info: StorageInfo;
  config: Config;
  saveConfig(config: Config): Promise<void>;
  onRunSaved?(run: RunData): Promise<void>;
  close(): Promise<void>;
}

/**
 * Everything that lives under one project root. Tests pass a temp folder and a fixed clock. `dataDir` is the user's
 * data folder (E14): data/ for the owner, data/users/<id>/ for anyone else (lib/users.ts).
 */
export function createStore(root: string, now: () => Date = () => new Date(), dataDir: string = join(root, "data")) {
  const data = dataDir;
  const runs = join(data, "runs");

  function collection<T>(name: string, schema: z.ZodType<T>, fallback: T): Collection<T> {
    const path = join(data, `${name}.json`);
    return {
      get: () => parseAs(schema, readJSON(path, fallback), path),
      set: (value) => writeJSON(path, parseAs(schema, value, path)),
    };
  }

  let config: Config | undefined;
  let backend: StoreBackend | null = null;
  let info: StorageInfo = { kind: "file", db: null, host: null, user: "owner" };
  const pending = new Set<Promise<void>>();
  /** Run saves reach the database one after another, in order, so a quick second save never loses to the first. */
  let runSaves: Promise<void> = Promise.resolve();

  /** Hands config and run saves to a database from now on (lib/persist.ts). */
  function attach(b: StoreBackend): void {
    backend = b;
    info = b.info;
    config = b.config;
  }
  /** File mode, for a user other than the default. */
  const setUser = (user: string) => void (info = { ...info, user });
  const storage = (): StorageInfo => info;

  /** Waits for queued database writes (run saves). A failed write was already logged. */
  async function flush(): Promise<void> {
    while (pending.size) await Promise.all([...pending]);
  }
  async function close(): Promise<void> {
    await flush();
    await backend?.close();
    backend = null;
  }
  function queue(work: Promise<void>, what: string): void {
    const p = work.catch((e: unknown) => console.error(`  ${what} not saved to the database: ${e instanceof Error ? e.message : e}`)).finally(() => pending.delete(p));
    pending.add(p);
  }

  /** The user's own config, as saved (E37: without the owner's overrides): what their settings pages edit. */
  function rawCfg(): Config {
    const path = join(root, "config.json");
    if (!config) {
      if (!existsSync(path)) throw new Error(`${path} is missing: create it from the shape in tech-stack.md`);
      config = parseAs(configSchema, readJSON(path), path);
    }
    return config;
  }

  /** What the user's videos run with: their config with the owner's model overrides applied (E37, lib/overrides.ts). */
  let viewOf: Config | undefined;
  let view: Config | undefined;
  function cfg(): Config {
    const raw = rawCfg();
    if (viewOf !== raw) {
      viewOf = raw;
      view = withOverrides(raw);
    }
    return view!;
  }

  /**
   * Changes the config: `change` edits a copy, which must still be a valid config. It's saved (MongoDB, or
   * config.json in file mode) before this resolves; only the keys it touches change; the cache is replaced.
   */
  async function updateConfig(change: (raw: Record<string, unknown>) => void): Promise<Config> {
    if (backend) {
      const raw = structuredClone(rawCfg()) as Record<string, unknown>;
      change(raw);
      const next = parseAs(configSchema, raw, `the MongoDB profile of ${info.user}`);
      await backend.saveConfig(next);
      config = next;
      return next;
    }
    const path = join(root, "config.json");
    const raw = readJSON(path) as Record<string, unknown>;
    change(raw);
    config = parseAs(configSchema, raw, path);
    writeJSON(path, raw);
    return config;
  }

  const today = () => localDate(now());

  /** Run ids, oldest first: "2026-11-28" < "2026-11-28-2" < "2026-11-28-10". */
  function allRuns(): string[] {
    if (!existsSync(runs)) return [];
    return readdirSync(runs)
      .filter((f) => f.endsWith(".json"))
      .flatMap((f) => {
        const id = f.slice(0, -".json".length);
        const key = parseRunId(id);
        return key ? [{ id, ...key }] : [];
      })
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.n - b.n))
      .map((r) => r.id);
  }

  const latestToday = () => allRuns().filter((id) => parseRunId(id)?.date === today()).at(-1);

  /** Today's latest run, or today's date if there is none yet. */
  const currentRunId = (): string => latestToday() ?? today();

  /** The next free id today: the date, then "-2", "-3", ... The file appears on first save. */
  function newRunId(): string {
    const latest = latestToday();
    return latest ? `${today()}-${(parseRunId(latest)?.n ?? 1) + 1}` : today();
  }

  function runState(id: string = currentRunId()): Run {
    if (!parseRunId(id)) throw new Error(`Invalid run id "${id}": expected YYYY-MM-DD or YYYY-MM-DD-2`);
    const path = join(runs, `${id}.json`);
    const state: RunData = parseAs(runDataSchema, readJSON(path, { date: id }), path);
    const methods: RunMethods = {
      save() {
        writeJSON(path, run); // JSON.stringify leaves the methods out
        // A snapshot as the file has it (JSON drops the methods), so later edits don't change what's being written.
        if (backend?.onRunSaved) {
          const b = backend;
          const snapshot = JSON.parse(JSON.stringify(run)) as RunData;
          const next = runSaves.then(() => b.onRunSaved?.(snapshot));
          runSaves = next.catch(() => undefined); // one failed save doesn't block the next
          queue(next, `run ${id}`);
        }
      },
      mark(step) {
        if (!run.done.includes(step)) run.done.push(step);
        run.save();
      },
      note(msg) {
        run.log.push(`${now().toLocaleTimeString("en-GB")} ${msg}`);
        console.log(`  ${msg}`);
        run.save();
      },
      addCost(usd, ms, step, who) {
        const w = typeof who === "string" ? { provider: who } : (who ?? {});
        run.costs.push({
          step,
          usd,
          ms,
          ...(w.provider && w.provider !== "claude" ? { provider: w.provider } : {}),
          ...(w.model ? { model: w.model } : {}),
          ...(w.fallback ? { fallback: true } : {}),
          // E41 S41.1: what the call was, and its input tokens (and how many came from the provider's cache), for `timings`.
          ...(w.label ? { label: w.label } : {}),
          ...(w.tokens ? { tokens: w.tokens } : {}),
          ...(w.cached ? { cached: w.cached } : {}),
        });
        run.costUsd += usd;
        run.save();
      },
    };
    const run: Run = Object.assign(state, methods);
    return run;
  }

  return {
    dataDir: data,
    /** Today's local date, YYYY-MM-DD. */
    today,
    cfg,
    rawCfg,
    updateConfig,
    attach,
    setUser,
    storage,
    flush,
    close,
    hookBank: collection("hook-bank", hookBankSchema, []),
    contentMap: collection("content-map", contentMapSchema, []),
    lessons: collection("lessons", lessonsSchema, []),
    posted: collection("posted", postedSchema, []),
    channelStats: collection("channel-stats", channelStatsSchema, null),
    discoveredChannels: collection("discovered-channels", discoveredChannelsSchema, []),
    genre: collection("genre", genreFileSchema, []),
    ideas: collection("ideas", ideasSchema, []),
    telegramOffset: collection("telegram-offset", telegramOffsetSchema, { offset: 0 }),
    allRuns,
    currentRunId,
    newRunId,
    runState,
  };
}

export type Store = ReturnType<typeof createStore>;
// A job for one user runs with SHORTS_DATA_DIR set to that user's folder (the dashboard and the tick set it).
export const store = createStore(ROOT, undefined, dataDirFromEnv(ROOT, process.env));

export const {
  cfg,
  hookBank,
  contentMap,
  lessons,
  posted,
  channelStats,
  discoveredChannels,
  telegramOffset,
  allRuns,
  currentRunId,
  newRunId,
  runState,
} = store;
