import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createTelegram, fitCaption, keyboard, parseUpdates } from "../src/lib/telegram.ts";

const ME = "111";
const msg = (id: number, chat: number, text: string) => ({ update_id: id, message: { message_id: id * 10, chat: { id: chat }, text } });
const tap = (id: number, chat: number, data: string, from = chat) => ({
  update_id: id, callback_query: { id: `cb${id}`, data, from: { id: from }, message: { message_id: 5, chat: { id: chat } } },
});

test("parseUpdates keeps only my chat's messages and button taps, and confirms everything seen", () => {
  const { events, nextOffset, ignored } = parseUpdates(
    [msg(7, 111, "make it shorter"), msg(8, 999, "hi from a stranger"), tap(9, 111, "approve:e01"), tap(10, 999, "approve:e01"), tap(11, 111, "approve:e01", 999)],
    ME,
  );
  assert.deepEqual(events, [
    { kind: "text", text: "make it shorter", messageId: 70, chatId: ME },
    { kind: "button", data: "approve:e01", callbackId: "cb9", messageId: 5, chatId: ME },
  ]);
  assert.equal(nextOffset, 12);
  assert.equal(ignored, 3);
  assert.equal(parseUpdates([], ME).nextOffset, null);
});

test("captions are cut to Telegram's limit; buttons become an inline keyboard", () => {
  assert.equal(fitCaption("x".repeat(2000)).length, 1024);
  assert.equal(keyboard([[{ text: "Approve", data: "approve:e01" }]]), '{"inline_keyboard":[[{"text":"Approve","callback_data":"approve:e01"}]]}');
});

function fake(t: TestContext, results: Record<string, unknown>) {
  const calls: { url: string; body: unknown }[] = [];
  let offset = { offset: 3 };
  const tg = createTelegram({
    token: "123:SECRET",
    chatId: ME,
    offset: { get: () => offset, set: (v) => (offset = v) },
    fetch: (async (url: string, init: RequestInit) => {
      const method = url.split("/").at(-1) as string;
      calls.push({ url, body: init.body instanceof FormData ? Object.fromEntries([...init.body.keys()].map((k) => [k, true])) : JSON.parse(String(init.body)) });
      const result = results[method];
      return new Response(JSON.stringify(result instanceof Error ? { ok: false, description: result.message } : { ok: true, result }));
    }) as typeof fetch,
  });
  const dir = mkdtempSync(join(tmpdir(), "shorts-tg-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { tg, calls, dir, offset: () => offset };
}

test("getUpdates sends the saved offset and saves the next one", async (t) => {
  const f = fake(t, { getUpdates: [msg(5, 111, "ok"), msg(6, 222, "no")] });
  const { events, ignored } = await f.tg.getUpdates();
  assert.deepEqual([events.length, ignored, f.offset()], [1, 1, { offset: 7 }]);
  assert.deepEqual((f.calls[0]?.body as { offset: number }).offset, 3);
  assert.match(f.calls[0]?.url ?? "", /\/bot123:SECRET\/getUpdates$/);
});

test("sendVideo uploads the video with buttons; errors never show the token", async (t) => {
  const f = fake(t, { sendVideo: { message_id: 42 }, sendMessage: new Error("Bad Request: chat not found") });
  const file = join(f.dir, "e01.mp4");
  writeFileSync(file, "fake video");
  assert.deepEqual(await f.tg.sendVideo(file, "caption", [[{ text: "Approve", data: "approve:e01" }]]), { messageId: 42, asPhoto: false });
  assert.deepEqual(f.calls[0]?.body, { chat_id: true, reply_markup: true, caption: true, supports_streaming: true, video: true });
  await assert.rejects(f.tg.notify("hi"), (e: Error) => /chat not found/.test(e.message) && !e.message.includes("SECRET"));
});

test("without a token or chat ID, calls explain how to set it up", async () => {
  const tg = createTelegram({ offset: { get: () => ({ offset: 0 }), set: () => {} } });
  assert.equal(tg.configured(), false);
  await assert.rejects(tg.notify("x"), /TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID/);
});
