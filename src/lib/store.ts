// Tiny JSON-file database: config, shared collections, and one state file per run.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import {
  channelStatsSchema,
  configSchema,
  contentMapSchema,
  discoveredChannelsSchema,
  hookBankSchema,
  ideasSchema,
  lessonsSchema,
  postedSchema,
  replyDraftsSchema,
  runDataSchema,
  telegramOffsetSchema,
  type Config,
  type RunData,
} from "./schemas.ts";

export const ROOT = join(import.meta.dirname, "..", "..");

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
  addCost(usd: number, ms: number, step: string): void;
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

/** Everything that lives under one project root. Tests pass a temp folder and a fixed clock. */
export function createStore(root: string, now: () => Date = () => new Date()) {
  const data = join(root, "data");
  const runs = join(data, "runs");

  function collection<T>(name: string, schema: z.ZodType<T>, fallback: T): Collection<T> {
    const path = join(data, `${name}.json`);
    return {
      get: () => parseAs(schema, readJSON(path, fallback), path),
      set: (value) => writeJSON(path, parseAs(schema, value, path)),
    };
  }

  let config: Config | undefined;
  function cfg(): Config {
    const path = join(root, "config.json");
    if (!config) {
      if (!existsSync(path)) throw new Error(`${path} is missing: create it from the shape in tech-stack.md`);
      config = parseAs(configSchema, readJSON(path), path);
    }
    return config;
  }

  /**
   * Changes config.json: `change` edits the parsed file, which must still be a valid config.
   * Only the keys it touches change; the cached config is replaced.
   */
  function updateConfig(change: (raw: Record<string, unknown>) => void): Config {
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
      save: () => writeJSON(path, run), // JSON.stringify leaves the methods out
      mark(step) {
        if (!run.done.includes(step)) run.done.push(step);
        run.save();
      },
      note(msg) {
        run.log.push(`${now().toLocaleTimeString("en-GB")} ${msg}`);
        console.log(`  ${msg}`);
        run.save();
      },
      addCost(usd, ms, step) {
        run.costs.push({ step, usd, ms });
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
    updateConfig,
    hookBank: collection("hook-bank", hookBankSchema, []),
    contentMap: collection("content-map", contentMapSchema, []),
    lessons: collection("lessons", lessonsSchema, []),
    posted: collection("posted", postedSchema, []),
    channelStats: collection("channel-stats", channelStatsSchema, null),
    discoveredChannels: collection("discovered-channels", discoveredChannelsSchema, []),
    replyDrafts: collection("reply-drafts", replyDraftsSchema, []),
    ideas: collection("ideas", ideasSchema, []),
    telegramOffset: collection("telegram-offset", telegramOffsetSchema, { offset: 0 }),
    allRuns,
    currentRunId,
    newRunId,
    runState,
  };
}

export type Store = ReturnType<typeof createStore>;
export const store = createStore(ROOT);

export const {
  cfg,
  hookBank,
  contentMap,
  lessons,
  posted,
  channelStats,
  discoveredChannels,
  replyDrafts,
  telegramOffset,
  allRuns,
  currentRunId,
  newRunId,
  runState,
} = store;
