// Check my keys (E17): one cheap call per key, plain advice, and never a key's value in the output.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkKeys, keyReport, type KeyCheck } from "../src/lib/keycheck.ts";

const KEYS = {
  YT_API_KEY: "AIzaSyYOUTUBE-key-abcdefghijklmnopqrs1",
  YT_CLIENT_ID: "123-abc.apps.googleusercontent.com",
  YT_CLIENT_SECRET: "GOCSPX-secret-abcdefghijklmnop",
  ANTHROPIC_API_KEY: "sk-ant-api03-claude-secret-0123456789",
  OPENAI_API_KEY: "sk-proj-openai-secret-0123456789abcd",
  GOOGLE_TTS_API_KEY: "AIzaSyVOICE-key-abcdefghijklmnopqrstu2",
  TELEGRAM_BOT_TOKEN: "123456:ABCdefGHIjklMNOpqrSTUvwxYZ0123456789",
  TELEGRAM_CHAT_ID: "42",
};

/** A fake fetch: the status per service (by host), and every URL and header it was called with. */
function services(status: Partial<Record<"youtube" | "anthropic" | "openai" | "tts" | "telegram", number | Error>>, body: Record<string, unknown> = {}) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const f = (async (url: string, init?: { headers?: Record<string, string> }) => {
    calls.push({ url, headers: init?.headers ?? {} });
    const which = url.includes("youtube/v3") ? "youtube" : url.includes("anthropic") ? "anthropic" : url.includes("openai") ? "openai" : url.includes("texttospeech") ? "tts" : "telegram";
    const s = status[which] ?? 200;
    if (s instanceof Error) throw s;
    const b = body[which] ?? (which === "telegram" ? { ok: true, result: { username: "my_shorts_bot" } } : {});
    return new Response(JSON.stringify(b), { status: s });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const byWhat = (c: KeyCheck[]) => Object.fromEntries(c.map((x) => [x.what, x]));
const connected = { connected: true, accessToken: async () => "token" };

test("check keys: every key works → one OK line each; the chosen AI's cheap list calls; no key in the report", async () => {
  const s = services({});
  const checks = await checkKeys({ env: { ...KEYS }, fetch: s.f, youtube: connected, provider: "openai" });
  assert.deepEqual(checks.map((c) => [c.what, c.ok]), [
    ["YouTube API key", true],
    ["YouTube login", true],
    ["Claude API key", true],
    ["OpenAI API key", true],
    ["Google voice", true],
    ["Telegram", true],
  ]);
  const report = keyReport(checks);
  assert.match(report, /^OK  YouTube API key: Works/m);
  assert.match(report, /Bot @my_shorts_bot works/);
  assert.match(report, /All set$/);
  for (const v of Object.values(KEYS)) assert.ok(!report.includes(v), "a key value leaked into the report");
  // Cheap, read-only calls: GETs to list endpoints.
  assert.ok(s.calls.some((c) => c.url.startsWith("https://www.googleapis.com/youtube/v3/videoCategories")));
  assert.ok(s.calls.some((c) => c.url.startsWith("https://api.anthropic.com/v1/models") && c.headers["x-api-key"] === KEYS.ANTHROPIC_API_KEY));
  assert.ok(s.calls.some((c) => c.url === "https://api.openai.com/v1/models" && c.headers.authorization === `Bearer ${KEYS.OPENAI_API_KEY}`));
  assert.ok(s.calls.some((c) => c.url.startsWith("https://texttospeech.googleapis.com/v1/voices")));
});

test("check keys: each failure says what to fix", async () => {
  const s = services(
    { youtube: 403, anthropic: 401, openai: 429, tts: 400, telegram: 401 },
    { youtube: { error: { errors: [{ reason: "accessNotConfigured" }] } } },
  );
  const expired = { connected: true, accessToken: async () => Promise.reject(new Error("YouTube login expired or was revoked: run `npx tsx src/cli.ts login` again")) };
  const c = byWhat(await checkKeys({ env: { ...KEYS }, fetch: s.f, youtube: expired, provider: "claude" }));
  assert.match(c["YouTube API key"]!.text, /YouTube Data API v3 isn't enabled/);
  assert.match(c["YouTube login"]!.text, /switch your app to "In production"/);
  assert.match(c["Claude API key"]!.text, /refused this key/);
  assert.match(c["OpenAI API key"]!.text, /no credit/);
  assert.match(c["Google voice"]!.text, /copy it again/);
  assert.match(c["Telegram"]!.text, /refused the bot token/);
  assert.match(keyReport(Object.values(c)), /6 to fix$/);
});

test("check keys: missing keys — required ones to fix, optional ones just noted; network trouble is a line, not a crash", async () => {
  const s = services({ youtube: new TypeError("fetch failed") });
  const c = byWhat(await checkKeys({ env: { YT_API_KEY: KEYS.YT_API_KEY }, fetch: s.f, provider: "openai" }));
  assert.equal(c["YouTube API key"]!.ok, false);
  assert.match(c["YouTube API key"]!.text, /Couldn't reach the service/);
  assert.match(c["YouTube login"]!.text, /Add your client ID and client secret/);
  assert.equal(c["Claude API key"]!.ok, null); // optional when OpenAI writes
  assert.equal(c["OpenAI API key"]!.ok, false);
  assert.equal(c["Google voice"]!.ok, null);
  assert.match(c["Google voice"]!.text, /free Kokoro voice/);
  assert.equal(c["Telegram"]!.ok, null);
  assert.equal(s.calls.length, 1); // nothing is called for a key that isn't there

  const claudeWrites = byWhat(await checkKeys({ env: {}, fetch: services({}).f }));
  assert.equal(claudeWrites["Claude API key"]!.ok, false);
  assert.ok(!("OpenAI API key" in claudeWrites)); // not needed, not listed
  const notConnected = byWhat(await checkKeys({ env: { YT_CLIENT_ID: "a", YT_CLIENT_SECRET: "b" }, fetch: services({}).f, youtube: { connected: false, accessToken: async () => "" } }));
  assert.match(notConnected["YouTube login"]!.text, /press Connect YouTube/);
  const noChat = byWhat(await checkKeys({ env: { TELEGRAM_BOT_TOKEN: KEYS.TELEGRAM_BOT_TOKEN }, fetch: services({}).f }));
  assert.match(noChat["Telegram"]!.text, /Find my chat ID/);
});
