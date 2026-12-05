// Videos in Google Cloud Storage (E15): on when BLOB_BUCKET is set, else everything stays on this computer.
// Plain fetch to the GCS JSON API (no SDK). On the Compute Engine VM the token comes from the metadata server (the
// VM's own service account, which may only touch this bucket); BLOB_ACCESS_TOKEN overrides it for a local try
// (`gcloud auth print-access-token`). MongoDB keeps only the gs:// URLs, never the files.
import { createWriteStream, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const API = "https://storage.googleapis.com/storage/v1";
const UPLOAD = "https://storage.googleapis.com/upload/storage/v1";
const METADATA_TOKEN = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";
const TYPES: Record<string, string> = { ".mp4": "video/mp4", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".json": "application/json" };
const BUCKET = /^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/;

export interface BlobEnv {
  BLOB_BUCKET?: string;
  BLOB_ACCESS_TOKEN?: string;
}

export interface BlobStore {
  bucket: string;
  /** Uploads a local file; returns its gs:// URL. */
  put(localPath: string, key: string): Promise<string>;
  /** GETs the object (a Range header passes through); the caller streams the Response body. */
  open(url: string, range?: string): Promise<Response>;
  /** Downloads the object to a local file (for a step that needs the file itself). */
  download(url: string, to: string): Promise<string>;
  /** Deletes the object; one that is already gone is fine. */
  remove(url: string): Promise<void>;
}

/** gs://bucket/key → its parts; null for anything else. */
export function parseGs(url: string): { bucket: string; key: string } | null {
  const m = /^gs:\/\/([^/]+)\/(.+)$/.exec(url);
  return m?.[1] && m[2] && BUCKET.test(m[1]) && !m[2].split("/").includes("..") ? { bucket: m[1], key: m[2] } : null;
}

export const isGs = (p: string | null | undefined): p is string => !!p && p.startsWith("gs://");

/** The object key for one of a user's files: users/<userId>/<episode>/v<version>-<file name>. */
export function blobKey(userId: string, episode: string, version: number, fileName: string): string {
  if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(userId) || !/^e\d+$/.test(episode)) throw new Error(`Not a valid user or episode for a storage key: ${userId}/${episode}`);
  const name = fileName.replace(/[^A-Za-z0-9._-]/g, "-");
  return `users/${userId}/${episode}/v${version}-${name}`;
}

/** A user may read only objects under users/<their id>/ in this bucket. */
export function blobAllowed(url: string, bucket: string, userId: string): boolean {
  const g = parseGs(url);
  return !!g && g.bucket === bucket && g.key.startsWith(`users/${userId}/`);
}

export function blobFromEnv(env: BlobEnv, doFetch: typeof fetch = fetch, now: () => number = Date.now): BlobStore | null {
  const bucket = env.BLOB_BUCKET?.trim();
  if (!bucket) return null;
  if (!BUCKET.test(bucket)) throw new Error(`BLOB_BUCKET "${bucket}" isn't a valid bucket name (lowercase letters, digits, - _ .)`);

  let cached: { token: string; until: number } | null = null;
  async function token(): Promise<string> {
    const fixed = env.BLOB_ACCESS_TOKEN?.trim();
    if (fixed) return fixed;
    if (cached && cached.until > now()) return cached.token;
    const r = await doFetch(METADATA_TOKEN, { headers: { "Metadata-Flavor": "Google" } }).catch((e: unknown) => {
      throw new Error(`Cloud Storage needs the VM's credentials (metadata server unreachable: ${e instanceof Error ? e.message : e}); off the VM set BLOB_ACCESS_TOKEN`);
    });
    if (!r.ok) throw new Error(`Cloud Storage: no token from the metadata server (HTTP ${r.status})`);
    const j = (await r.json()) as { access_token?: string; expires_in?: number };
    if (!j.access_token) throw new Error("Cloud Storage: the metadata server gave no access token");
    cached = { token: j.access_token, until: now() + Math.max(60, (j.expires_in ?? 300) - 60) * 1000 };
    return j.access_token;
  }
  const auth = async (extra: Record<string, string> = {}) => ({ authorization: `Bearer ${await token()}`, ...extra });
  const objectUrl = (url: string) => {
    const g = parseGs(url);
    if (!g || g.bucket !== bucket) throw new Error(`Not an object in gs://${bucket}: ${url}`);
    return `${API}/b/${bucket}/o/${encodeURIComponent(g.key)}`;
  };
  const failed = async (what: string, r: Response) => new Error(`Cloud Storage ${what} failed (HTTP ${r.status}): ${(await r.text().catch(() => "")).slice(0, 200)}`);

  return {
    bucket,
    async put(localPath, key) {
      const size = statSync(localPath).size;
      const type = TYPES[extname(localPath).toLowerCase()] ?? "application/octet-stream";
      const r = await doFetch(`${UPLOAD}/b/${bucket}/o?uploadType=media&name=${encodeURIComponent(key)}`, {
        method: "POST",
        headers: await auth({ "content-type": type, "content-length": String(size) }),
        body: readFileSync(localPath),
      });
      if (!r.ok) throw await failed(`upload of ${key}`, r);
      return `gs://${bucket}/${key}`;
    },
    async open(url, range) {
      const r = await doFetch(`${objectUrl(url)}?alt=media`, { headers: await auth(range ? { range } : {}) });
      if (!r.ok && r.status !== 206) throw await failed(`read of ${url}`, r);
      return r;
    },
    async download(url, to) {
      const r = await this.open(url);
      if (!r.body) throw new Error(`Cloud Storage: ${url} came back empty`);
      mkdirSync(dirname(to), { recursive: true });
      await pipeline(Readable.fromWeb(r.body as import("node:stream/web").ReadableStream), createWriteStream(to));
      return to;
    },
    async remove(url) {
      const r = await doFetch(objectUrl(url), { method: "DELETE", headers: await auth() });
      if (!r.ok && r.status !== 404) throw await failed(`delete of ${url}`, r);
    },
  };
}
