// E45 S45.3 (#157): one data model for ideas and posts: input schemas, status rules and the store. The server owns
// status, deliveries, history, chat and runId; a request can only do what the rules here allow.
// Today's linkedin_posts and videos are not touched: S61.4 reads them into this shape.
import type { NumberRecord } from "./numbers.ts";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { KIND_RULES, ruleProblem, wrongPlatform } from "./platformrules.ts";
import { instant } from "./planner.ts";
import type { AppPost, Delivery, DraftDetail, IdeaSet, PostPlatform, PostStatus } from "../api/types.ts";

const PLATFORMS = ["youtube", "instagram", "linkedin", "x"] as const;
const KINDS = ["video", "text", "image", "carousel", "pdf", "short"] as const;
const HISTORY = 20;

const platforms = z.array(z.enum(PLATFORMS)).max(4).transform((p) => [...new Set(p)]);
const perPlatform = <T extends z.ZodType>(value: T) => z.partialRecord(z.enum(PLATFORMS), value);
const day = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "day must look like 2026-12-31");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "a time looks like 18:30");

const setFields = {
  idea: z.string().trim().max(4000),
  myAngle: z.string().trim().max(600, "Keep your angle under 600 characters").optional(),
  sources: z.array(z.strictObject({ kind: z.enum(["youtube", "article", "file", "photo"]), name: z.string().max(200), url: z.string().max(2000).optional(), text: z.string().max(6000) })).max(3, "At most 3 sources"),
  mode: z.enum(["week", "video", "one", "write"]),
  kinds: z.array(z.enum(KINDS)).max(6),
  points: z.array(z.strictObject({ text: z.string().min(1).max(300), links: z.array(z.string().max(500)).max(4), own: z.boolean() })).max(3),
  stage: z.enum(["plan", "story", "drafts"]),
  language: z.string().min(2).max(12),
  day: day.nullable(),
  time: time.nullable(),
  platforms,
};
export const setCreateSchema = z.strictObject({ ...setFields, sources: setFields.sources.default([]), kinds: setFields.kinds.default([]), points: setFields.points.default([]), stage: setFields.stage.default("plan"), language: setFields.language.default("en"), idea: setFields.idea.default(""), day: setFields.day.default(null), time: setFields.time.default(null), platforms: setFields.platforms.default([]) }).refine((s) => s.idea || s.sources.length, "Type your idea, or add a source");
const story = z.strictObject({ lines: z.array(z.strictObject({ text: z.string().trim().min(1).max(220), picture: z.string().max(300) })).min(1).max(24), cautions: z.array(z.string()).max(5), sources: z.array(z.string()).max(20) });
export const setUpdateSchema = z.strictObject({ ...setFields, story, videoLength: z.union([z.literal(30), z.literal(45), z.literal(60), z.literal(90), z.literal(120)]), videoTemplate: z.string().max(60) }).partial().extend({ id: z.string(), version: z.number().int() });

const postFields = {
  kind: z.enum(KINDS),
  platforms,
  title: z.string().max(200),
  titleOptions: z.array(z.string().max(200)).max(3),
  text: perPlatform(z.string().max(8000)),
  media: z.array(z.string().max(500)).max(20),
  aiLabel: z.boolean(),
  day: day.nullable(),
  times: perPlatform(time),
  /** E53: the zone the day and times are in. */
  zone: z.string().max(60).refine((v) => Intl.supportedValuesOf("timeZone").includes(v) || v === "UTC" || v === "Asia/Kolkata", "Unknown time zone").optional(),
};
export const postCreateSchema = z.strictObject({ ...postFields, platforms: platforms.optional(), setId: z.string().nullable().default(null), title: postFields.title.default(""), titleOptions: postFields.titleOptions.default([]), text: postFields.text.default({}), media: postFields.media.default([]), aiLabel: postFields.aiLabel.default(false), day: postFields.day.default(null), times: postFields.times.default({}) });
export const postUpdateSchema = z
  .strictObject({ ...postFields, status: z.enum(["draft", "scheduled"]), approved: z.boolean(), pages: z.array(z.strictObject({ title: z.string().max(100), body: z.string().max(300) })).length(4), look: z.number().int().min(0).max(99), photo: z.null() })
  .partial()
  .extend({ id: z.string(), version: z.number().int() });
export type PostCreate = z.infer<typeof postCreateSchema>;
export type PostUpdate = z.infer<typeof postUpdateSchema>;

const STATUS_MOVES: Record<PostStatus, PostStatus[]> = { draft: ["scheduled"], scheduled: ["draft", "posted", "failed"], posted: [], failed: ["scheduled", "draft"] };
const DETAIL_MOVES: Record<DraftDetail, DraftDetail[]> = { story: ["making"], making: ["check", "stopped"], stopped: ["making", "story"], check: ["approved", "making", "story"], approved: ["check", "making"] };
export const canMove = (from: PostStatus, to: PostStatus): boolean => from === to || STATUS_MOVES[from].includes(to);
export const canDetail = (from: DraftDetail, to: DraftDetail): boolean => from === to || DETAIL_MOVES[from].includes(to);

export class PostRefused extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const newId = () => randomBytes(9).toString("base64url");

export function newSet(input: z.infer<typeof setCreateSchema>, now: Date): IdeaSet {
  const at = now.toISOString();
  return { ...input, id: newId(), version: 1, createdAt: at, updatedAt: at };
}

/** A new post is always a draft that needs a check. */
export function newPost(input: PostCreate, now: Date): AppPost {
  const at = now.toISOString();
  const post = { ...input, platforms: input.platforms ?? KIND_RULES[input.kind].ticked };
  const wrong = wrongPlatform(post);
  if (wrong) throw new PostRefused(wrong);
  return { ...post, id: newId(), status: "draft", detail: "check", deliveries: [], history: [], chat: [], runId: null, version: 1, createdAt: at, updatedAt: at };
}

const waiting = (p: PostPlatform[], old: Delivery[]): Delivery[] => p.map((platform) => old.find((d) => d.platform === platform && d.state === "posted") ?? { platform, state: "waiting" });

/** A user's change to a post, or a PostRefused saying why not. */
export function changePost(post: AppPost, change: Omit<PostUpdate, "id" | "version">, now: Date): AppPost {
  const { status, approved, ...fields } = change;
  if (post.status === "posted") throw new PostRefused("A posted post can't be changed", 409);
  if (post.deliveries.some((d) => d.state === "sending")) throw new PostRefused("It is being posted now", 409);
  const next: AppPost = { ...post, ...fields, updatedAt: now.toISOString() };
  // The words, title and platforms: what an approval is about.
  const words = (p: AppPost) => JSON.stringify([p.title, p.platforms.toSorted(), PLATFORMS.map((k) => p.text[k] ?? "")]);
  const reworded = words(next) !== words(post);
  if (reworded) {
    next.history = [...post.history, { at: next.updatedAt, title: post.title, text: post.text, platforms: post.platforms }].slice(-HISTORY);
    if (post.status === "draft" && post.detail === "approved") next.detail = "check";
  }
  if (approved !== undefined) {
    if (next.status !== "draft") throw new PostRefused("Only a draft can be approved", 409);
    const to: DraftDetail = approved ? "approved" : "check";
    if (!canDetail(next.detail!, to)) throw new PostRefused("This draft isn't ready to approve", 409);
    next.detail = to;
    // E53 (#212): a video that kept a time while it was made goes out at that time, if it is still ahead.
    if (approved && next.held) {
      next.held = false;
      if (!status && next.day && next.platforms.length && next.platforms.every((p) => next.times[p] && instant(next.zone ?? "UTC", next.day!, next.times[p]!) > now.getTime())) {
        next.status = "scheduled";
        next.detail = null;
      }
    }
  }
  if (status && status !== next.status) {
    if (!canMove(next.status, status)) throw new PostRefused(`A ${next.status} post can't become ${status}`, 409);
    if (status === "scheduled" && next.status === "draft" && next.detail !== "approved") throw new PostRefused("Approve the draft before scheduling it", 409);
    next.status = status;
    next.detail = status === "draft" ? "check" : null;
  }
  const wrong = wrongPlatform(next);
  if (wrong) throw new PostRefused(wrong);
  // A draft may be half done; approving or scheduling it (or changing a scheduled one) needs every rule met.
  const broken = next.status === "scheduled" || next.detail === "approved" ? ruleProblem(next) : null;
  if (broken) throw new PostRefused(broken);
  if (next.status === "scheduled") {
    if (!next.platforms.length || !next.day || next.platforms.some((p) => !next.times[p])) throw new PostRefused("A scheduled post needs platforms, a day and a time for each", 409);
    next.deliveries = waiting(next.platforms, post.deliveries);
  } else if (next.status === "draft") next.deliveries = post.deliveries.filter((d) => d.state === "posted");
  return next;
}

// ---- The store: MongoDB (lib/db.ts) or one JSON file in the user's data folder ----

/** E54: when the last weekly email went. */
export interface MailMark {
  id: string;
  version: number;
  day: string;
}
export type Doc = IdeaSet | AppPost | MailMark | NumberRecord;
export type Kind = "sets" | "posts" | "usage" | "mail" | "numbers";
/** A deleted item is kept (deletedAt) so Undo can bring it back. */
export type Stored<T> = T & { deletedAt?: string | null };

export interface PostStore {
  list<T extends Doc>(userId: string, kind: Kind): Promise<Stored<T>[]>;
  get<T extends Doc>(userId: string, kind: Kind, id: string): Promise<Stored<T> | null>;
  /** Saves only if the stored version is still `was` (0: a new one). False: someone else saved first. */
  put<T extends Doc>(userId: string, kind: Kind, doc: Stored<T>, was: number): Promise<boolean>;
}

type FileData = Record<string, Record<Kind, Record<string, Stored<Doc>>>>;

/** Without MongoDB: posts.json in the data folder. Reads and writes are synchronous, so two saves can't interleave. */
export function filePosts(dataDir: string): PostStore {
  const file = join(dataDir, "posts.json");
  const read = (): FileData => (existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as FileData) : {});
  return memoryPosts(read, (data) => {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(data));
    renameSync(`${file}.tmp`, file);
  });
}

export function memoryPosts(read?: () => FileData, write?: (d: FileData) => void): PostStore {
  let kept: FileData = {};
  const load = read ?? (() => structuredClone(kept));
  const save = write ?? ((d: FileData) => void (kept = d));
  const mine = <T extends Doc>(d: FileData, u: string, kind: Kind) => (((d[u] ??= { sets: {}, posts: {}, usage: {}, mail: {}, numbers: {} })[kind] ??= {}) as Record<string, Stored<T>>);
  return {
    list: async <T extends Doc>(u: string, kind: Kind) => Object.values(mine<T>(load(), u, kind)),
    get: async <T extends Doc>(u: string, kind: Kind, id: string) => {
      const all = mine<T>(load(), u, kind);
      return Object.hasOwn(all, id) ? all[id]! : null;
    },
    put: async <T extends Doc>(u: string, kind: Kind, doc: Stored<T>, was: number) => {
      const data = load();
      const all = mine<T>(data, u, kind);
      if ((Object.hasOwn(all, doc.id) ? all[doc.id]!.version : 0) !== was) return false;
      all[doc.id] = structuredClone(doc);
      save(data);
      return true;
    },
  };
}
