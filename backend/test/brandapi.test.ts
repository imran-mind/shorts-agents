import assert from "node:assert/strict";
import type { IncomingMessage, ServerResponse } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { test } from "node:test";
import { postsRoutes, type PostsCtx } from "../src/api/posts.ts";

test("E58 S58.3 API: good PDF, wrong file, private address, big picture", async () => {
  let got = { status: 0, body: {} as any };
  const ctx = { cardDir: mkdtempSync(join(tmpdir(), "b-")), json: (_r: unknown, status: number, body: unknown) => (got = { status, body }), readBody: async (r: any) => r.json, ask: async () => ({ data: { topics: ["Maths"], audience: "Adults" }, usage: { usd: 0 } }) } as unknown as PostsCtx;
  const call = async (path: string, data: Buffer, json?: object) => {
    const req = Object.assign(Readable.from([data]), { method: "POST", json }) as unknown as IncomingMessage;
    await postsRoutes(ctx, req, {} as ServerResponse, new URL(`http://x${path}`));
    return got;
  };
  const pdf = await call("/api/app/brand/pdf?name=me.pdf", Buffer.from("%PDF-1.4 hi"));
  assert.deepEqual([pdf.status, pdf.body.topics, pdf.body.items[0].name], [200, ["Maths"], "me.pdf"]);
  assert.equal((await call("/api/app/brand/pdf", Buffer.from("hello"))).status, 400);
  assert.equal((await call("/api/app/brand/website", Buffer.alloc(0), { url: "http://127.0.0.1/" })).status, 422);
  assert.equal((await call("/api/app/brand/image?kind=logo", Buffer.alloc(8_000_001))).status, 400);
});
