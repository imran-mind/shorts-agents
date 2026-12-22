// E36 (issue #50): the LinkedIn workspace's API routes, /api/linkedin/*. Every route is for the signed-in user only:
// each store call carries their userId. server.ts calls linkedinRoutes() behind the session check and the section flag.
import { createWriteStream, mkdirSync, rmSync } from "node:fs";
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { ask as realAsk } from "../lib/llm.ts";
import { createPrompts } from "../lib/prompts.ts";
import { applyCapture, applyReview, applySettings, ideaEditSchema, ideaInputSchema, refineSchema, restoreSchema, textEditSchema, postedSchema, newIdea, pageOf, LI_STATUSES, shortError, settingsInputSchema, captureSchema, emptyProfile, isPdf, PDF_MAX_BYTES, profileInputSchema, type LinkedInStore } from "../lib/linkedin.ts";
import { z } from "zod";
import { editDraft, refineDraft, writeDraft } from "../lib/linkedinWriter.ts";
import type { Config } from "../lib/schemas.ts";
import { carryImage, PHOTO_MAX_BYTES, readImage, wantsImage, withImage, withPhoto, type Draw } from "../lib/liImage.ts";
import type { LinkedInProfile } from "./types.ts";

export interface LinkedInCtx {
  userId: string;
  dataDir: string;
  cfg: () => Config;
  store: LinkedInStore;
  ask: typeof realAsk;
  root: string;
  now: () => Date;
  json: (res: ServerResponse, status: number, body: unknown) => void;
  readBody: (req: IncomingMessage) => Promise<Record<string, unknown>>;
  /** S36.11: draws a post's picture (the site's image AI); null when no image key is set. */
  draw?: Draw | null;
}

/** S36.11: a raw upload body, at most `max` bytes. */
function readRaw(req: IncomingMessage, max: number): Promise<Buffer> {
  return new Promise((done, fail) => {
    const tooBig = () => Object.assign(new Error("The photo is too big: the limit is 8 MB"), { status: 413 });
    if (Number(req.headers["content-length"] ?? 0) > max) {
      req.resume();
      return fail(tooBig());
    }
    const parts: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > max) {
        req.destroy();
        fail(tooBig());
      } else parts.push(c);
    });
    req.on("end", () => (size === 0 ? fail(Object.assign(new Error("The upload was empty"), { status: 400 })) : done(Buffer.concat(parts))));
    req.on("error", fail);
  });
}

/** The user's profile, a fresh one when they have none yet. */
async function profileOf(c: LinkedInCtx): Promise<LinkedInProfile> {
  return (await c.store.profile(c.userId)) ?? emptyProfile(c.now());
}

/** S36.1: the PDF streamed to a private temp file (checked as a PDF, at most 5 MB); the caller removes it. */
function savePdf(req: IncomingMessage, file: string): Promise<void> {
  return new Promise((done, fail) => {
    const tooBig = () => Object.assign(new Error("The PDF is too big: the limit is 5 MB"), { status: 413 });
    if (Number(req.headers["content-length"] ?? 0) > PDF_MAX_BYTES) return fail(tooBig());
    const out = createWriteStream(file, { flags: "wx", mode: 0o600 });
    let size = 0;
    let head = Buffer.alloc(0);
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (head.length < 5) head = Buffer.concat([head, c]).subarray(0, 5);
      if (size > PDF_MAX_BYTES) {
        req.unpipe(out);
        out.destroy();
        req.destroy();
        fail(tooBig());
      }
    });
    req.pipe(out);
    out.on("finish", () => (size === 0 ? fail(new Error("The upload was empty")) : isPdf(head) ? done() : fail(new Error("That file isn't a PDF: on LinkedIn use Resources → Save to PDF"))));
    out.on("error", fail);
    req.on("error", fail);
  });
}

async function capture(c: LinkedInCtx, source: "pdf" | "typed", input: { file?: string; text?: string }): Promise<LinkedInProfile> {
  const prompts = createPrompts(join(c.root, "prompts"), c.cfg);
  const text = prompts("linkedin-profile", {
    source: input.file
      ? `Read the file ${input.file} with the Read tool: it is the profile PDF LinkedIn exported for this person.`
      : `This is what the person wrote about their work:\n<their-words>\n${input.text}\n</their-words>`,
  });
  const { data } = await c.ask(text, captureSchema, {
    label: "reading your LinkedIn profile",
    system: "You read professional profiles carefully and capture only what they say.",
    ...(input.file ? { readFiles: [input.file] } : {}),
  });
  if (!data.isProfile) throw Object.assign(new Error(source === "pdf" ? "That PDF doesn't look like a LinkedIn profile: export yours with Resources → Save to PDF" : "Tell us a little more about your work: your role, what you do and what you've built"), { status: 422 });
  const next = applyCapture(await profileOf(c), data, source, c.now());
  await c.store.saveProfile(c.userId, next);
  return next;
}

/** Answers /api/linkedin/* for the signed-in user. Returns false when the path isn't one of these routes. */
export async function linkedinRoutes(c: LinkedInCtx, req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  const get = req.method === "GET" || req.method === "HEAD";
  const post = req.method === "POST";
  const fail = (status: number, error: string) => c.json(res, status, { error });
  if (get && url.pathname === "/api/linkedin/profile") {
    c.json(res, 200, await profileOf(c));
    return true;
  }
  if (post && url.pathname === "/api/linkedin/profile/pdf") {
    // S36.1: the raw PDF as the body. Read once by Claude, then deleted: only what it captured is kept.
    const type = String(req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
    if (type !== "application/pdf") {
      req.resume();
      fail(400, "Upload your profile as a PDF");
      return true;
    }
    const dir = join(c.dataDir, "linkedin", "incoming");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, `${randomBytes(8).toString("hex")}.pdf`);
    try {
      await savePdf(req, file);
      c.json(res, 200, await capture(c, "pdf", { file }));
    } catch (e) {
      if (!res.headersSent) fail((e as { status?: number }).status ?? 400, e instanceof Error ? e.message : String(e));
    } finally {
      rmSync(file, { force: true });
    }
    return true;
  }
  if (post && url.pathname === "/api/linkedin/profile") {
    // S36.2: the review page / Profile & voice.
    const parsed = profileInputSchema.safeParse(await c.readBody(req));
    if (!parsed.success) {
      fail(400, parsed.error.issues[0]?.message ?? z.prettifyError(parsed.error));
      return true;
    }
    const next = applyReview(await profileOf(c), parsed.data, c.now());
    await c.store.saveProfile(c.userId, next);
    c.json(res, 200, next);
    return true;
  }
  if (post && url.pathname === "/api/linkedin/settings") {
    // S36.4: post types and rhythm (setup step 3, and Post types & rhythm in the menu).
    const parsed = settingsInputSchema.safeParse(await c.readBody(req));
    if (!parsed.success) {
      fail(400, parsed.error.issues[0]?.message ?? z.prettifyError(parsed.error));
      return true;
    }
    const p = await profileOf(c);
    if (p.source === null) {
      fail(400, "Set up your profile first");
      return true;
    }
    const next = applySettings(p, parsed.data, c.now());
    await c.store.saveProfile(c.userId, next);
    c.json(res, 200, next);
    return true;
  }
  // ---- S36.5: the content calendar ----
  if (get && url.pathname === "/api/linkedin/posts") {
    const from = url.searchParams.get("from") ?? undefined;
    const to = url.searchParams.get("to") ?? undefined;
    if ([from, to].some((d) => d !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(d))) {
      fail(400, "from and to look like 2026-12-14");
      return true;
    }
    c.json(res, 200, { posts: await c.store.posts(c.userId, from, to) });
    return true;
  }
  if (post && url.pathname === "/api/linkedin/posts") {
    const parsed = ideaInputSchema.safeParse(await c.readBody(req));
    if (!parsed.success) {
      fail(400, parsed.error.issues[0]?.message ?? "Check the idea");
      return true;
    }
    const idea = newIdea(parsed.data, c.now());
    await c.store.savePost(c.userId, idea);
    c.json(res, 200, idea);
    return true;
  }
  if (post && url.pathname === "/api/linkedin/posts/edit") {
    const parsed = ideaEditSchema.safeParse(await c.readBody(req));
    if (!parsed.success) {
      fail(400, parsed.error.issues[0]?.message ?? "Check the idea");
      return true;
    }
    const { id, ...change } = parsed.data;
    const p = await c.store.post(c.userId, id);
    if (!p) {
      fail(404, "That post is gone");
      return true;
    }
    if (p.status === "posted" && change.day) {
      fail(409, "It's already on LinkedIn");
      return true;
    }
    const next = { ...p, ...Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined)), updatedAt: c.now().toISOString() };
    // S36.8: approval covers what was approved; a new type needs a fresh look.
    if (p.status === "approved" && change.type && change.type !== p.type) Object.assign(next, { status: "review", approvedAt: null });
    await c.store.savePost(c.userId, next);
    c.json(res, 200, next);
    return true;
  }
  // ---- E44 (issue #150): the posts as cards, a page at a time, and one post's details ----
  if (get && url.pathname === "/api/linkedin/posts/list") {
    const status = url.searchParams.get("status") ?? "all";
    if (status !== "all" && !(LI_STATUSES as readonly string[]).includes(status)) {
      fail(400, "status is all or one of " + LI_STATUSES.join(", "));
      return true;
    }
    const page = Number(url.searchParams.get("page") ?? 1);
    c.json(res, 200, pageOf(await c.store.posts(c.userId), { page: Number.isFinite(page) ? page : 1, status: status as "all" }));
    return true;
  }
  if (get && url.pathname === "/api/linkedin/posts/one") {
    const p = await c.store.post(c.userId, url.searchParams.get("id") ?? "");
    if (!p) fail(404, "That post is gone");
    else c.json(res, 200, p);
    return true;
  }
  if (post && url.pathname === "/api/linkedin/posts/draft") {
    // S36.6: "Draft it now" on an idea: the AI writes it at once instead of the evening before. E44: also Retry on a
    // failed post. The post shows "In progress" while the AI writes it and draws its picture.
    const body = await c.readBody(req);
    const p = typeof body.id === "string" ? await c.store.post(c.userId, body.id) : null;
    if (!p) {
      fail(404, "That post is gone");
      return true;
    }
    if (p.status === "drafting") {
      fail(409, "It's being drafted now");
      return true;
    }
    if (p.status !== "idea" && p.status !== "failed") {
      fail(409, "It's already drafted: refine it on its review page");
      return true;
    }
    const profile = await profileOf(c);
    if (profile.step !== "done") {
      fail(400, "Finish setting up your LinkedIn profile first");
      return true;
    }
    const recent = (await c.store.posts(c.userId)).filter((x) => !["idea", "drafting", "failed"].includes(x.status)).slice(-10);
    const base = { ...p, status: "idea" as const, error: null };
    await c.store.savePost(c.userId, { ...base, status: "drafting", updatedAt: c.now().toISOString() });
    try {
      // The user is here and sees it now: no "ready for your approval" email for it (S36.9), only the reminder.
      const drafted = await writeDraft({ ask: c.ask, root: c.root, cfg: c.cfg, now: c.now }, profile, base, recent);
      const next = { ...(await withImage(drafted, c.draw ?? null, c.dataDir, profile)), emailedAt: c.now().toISOString() };
      await c.store.savePost(c.userId, next);
      c.json(res, 200, (await c.store.post(c.userId, next.id)) ?? next);
    } catch (e) {
      const error = `The AI couldn't write it this time: ${shortError(e)}`;
      await c.store.savePost(c.userId, { ...p, status: "failed", error, updatedAt: c.now().toISOString() });
      fail(502, error);
    }
    return true;
  }
  // S36.8: the review page. Each action needs a drafted post that isn't on LinkedIn yet.
  const drafted = async (id: string) => {
    const p = await c.store.post(c.userId, id);
    if (!p) fail(404, "That post is gone");
    else if (p.status === "idea" || p.status === "failed") fail(409, "It isn't drafted yet: use Draft it now first");
    else if (p.status === "drafting") fail(409, "It's being drafted now");
    else if (p.status === "posted") fail(409, "It's already on LinkedIn");
    else return p;
    return null;
  };
  if (post && url.pathname === "/api/linkedin/posts/text") {
    const parsed = textEditSchema.safeParse(await c.readBody(req));
    if (!parsed.success) {
      fail(400, parsed.error.issues[0]?.message ?? "Check the text");
      return true;
    }
    const p = await drafted(parsed.data.id);
    if (!p) return true;
    const next = await carryImage(p, editDraft(p, parsed.data, c.now()), c.draw ?? null, c.dataDir, await profileOf(c));
    await c.store.savePost(c.userId, next);
    c.json(res, 200, next);
    return true;
  }
  if (post && url.pathname === "/api/linkedin/posts/refine") {
    const parsed = refineSchema.safeParse(await c.readBody(req));
    if (!parsed.success) {
      fail(400, parsed.error.issues[0]?.message ?? "Say what to change");
      return true;
    }
    const p = await drafted(parsed.data.id);
    if (!p) return true;
    try {
      const profile = await profileOf(c);
      const next = await carryImage(p, await refineDraft({ ask: c.ask, root: c.root, cfg: c.cfg, now: c.now }, profile, p, parsed.data.thoughts), c.draw ?? null, c.dataDir, profile);
      await c.store.savePost(c.userId, next);
      c.json(res, 200, next);
    } catch (e) {
      fail(502, `The AI couldn't rewrite it this time: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
    }
    return true;
  }
  if (post && url.pathname === "/api/linkedin/posts/restore") {
    const parsed = restoreSchema.safeParse(await c.readBody(req));
    if (!parsed.success) {
      fail(400, "Pick a version");
      return true;
    }
    const p = await drafted(parsed.data.id);
    if (!p) return true;
    const i = p.versions.findIndex((v) => v.n === parsed.data.n);
    if (i < 0) {
      fail(404, "That version is gone");
      return true;
    }
    const next = { ...p, current: i, ...(i !== p.current ? { status: "review" as const, approvedAt: null } : {}), updatedAt: c.now().toISOString() };
    await c.store.savePost(c.userId, next);
    c.json(res, 200, next);
    return true;
  }
  // ---- S36.11: the post's picture ----
  if (get && url.pathname === "/api/linkedin/posts/image") {
    const p = await c.store.post(c.userId, url.searchParams.get("id") ?? "");
    const n = Number(url.searchParams.get("n"));
    const name = p?.versions.find((v) => v.n === n)?.image;
    const img = name ? readImage(c.dataDir, name) : null;
    if (!img) {
      fail(404, "No picture for that post");
      return true;
    }
    res.writeHead(200, { "content-type": img.mime, "content-length": img.data.length, "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" });
    res.end(req.method === "HEAD" ? undefined : img.data);
    return true;
  }
  if (post && url.pathname === "/api/linkedin/posts/image") {
    // "Make a new image": the AI draws the current version's picture again from its brief.
    const body = await c.readBody(req);
    const p = typeof body.id === "string" ? await drafted(body.id) : (fail(404, "That post is gone"), null);
    if (!p) return true;
    const v = p.versions[p.current];
    if (!wantsImage(p.type)) {
      fail(400, "Only Image + text posts have a picture");
      return true;
    }
    if (!v?.imageBrief?.trim()) {
      fail(400, "Write the picture idea first (Edit the text)");
      return true;
    }
    if (!c.draw) {
      fail(503, "The image AI isn't set up on this site yet: use your own photo for now");
      return true;
    }
    const drawn = await withImage(p, c.draw, c.dataDir, await profileOf(c));
    const error = drawn.versions[drawn.current]?.imageError;
    if (error) {
      await c.store.savePost(c.userId, drawn);
      fail(502, error);
      return true;
    }
    const at = c.now().toISOString();
    const next = { ...drawn, ...(p.status === "approved" ? { status: "review" as const, approvedAt: null } : {}), updatedAt: at };
    await c.store.savePost(c.userId, next);
    c.json(res, 200, next);
    return true;
  }
  if (post && url.pathname === "/api/linkedin/posts/photo") {
    // "Use my own photo": the raw image as the body.
    const id = url.searchParams.get("id") ?? "";
    const p = /^[0-9a-f]{16}$/.test(id) ? await drafted(id) : (fail(404, "That post is gone"), null);
    if (!p) {
      req.resume();
      return true;
    }
    if (!wantsImage(p.type)) {
      req.resume();
      fail(400, "Only Image + text posts have a picture");
      return true;
    }
    try {
      const next = withPhoto(p, c.dataDir, await readRaw(req, PHOTO_MAX_BYTES), c.now());
      await c.store.savePost(c.userId, next);
      c.json(res, 200, next);
    } catch (e) {
      if (!res.headersSent) fail((e as { status?: number }).status ?? 400, e instanceof Error ? e.message : String(e));
    }
    return true;
  }
  if (post && url.pathname === "/api/linkedin/posts/approve") {
    const body = await c.readBody(req);
    const p = typeof body.id === "string" ? await drafted(body.id) : (fail(404, "That post is gone"), null);
    if (!p) return true;
    // Issue #143: a post whose type needs a picture is never approved without one.
    if (wantsImage(p.type) && !p.versions[p.current]?.image) fail(409, "Add a picture before you approve this post: draw one, or use your own photo");
    const at = c.now().toISOString();
    const next = p.status === "approved" ? p : { ...p, status: "approved" as const, approvedAt: at, updatedAt: at };
    await c.store.savePost(c.userId, next);
    c.json(res, 200, next);
    return true;
  }
  if (post && url.pathname === "/api/linkedin/posts/posted") {
    // S36.10: the user posted it themselves and pastes its link: the post is On LinkedIn. Only an approved post.
    const parsed = postedSchema.safeParse(await c.readBody(req));
    if (!parsed.success) {
      fail(400, parsed.error.issues[0]?.message ?? "Paste the post's linkedin.com link");
      return true;
    }
    const p = await c.store.post(c.userId, parsed.data.id);
    if (!p) {
      fail(404, "That post is gone");
      return true;
    }
    if (p.status !== "approved" && p.status !== "posted") {
      fail(409, "Approve it first");
      return true;
    }
    const at = c.now().toISOString();
    const next = { ...p, status: "posted" as const, link: parsed.data.link, postedAt: p.postedAt ?? at, updatedAt: at };
    await c.store.savePost(c.userId, next);
    c.json(res, 200, next);
    return true;
  }
  if (post && url.pathname === "/api/linkedin/posts/delete") {
    const body = await c.readBody(req);
    const ok = typeof body.id === "string" && (await c.store.deletePost(c.userId, body.id));
    if (!ok) fail(404, "That post is gone");
    else c.json(res, 200, { message: "Deleted" });
    return true;
  }
  if (post && url.pathname === "/api/linkedin/profile/typed") {
    const body = await c.readBody(req);
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (text.length < 40) {
      fail(400, "Write at least a couple of sentences about your work");
      return true;
    }
    if (text.length > 4000) {
      fail(400, "Keep it under 4,000 characters");
      return true;
    }
    try {
      c.json(res, 200, await capture(c, "typed", { text }));
    } catch (e) {
      fail((e as { status?: number }).status ?? 400, e instanceof Error ? e.message : String(e));
    }
    return true;
  }
  return false;
}
