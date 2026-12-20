// E43: the AI faceless story's pictures. The ONLY module that calls fal.ai (FLUX 2 Flash, plain fetch, the user's FAL_KEY).
// Every picture is saved in video/public/images/ before Remotion reads it; MOCK_IMAGE_GEN=true draws placeholders for $0.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { mockImages, type VisualStyle } from "./looks.ts";

const ENDPOINT = "https://fal.run/fal-ai/flux-2/flash";
/** 9:16 just under one megapixel: fal.ai bills $0.005 per megapixel. Remotion scales it up to 1080×1920. */
export const IMAGE_SIZE = { width: 720, height: 1280 };
export const USD_PER_IMAGE = 0.005;
const CONCURRENCY = 6;
const RETRIES = 2;
const CALL_TIMEOUT_MS = 60_000;
const MAX_BYTES = 20_000_000;

export interface ImageJob {
  /** File name without extension, starting with the episode: "e05-01". */
  name: string;
  prompt: string;
}
export interface ImageDeps {
  dir: string;
  style: VisualStyle;
  env: Record<string, string | undefined>;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}
export interface ImageResult {
  /** One file name per job; a failed job has a neighbour's. */
  files: string[];
  /** Pictures fal.ai made (and bills), and what they cost. */
  made: number;
  usd: number;
  /** Jobs (0-based) that failed and reuse a neighbour's picture, with why. */
  reused: { job: number; why: string }[];
  mock: boolean;
}

/** An error the next try can't fix. `account`: every other call would fail the same way. */
class Final extends Error {
  account: boolean;
  constructor(message: string, account = false) {
    super(message);
    this.account = account;
  }
}

/** The file type by its first bytes: the server's word isn't trusted. */
export function imageType(b: Buffer): "webp" | "png" | "jpg" | null {
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  if (b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  return null;
}

/** One paid call: the picture's URL. */
async function create(prompt: string, key: string, f: typeof fetch): Promise<string> {
  const res = await f(ENDPOINT, {
    method: "POST",
    headers: { authorization: `Key ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ prompt, image_size: IMAGE_SIZE, guidance_scale: 3.5, num_images: 1, output_format: "webp", enable_safety_checker: true }),
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
  if (res.status === 401 || res.status === 403) throw new Final("fal.ai refused the key: check it and the account's balance at fal.ai/dashboard (Profile → Video settings)", true);
  if (res.status === 402) throw new Final("the fal.ai account has no credit left: top it up at fal.ai/dashboard", true);
  if (!res.ok) {
    const message = `fal.ai answered ${res.status}`;
    throw res.status === 429 || res.status === 408 || res.status >= 500 ? new Error(message) : new Final(message);
  }
  const body = (await res.json()) as { images?: { url?: string }[]; has_nsfw_concepts?: boolean[] };
  if (body.has_nsfw_concepts?.[0]) throw new Final("fal.ai's safety check blocked the picture");
  const url = body.images?.[0]?.url;
  if (!url?.startsWith("https://")) throw new Error("fal.ai sent no picture");
  return url;
}

async function download(url: string, f: typeof fetch): Promise<{ bytes: Buffer; ext: string }> {
  const res = await f(url, { signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`the picture's download answered ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const ext = bytes.length <= MAX_BYTES ? imageType(bytes) : null;
  if (!ext) throw new Error("the download isn't a picture");
  return { bytes, ext };
}

export async function generateImages(jobs: ImageJob[], deps: ImageDeps): Promise<ImageResult> {
  mkdirSync(deps.dir, { recursive: true });
  if (mockImages(deps.env)) {
    const files = jobs.map((j, i) => {
      writeFileSync(join(deps.dir, `${j.name}.png`), mockImage(i, deps.style));
      return `${j.name}.png`;
    });
    return { files, made: 0, usd: 0, reused: [], mock: true };
  }
  const key = deps.env.FAL_KEY?.trim();
  if (!key) throw new Error("The AI faceless story needs a fal.ai key: add it in Profile → Video settings");
  const f = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const files: (string | null)[] = jobs.map(() => null);
  const why: string[] = [];
  let made = 0;
  let next = 0;
  let stop: Final | null = null;

  const one = async (i: number): Promise<void> => {
    const job = jobs[i]!;
    let url: string | null = null; // kept between tries: a failed download never pays for the picture twice
    for (let attempt = 0; ; attempt++) {
      try {
        if (!url) {
          url = await create(job.prompt, key, f);
          made++;
        }
        const { bytes, ext } = await download(url, f);
        writeFileSync(join(deps.dir, `${job.name}.${ext}`), bytes);
        files[i] = `${job.name}.${ext}`;
        return;
      } catch (e) {
        why[i] = e instanceof Error ? (e.name === "TimeoutError" ? "fal.ai took too long" : e.message) : String(e);
        if (e instanceof Final && e.account) stop = e;
        if (stop || e instanceof Final || attempt >= RETRIES) return;
        await sleep(1000 * 2 ** attempt);
      }
    }
  };
  const worker = async () => {
    while (next < jobs.length && !stop) await one(next++);
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, worker));

  const usd = made * USD_PER_IMAGE;
  if (stop || files.every((x) => !x)) throw Object.assign(new Error(stop ? (stop as Final).message : `No picture could be made: ${why.find(Boolean) ?? "unknown error"}`), { usd });
  const reused: ImageResult["reused"] = [];
  const filled = files.map((file, i) => {
    if (file) return file;
    reused.push({ job: i, why: why[i] ?? "failed" });
    // The picture before it, else (for the first scenes) the next one that worked.
    return (files.slice(0, i).findLast((x) => x) ?? files.find((x) => x))!;
  });
  return { files: filled, made, usd, reused, mock: false };
}

// ---------- placeholders (MOCK_IMAGE_GEN) ----------

const W = 1080;
const H = 1920;
type Rgb = [number, number, number];
/** Top and bottom of the gradient, and the shapes' colour. */
const MOCK_COLORS: Record<VisualStyle, [Rgb, Rgb, Rgb]> = {
  dark_tech: [[6, 14, 40], [8, 70, 96], [0, 229, 255]],
  pixar_3d: [[70, 40, 120], [190, 90, 60], [255, 214, 102]],
  anime: [[24, 40, 110], [200, 90, 130], [255, 190, 210]],
  comic_noir: [[12, 12, 14], [96, 20, 24], [240, 220, 60]],
};
// 5×7 letters, one number per row (5 bits): only what "SCENE 01" and the look names need.
const FONT: Record<string, number[]> = {
  A: [14, 17, 17, 31, 17, 17, 17], C: [14, 17, 16, 16, 16, 17, 14], D: [30, 17, 17, 17, 17, 17, 30], E: [31, 16, 16, 30, 16, 16, 31], H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14], K: [17, 18, 20, 24, 20, 18, 17], M: [17, 27, 21, 21, 17, 17, 17], N: [17, 25, 21, 19, 17, 17, 17], O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4], X: [17, 17, 10, 4, 10, 17, 17],
  0: [14, 17, 19, 21, 25, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 2, 4, 8, 31], 3: [31, 2, 4, 2, 1, 17, 14], 4: [2, 6, 10, 18, 31, 2, 2],
  5: [31, 16, 30, 1, 1, 17, 14], 6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8], 8: [14, 17, 17, 14, 17, 17, 14], 9: [14, 17, 17, 15, 1, 2, 12],
};

const chunk = (type: string, data: Buffer): Buffer => {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};

/** A 1080×1920 PNG: a gradient turned per scene, a grid and a ring (so zoom and pan show), and a badge. */
export function mockImage(index: number, style: VisualStyle): Buffer {
  const [top, bottom, accent] = MOCK_COLORS[style];
  const shift = (index * 5) % 12;
  const tint = (c: Rgb): Rgb => [c[0] + shift * 3, c[1] + shift * 2, c[2] + (11 - shift) * 3].map((v) => Math.min(255, v)) as Rgb;
  const [a, b] = index % 2 ? [tint(bottom), tint(top)] : [tint(top), tint(bottom)];
  // Palette: 0–239 the gradient, 240 the grid, 241 the ring, 242 the badge's letters.
  const palette = Buffer.alloc(243 * 3);
  for (let i = 0; i < 240; i++) for (let c = 0; c < 3; c++) palette[i * 3 + c] = a[c]! + ((b[c]! - a[c]!) * i) / 239;
  for (let c = 0; c < 3; c++) {
    palette[240 * 3 + c] = ((a[c]! + b[c]!) / 2) * 0.7 + accent[c]! * 0.3;
    palette[241 * 3 + c] = accent[c]!;
    palette[242 * 3 + c] = 255;
  }
  const px = Buffer.alloc((W + 1) * H); // each row starts with its filter byte (0)
  const cx = 300 + ((index * 237) % 480);
  const cy = 800 + ((index * 311) % 360);
  for (let y = 0; y < H; y++) {
    const row = y * (W + 1) + 1;
    px.fill(y % 120 < 3 ? 240 : Math.floor((y * 240) / H), row, row + W);
    if (y % 120 >= 3) for (let x = 0; x < W; x += 120) px.fill(240, row + x, row + x + 3);
    const dy = Math.abs(y - cy);
    if (dy < 230) {
      const outer = Math.round(Math.sqrt(230 ** 2 - dy ** 2));
      const inner = dy < 190 ? Math.round(Math.sqrt(190 ** 2 - dy ** 2)) : 0;
      px.fill(241, row + cx - outer, row + cx - inner);
      px.fill(241, row + cx + inner, row + cx + outer);
    }
  }
  const write = (text: string, y0: number, size: number) => {
    const x0 = Math.round((W - text.length * 6 * size) / 2);
    [...text].forEach((ch, i) =>
      FONT[ch]?.forEach((bits, r) => {
        for (let c = 0; c < 5; c++) {
          if (!(bits & (16 >> c))) continue;
          const x = x0 + (i * 6 + c) * size;
          for (let y = y0 + r * size; y < y0 + (r + 1) * size; y++) px.fill(242, y * (W + 1) + 1 + x, y * (W + 1) + 1 + x + size);
        }
      }),
    );
  };
  write(`SCENE ${String(index + 1).padStart(2, "0")}`, 360, 10);
  write(style.replace("_", " ").toUpperCase(), 460, 6);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(W, 0);
  head.writeUInt32BE(H, 4);
  head.set([8, 3, 0, 0, 0], 8); // 8-bit palette
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head), chunk("PLTE", palette), chunk("IDAT", deflateSync(px, { level: 1 })), chunk("IEND", Buffer.alloc(0))]);
}
