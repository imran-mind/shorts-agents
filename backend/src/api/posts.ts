// E45 S45.3 (#157): /api/app/sets and /api/app/posts. Every store call carries the signed-in user's id, so another
// user's id reads as 404. A save names the version it read: a second tab saving over it gets 409.
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { changePost, newPost, newSet, PostRefused, postCreateSchema, postUpdateSchema, setCreateSchema, setUpdateSchema, type Doc, type Kind, type PostStore, type Stored } from "../lib/posts.ts";
import type { AppPost, IdeaSet } from "./types.ts";

export interface PostsCtx {
  userId: string;
  store: PostStore;
  now: () => Date;
  json: (res: ServerResponse, status: number, body: unknown) => void;
  readBody: (req: IncomingMessage) => Promise<Record<string, unknown>>;
}

const idSchema = z.strictObject({ id: z.string() });
const view = <T extends Doc>({ deletedAt: _, ...doc }: Stored<T>) => doc;
const MISSING = () => new PostRefused("not found", 404);
const STALE = () => new PostRefused("It changed somewhere else. Reload and try again", 409);

async function live<T extends Doc>(c: PostsCtx, kind: Kind, id: string): Promise<Stored<T>> {
  const doc = await c.store.get<T>(c.userId, kind, id);
  if (!doc || doc.deletedAt) throw MISSING();
  return doc;
}

async function save<T extends Doc>(c: PostsCtx, kind: Kind, doc: Stored<T>, was: number): Promise<Stored<T>> {
  const next = { ...doc, version: was + 1 };
  if (!(await c.store.put<T>(c.userId, kind, next, was))) throw STALE();
  return next;
}

/** A post's set must be this user's. */
async function ownSet(c: PostsCtx, setId: string | null | undefined): Promise<void> {
  if (setId) await live<IdeaSet>(c, "sets", setId);
}

async function handle(c: PostsCtx, req: IncomingMessage, url: URL, kind: Kind, action: string): Promise<unknown> {
  const get = req.method === "GET" || req.method === "HEAD";
  if (get && action === "") {
    const all = await c.store.list<Doc>(c.userId, kind);
    return { items: all.filter((d) => !d.deletedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(view) };
  }
  if (get && action === "/one") return view(await live(c, kind, url.searchParams.get("id") ?? ""));
  if (req.method !== "POST") throw MISSING();
  const body = await c.readBody(req);
  if (action === "") {
    if (kind === "sets") return view(await save<IdeaSet>(c, kind, { ...newSet(setCreateSchema.parse(body), c.now()) }, 0));
    const input = postCreateSchema.parse(body);
    await ownSet(c, input.setId);
    return view(await save<AppPost>(c, kind, newPost(input, c.now()), 0));
  }
  if (action === "/update") {
    if (kind === "sets") {
      const { id, version, ...change } = setUpdateSchema.parse(body);
      const set = await live<IdeaSet>(c, kind, id);
      if (!(change.idea ?? set.idea) && !(change.sources ?? set.sources).length) throw new PostRefused("Type your idea, or add a source");
      return view(await save<IdeaSet>(c, kind, { ...set, ...change, updatedAt: c.now().toISOString() }, version));
    }
    const { id, version, ...change } = postUpdateSchema.parse(body);
    const post = await live<AppPost>(c, kind, id);
    if (post.version !== version) throw STALE();
    return view(await save<AppPost>(c, kind, changePost(post, change, c.now()), version));
  }
  if (action === "/delete" || action === "/restore") {
    const { id } = idSchema.parse(body);
    const doc = await c.store.get<Doc>(c.userId, kind, id);
    if (!doc) throw MISSING();
    const deletedAt = action === "/delete" ? c.now().toISOString() : null;
    return view(await save<Doc>(c, kind, { ...doc, deletedAt }, doc.version));
  }
  throw MISSING();
}

/** Answers /api/app/(sets|posts)…; false for any other path. */
export async function postsRoutes(c: PostsCtx, req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  const m = /^\/api\/app\/(sets|posts)(\/[a-z]+)?$/.exec(url.pathname);
  if (!m) return false;
  try {
    c.json(res, 200, await handle(c, req, url, m[1] as Kind, m[2] ?? ""));
  } catch (e) {
    if (e instanceof PostRefused) c.json(res, e.status, { error: e.message });
    else if (e instanceof z.ZodError) c.json(res, 400, { error: e.issues[0]?.message ?? "bad request" });
    else throw e;
  }
  return true;
}
