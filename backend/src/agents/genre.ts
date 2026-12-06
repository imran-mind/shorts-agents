// The user's genre, derived from their own channel: their profile and the titles of their own recent Shorts.
// Research uses it to stay inside that genre: its searches, which channels it learns from, which outliers it keeps.
// Built by Claude, checked in code, saved per user in data/genre.json, rebuilt only when the profile changes or weekly.
import { createHash } from "node:crypto";
import { live } from "../lib/live.ts";
import { ask } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import { genreSchema, type Config, type Genre, type GenreFile, type Provider } from "../lib/schemas.ts";
import type { Collection } from "../lib/store.ts";

export const GENRE_MAX_AGE_DAYS = 7;
const MAX_RETRIES = 2;

export type BuiltGenre = Genre & { genreHash: string };

const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/**
 * What decides whether the saved genre is still valid: the profile only. My own Short titles are evidence Claude reads,
 * but they change with every upload, so they don't trigger a rebuild (the weekly rebuild picks them up).
 */
export function genreInputs(cfg: Pick<Config, "channel" | "niche" | "description" | "audience">): string {
  return JSON.stringify([cfg.channel, cfg.niche, cfg.description, cfg.audience]);
}

/** Identifies the genre's content, so channels checked against an older genre are checked again. */
export const genreHashOf = (g: Genre) => sha(JSON.stringify([g.genre, g.topics, g.excluded]));

/** Tidies the answer: trimmed, empty and duplicate entries (any case) dropped. */
export function tidyGenre(g: Genre): Genre {
  const list = (xs: string[]) => {
    const seen = new Set<string>();
    return xs.map((x) => x.trim().replace(/^["'#]+|["']+$/g, "")).filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()));
  };
  return { genre: g.genre.trim(), topics: list(g.topics), excluded: list(g.excluded), searches: list(g.searches) };
}

/** The rules a genre must meet; each failure is one line Claude gets back on a retry. */
export function checkGenre(g: Genre): string[] {
  const out: string[] = [];
  const between = (name: string, xs: string[], lo: number, hi: number) => {
    if (xs.length < lo || xs.length > hi) out.push(`${name}: give ${lo} to ${hi}, not ${xs.length}`);
  };
  if (!g.genre || words(g.genre) > 15) out.push("genre: one line of at most 15 words");
  between("topics", g.topics, 6, 15);
  between("excluded", g.excluded, 4, 10);
  between("searches", g.searches, 4, 6);
  for (const s of g.searches) if (words(s) < 2 || words(s) > 6) out.push(`search "${s}": use 2 to 6 words`);
  const all = [g.genre, ...g.topics, ...g.excluded, ...g.searches];
  if (all.some((x) => /\[[^\]]*\]/.test(x))) out.push("no [placeholders]: use the channel's real subjects");
  const topics = new Set(g.topics.map((t) => t.toLowerCase()));
  for (const x of g.excluded) if (topics.has(x.toLowerCase())) out.push(`"${x}" is both a topic and excluded`);
  return out;
}

export interface GenreDeps {
  store: { cfg(): Config; genre: Collection<GenreFile>; storage(): { user: string } };
  ask: typeof ask;
  now: () => Date;
}

/**
 * The user's genre: the saved one if the profile is unchanged and it's under a week old, else a new one from Claude.
 * `myTitles` are the user's own recent Short titles (empty for a new channel: the profile alone then).
 */
export async function ensureGenre(
  deps: GenreDeps,
  myTitles: string[],
  onCost: (usd: number, ms: number, provider?: Provider) => void,
): Promise<{ genre: BuiltGenre; built: boolean }> {
  const cfg = deps.store.cfg();
  const user = deps.store.storage().user;
  const inputsHash = sha(genreInputs(cfg));
  const saved = deps.store.genre.get();
  const mine = saved.find((g) => g.user === user);
  const ageDays = mine ? (deps.now().getTime() - Date.parse(mine.builtAt)) / 86_400_000 : Infinity;
  if (mine && mine.inputsHash === inputsHash && ageDays < GENRE_MAX_AGE_DAYS) {
    const { genre, topics, excluded, searches, genreHash } = mine;
    return { genre: { genre, topics, excluded, searches, genreHash }, built: false };
  }

  live(`▸ working out your genre from ${myTitles.length ? `your profile and your last ${myTitles.length} Shorts` : "your profile"}`);
  const titles = myTitles.length ? myTitles.map((t) => `- ${t.replace(/[\r\n]+/g, " ")}`).join("\n") : "(none yet: use the profile)";
  let retry = "";
  let failures: string[] = [];
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const { data, usage } = await deps.ask(prompt("genre", { titles, count: String(myTitles.length), retry }), genreSchema, {
      model: cfg.models.research,
      label: attempt ? "fixing the genre" : "working out your genre",
    });
    onCost(usage.usd, usage.ms, usage.provider);
    const g = tidyGenre(data);
    failures = checkGenre(g);
    if (failures.length === 0) {
      const built: BuiltGenre = { ...g, genreHash: genreHashOf(g) };
      deps.store.genre.set([...saved.filter((x) => x.user !== user), { ...built, user, inputsHash, builtAt: deps.now().toISOString() }]);
      return { genre: built, built: true };
    }
    retry = ["", "Your previous answer broke these rules. Fix every one:", ...failures.map((f) => `- ${f}`)].join("\n");
  }
  throw new Error(`The genre still breaks the rules after ${MAX_RETRIES} retries: ${failures.join("; ")}`);
}
