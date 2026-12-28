// E49 S49.3 (#183): the pictures of a draft. Drawn when first asked for and kept by what they show, so a new title
// draws a new picture and nothing else is drawn twice. The preview is the very file that gets posted.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AppPost } from "../api/types.ts";
import { logoOf } from "./brandfiles.ts";

export interface CardProps {
  title: string;
  body?: string;
  name?: string;
  page?: string;
  variant?: number;
  photo?: string;
  /** 9:16 (a video's cover), else 4:5. */
  tall?: boolean;
  /** E58: the user's logo, on carousels, PDFs and covers. */
  logo?: string;
}
/** Draws `propsFile` (JSON CardProps) to a JPEG at `out`. */
export type DrawCard = (propsFile: string, out: string) => Promise<void>;

export const drawCard =
  (root: string): DrawCard =>
  (propsFile, out) =>
    new Promise((done, fail) => {
      execFile(process.execPath, ["scripts/card.mjs", propsFile, out], { cwd: join(root, "video"), timeout: 180_000 }, (e, _o, err) => (e ? fail(new Error(String(err).slice(-500) || e.message)) : done()));
    });

export const PHOTO_MAX_BYTES = 8_000_000;
export const photoType = (f: Buffer): "jpg" | "png" | null => (f[0] === 0xff && f[1] === 0xd8 && f[2] === 0xff ? "jpg" : f.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? "png" : null);

export function savePhoto(dir: string, file: Buffer, type: "jpg" | "png"): string {
  const name = `photo-${createHash("sha256").update(file).digest("hex").slice(0, 24)}.${type}`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), file);
  return name;
}

const firstLine = (s: string) => (s.trim().split("\n")[0] ?? "").slice(0, 200);

/** The pictures this post needs, in order: one for a photo post, and one for a text post going to Instagram. */
export function cardsOf(post: AppPost, name: string): CardProps[] {
  const common = { ...(name ? { name } : {}), variant: post.look ?? 0 };
  // #192: three covers to choose from; post.look says which one.
  if (post.kind === "video") return [0, 1, 2].map((variant) => ({ title: post.title, ...(name ? { name } : {}), variant, tall: true }));
  if (post.kind === "image") return [{ title: post.title, ...common }];
  if (post.kind === "carousel" || post.kind === "pdf") {
    const all = [{ title: post.title, body: "" }, ...(post.pages ?? [])];
    return all.map((p, i) => ({ title: p.title, ...(p.body ? { body: p.body } : {}), page: `${i + 1} / ${all.length}`, ...common }));
  }
  if ((post.kind === "text" || post.kind === "short") && post.photo) return [{ title: "" }];
  if ((post.kind === "text" || post.kind === "short") && post.platforms.includes("instagram")) return [{ title: firstLine(post.text.instagram ?? post.title), ...common }];
  return [];
}

const drawing = new Map<string, Promise<void>>();

/** The JPEG of one card, drawn if it isn't there yet. */
export async function card(dir: string, props: CardProps, photo: string | undefined, draw: DrawCard): Promise<Buffer> {
  const logo = props.page || props.tall ? logoOf(dir) : undefined;
  if (logo) props = { ...props, logo };
  const key = createHash("sha256").update(JSON.stringify([props, photo ?? ""])).digest("hex").slice(0, 24);
  const out = join(dir, `${key}.jpg`);
  if (!existsSync(out)) {
    let busy = drawing.get(out);
    if (!busy) {
      busy = (async () => {
        mkdirSync(dir, { recursive: true });
        const propsFile = join(dir, `${key}.json`);
        const from = photo && join(dir, photo);
        const url = (f: string) => `data:image/${f.endsWith(".png") ? "png" : "jpeg"};base64,${readFileSync(join(dir, f)).toString("base64")}`;
        const data = { ...props, ...(from ? { photo: url(photo) } : {}), ...(props.logo ? { logo: url(props.logo) } : {}) };
        writeFileSync(propsFile, JSON.stringify(data));
        try {
          await draw(propsFile, `${out}.tmp.jpg`);
          renameSync(`${out}.tmp.jpg`, out);
        } finally {
          rmSync(propsFile, { force: true });
        }
      })().finally(() => drawing.delete(out));
      drawing.set(out, busy);
    }
    await busy;
  }
  return readFileSync(out);
}
