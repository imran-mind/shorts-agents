import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { inflateSync } from "node:zlib";
import { generateImages, imageType, mockImage, type ImageJob } from "../src/lib/images.ts";
import { mockImages, VISUAL_STYLE_IDS } from "../src/lib/looks.ts";

const jobs: ImageJob[] = Array.from({ length: 12 }, (_, i) => ({ name: `e05-${String(i + 1).padStart(2, "0")}`, prompt: `picture ${i}` }));
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 ")]);
const folder = (t: TestContext) => {
  const dir = join(mkdtempSync(join(tmpdir(), "shorts-images-")), "images");
  t.after(() => rmSync(join(dir, ".."), { recursive: true, force: true }));
  return dir;
};

/** A fake fal.ai: `answer` decides each create call by its prompt and how many times it was asked. */
function fal(answer: (prompt: string, nth: number) => Response | undefined, file: (nth: number) => Response = () => new Response(WEBP)) {
  const asked = new Map<string, number>();
  const bodies: Record<string, unknown>[] = [];
  let busy = 0;
  let peak = 0;
  let downloads = 0;
  const f = (async (url: string, init?: RequestInit) => {
    if (!init?.method) return file(++downloads);
    assert.equal(url, "https://fal.run/fal-ai/flux-2/flash");
    assert.equal((init.headers as Record<string, string>).authorization, "Key fal-key");
    const body = JSON.parse(String(init.body)) as { prompt: string };
    bodies.push(body);
    const n = (asked.get(body.prompt) ?? 0) + 1;
    asked.set(body.prompt, n);
    peak = Math.max(peak, ++busy);
    await new Promise((r) => setTimeout(r, 2));
    busy--;
    return answer(body.prompt, n) ?? Response.json({ images: [{ url: "https://v3.fal.media/x.webp" }], has_nsfw_concepts: [false] });
  }) as typeof fetch;
  return { f, asked, bodies, peak: () => peak };
}
const live = (dir: string, f: typeof fetch) => ({ dir, style: "anime" as const, env: { FAL_KEY: "fal-key" }, fetch: f, sleep: async () => {} });

test("mock mode: 12 local 1080×1920 PNGs in under 2 s, no call, $0", async (t) => {
  const dir = folder(t);
  const noCalls = (async () => assert.fail("mock mode must not call anything")) as unknown as typeof fetch;
  const t0 = performance.now();
  const r = await generateImages(jobs, { dir, style: "dark_tech", env: { MOCK_IMAGE_GEN: "true", FAL_KEY: "k" }, fetch: noCalls });
  assert.ok(performance.now() - t0 < 2000);
  assert.deepEqual([r.files.length, r.made, r.usd, r.mock], [12, 0, 0, true]);
  assert.equal(readdirSync(dir).length, 12);
  const pngs = r.files.map((x) => readFileSync(join(dir, x)));
  assert.equal(new Set(pngs.map((p) => p.toString("base64"))).size, 12, "every scene looks different");
  for (const p of pngs) assert.deepEqual([imageType(p), p.readUInt32BE(16), p.readUInt32BE(20)], ["png", 1080, 1920]);
});

test("mock images: valid pixel data for every look", () => {
  for (const style of VISUAL_STYLE_IDS) {
    const p = mockImage(3, style);
    const at = p.indexOf("IDAT");
    assert.equal(inflateSync(p.subarray(at + 4, at + 4 + p.readUInt32BE(at - 4))).length, 1081 * 1920);
  }
  assert.deepEqual(["true", "1", "false", "", undefined].map((v) => mockImages({ MOCK_IMAGE_GEN: v })), [true, true, false, false, false]);
});

test("live: 12 pictures saved locally, at most 6 at once, $0.06", async (t) => {
  const dir = folder(t);
  const s = fal(() => undefined);
  const r = await generateImages(jobs, live(dir, s.f));
  assert.deepEqual(r.files, jobs.map((j) => `${j.name}.webp`));
  assert.deepEqual([r.made, r.usd.toFixed(2), r.reused], [12, "0.06", []]);
  assert.equal(readdirSync(dir).length, 12);
  assert.equal(s.peak(), 6);
  assert.deepEqual(s.bodies.find((b) => b.prompt === "picture 0"), { prompt: "picture 0", image_size: { width: 720, height: 1280 }, guidance_scale: 3.5, num_images: 1, output_format: "webp", enable_safety_checker: true });
});

test("live: a busy server is retried twice; a failed download never pays twice", async (t) => {
  const s = fal((p, n) => (p === "picture 4" && n < 3 ? new Response("", { status: 503 }) : undefined), (n) => (n === 1 ? new Response("", { status: 502 }) : new Response(WEBP)));
  const r = await generateImages(jobs, live(folder(t), s.f));
  assert.equal(s.asked.get("picture 4"), 3);
  assert.deepEqual([r.made, r.reused], [12, []]);
});

test("live: a scene that still fails, or is blocked by the safety check, reuses a neighbour's picture", async (t) => {
  const s = fal((p) => (p === "picture 0" ? new Response("", { status: 500 }) : p === "picture 7" ? Response.json({ images: [{ url: "https://x/black.webp" }], has_nsfw_concepts: [true] }) : undefined));
  const r = await generateImages(jobs, live(folder(t), s.f));
  assert.deepEqual([r.files[0], r.files[7]], ["e05-02.webp", "e05-07.webp"]);
  assert.deepEqual(r.reused.map((x) => x.job), [0, 7]);
  assert.deepEqual([s.asked.get("picture 0"), s.asked.get("picture 7")], [3, 1]);
});

test("live: a refused key stops at once with advice, never the key; all failing is an error; no key says where to add it", async (t) => {
  const refused = fal(() => new Response("", { status: 401 }));
  await assert.rejects(generateImages(jobs, live(folder(t), refused.f)), (e: Error) => /refused the key/.test(e.message) && !e.message.includes("fal-key"));
  assert.ok(refused.bodies.length <= 6);
  await assert.rejects(generateImages(jobs, live(folder(t), fal(() => new Response("", { status: 500 })).f)), /No picture could be made: fal\.ai answered 500/);
  await assert.rejects(generateImages(jobs, live(folder(t), fal(() => undefined, () => new Response("<html>")).f)), /isn't a picture/);
  await assert.rejects(generateImages(jobs, { ...live(folder(t), fetch), env: {} }), /Profile → Video settings/);
});
