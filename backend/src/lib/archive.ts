// Archive: masters + metadata in archive/<year>/<eNN>-<slug>/ (a plain folder; can live in a Drive synced folder).
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, resolve } from "node:path";
import { writeJSON } from "./store.ts";

export interface ArchiveInput {
  root: string;
  episode: string;
  slug: string;
  /** The year the episode is published (from its slot). */
  year: number;
  mp4: string;
  cover?: string;
  script: unknown;
  meta: unknown;
  factcheck: unknown;
  /** E15: false with Cloud Storage, so no copy of the video stays on the server (only the text files). */
  copyMedia?: boolean;
}

export const archiveDir = (root: string, year: number, episode: string, slug: string, base: string) =>
  join(isAbsolute(root) ? root : resolve(base, root), String(year), `${episode}-${slug}`);

/** Copies a file unless an identical-size copy is already there (re-runs and slow sync folders). */
function copyIfChanged(from: string, to: string): void {
  if (existsSync(to) && statSync(to).size === statSync(from).size) return;
  copyFileSync(from, to);
}

/**
 * Writes the episode folder: the MP4 and cover, script.json, meta.json, factcheck.json and an empty
 * stats.json (kept if it already exists). Safe to run twice. Returns the folder.
 */
export function archiveEpisode(input: ArchiveInput, base: string): string {
  const media = input.copyMedia !== false;
  if (media && !existsSync(input.mp4)) throw new Error(`The video to archive is missing: ${input.mp4}`);
  const dir = archiveDir(input.root, input.year, input.episode, input.slug, base);
  try {
    mkdirSync(dir, { recursive: true });
  } catch (e) {
    throw new Error(`Can't create the archive folder ${dir}: check archive.root in config.json (${e instanceof Error ? e.message : e})`);
  }
  if (media) copyIfChanged(input.mp4, join(dir, basename(input.mp4)));
  if (media && input.cover && existsSync(input.cover)) copyIfChanged(input.cover, join(dir, basename(input.cover)));
  writeJSON(join(dir, "script.json"), input.script);
  writeJSON(join(dir, "meta.json"), input.meta);
  writeJSON(join(dir, "factcheck.json"), input.factcheck);
  if (!existsSync(join(dir, "stats.json"))) writeFileSync(join(dir, "stats.json"), "{}\n");
  return dir;
}
