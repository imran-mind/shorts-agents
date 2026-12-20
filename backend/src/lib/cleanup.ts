// `cleanup` (weekly from tick): frees disk space from files that can be made again.
// It never touches archive/ (the masters) or any data/*.json file: plan() refuses them, and remove() checks again.
import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, extname, isAbsolute, join, relative, resolve } from "node:path";

export interface FileInfo {
  path: string;
  mtimeMs: number;
  dir: boolean;
}

export interface CleanupRoots {
  videoOut: string; // video/out
  voice: string; // video/public/voice
  images?: string; // video/public/images (E43)
  /** S41.4: video/tts/.cache, each spoken line's audio kept for reuse */
  voiceCache?: string;
  research: string; // data/research (browser-mode screenshots)
  tmp: string; // the OS temp folder (Remotion leftovers)
  archive: string; // never touched
  data: string; // data/*.json never touched
}

export const DAY = 86_400_000;

const inside = (file: string, root: string) => {
  const rel = relative(resolve(root), resolve(file));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

/** True for anything cleanup must never delete. */
export function protectedPath(file: string, roots: Pick<CleanupRoots, "archive" | "data">): boolean {
  if (inside(file, roots.archive)) return true;
  return inside(file, roots.data) && extname(file).toLowerCase() === ".json";
}

/**
 * What to delete, with a reason each:
 * - render temp files in video/out (*.tmp, *.part) and Remotion temp folders older than a day
 * - contact sheets (video/out/review/*.jpg) older than 14 days
 * - research screenshots (data/research/**.png|jpg) older than 30 days
 * - voice WAVs and AI pictures (E43) of episodes that are archived
 * - S41.4: cached voice lines not used for 30 days (a use refreshes their time)
 */
export function plan(
  files: { out: FileInfo[]; review: FileInfo[]; research: FileInfo[]; tmp: FileInfo[]; voice: FileInfo[]; images?: FileInfo[]; voiceCache?: FileInfo[] },
  archived: Set<string>,
  now: number,
  roots: Pick<CleanupRoots, "archive" | "data">,
): { path: string; why: string }[] {
  const old = (f: FileInfo, days: number) => now - f.mtimeMs > days * DAY;
  const out: { path: string; why: string }[] = [];
  for (const f of files.out) if (!f.dir && /\.(tmp|part)$/i.test(f.path)) out.push({ path: f.path, why: "render temp file" });
  for (const f of files.tmp) if (/^(remotion-|react-motion-)/i.test(basename(f.path)) && old(f, 1)) out.push({ path: f.path, why: "Remotion temp folder" });
  for (const f of files.review) if (!f.dir && /\.jpe?g$/i.test(f.path) && old(f, 14)) out.push({ path: f.path, why: "contact sheet older than 14 days" });
  for (const f of files.research) if (!f.dir && /\.(png|jpe?g)$/i.test(f.path) && old(f, 30)) out.push({ path: f.path, why: "research screenshot older than 30 days" });
  for (const f of files.voice) {
    const ep = /^(e\d{2,})\.wav$/i.exec(basename(f.path))?.[1]?.toLowerCase();
    if (!f.dir && ep && archived.has(ep)) out.push({ path: f.path, why: `voice of ${ep}, which is archived` });
  }
  for (const f of files.images ?? []) {
    const ep = /^(e\d{2,})-\d{2}(-\d+)?\.(png|webp|jpg)$/i.exec(basename(f.path))?.[1]?.toLowerCase();
    if (!f.dir && ep && archived.has(ep)) out.push({ path: f.path, why: `image of ${ep}, which is archived` });
  }
  for (const f of files.voiceCache ?? [])
    if (!f.dir && /\.(wav|json)$/i.test(f.path) && old(f, 30)) out.push({ path: f.path, why: "cached voice line unused for 30 days" });
  return out.filter((x) => !protectedPath(x.path, roots));
}

function list(dir: string, recursive = false): FileInfo[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive }).flatMap((e) => {
    const path = join(e.parentPath, e.name);
    try {
      return [{ path, mtimeMs: statSync(path).mtimeMs, dir: e.isDirectory() }];
    } catch {
      return [];
    }
  });
}

export function scan(roots: CleanupRoots) {
  return {
    out: list(roots.videoOut),
    review: list(join(roots.videoOut, "review")),
    research: list(roots.research, true),
    tmp: list(roots.tmp),
    voice: list(roots.voice),
    images: roots.images ? list(roots.images) : [],
    voiceCache: roots.voiceCache ? list(roots.voiceCache) : [],
  };
}

/** Deletes the planned files (or only lists them with dryRun). Returns human lines and bytes freed. */
export function cleanup(roots: CleanupRoots, archived: Set<string>, now: number, dryRun = false): { lines: string[]; bytes: number } {
  const todo = plan(scan(roots), archived, now, roots);
  let bytes = 0;
  const lines: string[] = [];
  for (const t of todo) {
    if (protectedPath(t.path, roots)) continue; // checked twice on purpose
    let size = 0;
    try {
      const st = statSync(t.path);
      size = st.isDirectory() ? 0 : st.size;
      if (!dryRun) rmSync(t.path, { recursive: st.isDirectory(), force: true });
    } catch (e) {
      lines.push(`skipped ${t.path}: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }
    bytes += size;
    lines.push(`${dryRun ? "would delete" : "deleted"} ${t.path} (${t.why})`);
  }
  return { lines, bytes };
}

export function defaultRoots(root: string, dataDir: string, videoProject: string, archiveRoot: string): CleanupRoots {
  return {
    videoOut: resolve(root, videoProject, "out"),
    voice: resolve(root, videoProject, "public", "voice"),
    images: resolve(root, videoProject, "public", "images"),
    voiceCache: resolve(root, videoProject, "tts", ".cache"),
    research: join(dataDir, "research"),
    tmp: tmpdir(),
    archive: resolve(root, archiveRoot),
    data: dataDir,
  };
}

/** Weekly: true when the last cleanup was 7+ days ago (or never). */
export function cleanupDue(lastIso: string | undefined, now: number): boolean {
  return !lastIso || now - Date.parse(lastIso) >= 7 * DAY;
}
