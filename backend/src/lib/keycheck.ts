// Check my keys (E17): one cheap, read-only call per saved key, so a new user learns which key is wrong and how to fix it
// before a video fails half way. Runs as the `check-keys` job (the API itself never calls outside services). Key values
// never appear in a line: errors are turned into plain advice.

export type KeyCheck = { what: string; ok: boolean | null; text: string }; // ok null = not set (optional or still to add)

export interface KeyCheckDeps {
  env: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
  /** Whether YouTube is connected, and a fresh access token for it (refreshing proves the OAuth client works). */
  youtube?: { connected: boolean; accessToken(): Promise<string> };
  provider?: "claude" | "openai" | "gemini";
  /** E18: the voice engine the user picked, and the ids of their cloned voices. */
  /** E43: the user picked the AI faceless story, which needs a fal.ai key. */
  faceless?: boolean;
  voice?: { engine: string; clones: Partial<Record<"fish" | "sarvam", string>> };
}

const CLONE_API = {
  fish: {
    what: "Fish Audio voice",
    key: "FISH_AUDIO_API_KEY",
    site: "fish.audio → API keys",
    headers: (k: string): Record<string, string> => ({ authorization: `Bearer ${k}` }),
    one: (id: string) => `https://api.fish.audio/model/${encodeURIComponent(id)}`,
    list: "https://api.fish.audio/model?self=true&page_size=1",
  },
  sarvam: {
    what: "Sarvam voice",
    key: "SARVAM_API_KEY",
    site: "dashboard.sarvam.ai → API keys",
    headers: (k: string): Record<string, string> => ({ "api-subscription-key": k }),
    one: (id: string) => `https://api.sarvam.ai/voices/${encodeURIComponent(id)}`,
    list: "https://api.sarvam.ai/voices",
  },
} as const;

/** E18: one provider's line: listed only when its key is saved or the user picked it. */
async function cloneCheck(p: "fish" | "sarvam", deps: KeyCheckDeps, f: typeof fetch): Promise<KeyCheck[]> {
  const api = CLONE_API[p];
  const key = deps.env[api.key]?.trim();
  const picked = deps.voice?.engine === p;
  if (!key) return picked ? [{ what: api.what, ok: false, text: `Not added: your videos use your ${p === "fish" ? "Fish Audio" : "Sarvam"} voice, so add the key (Profile → Audio settings)` }] : [];
  const clone = deps.voice?.clones[p];
  return [
    await attempt(api.what, async () => {
      const r = await getJson(f, clone ? api.one(clone) : api.list, api.headers(key));
      if (r.status === 401 || r.status === 403) return { what: api.what, ok: false, text: `The provider refused this key: make a new one at ${api.site}` };
      if (r.status === 402) return { what: api.what, ok: false, text: "The key works, but the account has no credit left" };
      if (clone && r.status === 404) return { what: api.what, ok: false, text: "The key works, but your cloned voice is gone: record it again (Profile → Audio settings)" };
      if (r.status !== 200) return { what: api.what, ok: false, text: `The provider answered ${r.status}: try again in a minute` };
      if (clone) return { what: api.what, ok: true, text: "Works, with your cloned voice" };
      return { what: api.what, ok: picked ? false : true, text: picked ? "The key works: now record your voice (Profile → Audio settings)" : "Works" };
    }),
  ];
}

const TIMEOUT_MS = 15_000;

/** Status and JSON (or null) of a GET, with a timeout. */
async function getJson(f: typeof fetch, url: string, headers: Record<string, string> = {}): Promise<{ status: number; body: unknown }> {
  const res = await f(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  return { status: res.status, body: await res.json().catch(() => null) };
}

/** Google's error reason ("API_KEY_INVALID", "accessNotConfigured", …), from either error shape. */
function googleReason(body: unknown): string {
  const e = (body as { error?: { errors?: { reason?: string }[]; details?: { reason?: string }[]; status?: string } } | null)?.error;
  return e?.details?.find((d) => d.reason)?.reason ?? e?.errors?.[0]?.reason ?? e?.status ?? "";
}

function googleAdvice(status: number, body: unknown, api: string): string {
  const reason = googleReason(body);
  if (/API_KEY_INVALID|keyInvalid|badRequest/i.test(reason) || status === 400) return "Google refused this key: copy it again from Google Cloud → Credentials";
  if (/SERVICE_DISABLED|accessNotConfigured|PERMISSION_DENIED/i.test(reason)) return `The ${api} isn't enabled for this key's project (or the key is restricted to other APIs): enable it in Google Cloud → APIs & Services`;
  if (status === 429 || /quota/i.test(reason)) return "The key works, but today's quota is used up";
  return `Google answered ${status}${reason ? ` (${reason})` : ""}`;
}

/** One check, with network failures turned into a line instead of an error. */
async function attempt(what: string, run: () => Promise<KeyCheck>): Promise<KeyCheck> {
  try {
    return await run();
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return { what, ok: false, text: timeout ? "No answer in 15 s: try again" : "Couldn't reach the service: check the server's internet connection" };
  }
}

export async function checkKeys(deps: KeyCheckDeps): Promise<KeyCheck[]> {
  const f = deps.fetch ?? fetch;
  const env = deps.env;
  const set = (n: string) => !!env[n]?.trim();
  const provider = deps.provider ?? "claude";
  const out: KeyCheck[] = [];

  // YouTube API key: videoCategories costs 1 quota unit. E19: the site's shared key is the site's to check.
  const sharedKey = env.SHORTS_YT_KEY === "shared";
  const sharedApp = env.SHORTS_YT_APP === "shared";
  out.push(
    sharedKey
      ? { what: "YouTube API key", ok: true, text: "The site's key: nothing to add" }
      : !set("YT_API_KEY")
      ? { what: "YouTube API key", ok: false, text: "Not added: research and view counts need it (Set up → YouTube)" }
      : await attempt("YouTube API key", async () => {
          const r = await getJson(f, `https://www.googleapis.com/youtube/v3/videoCategories?part=id&regionCode=US&key=${encodeURIComponent(env.YT_API_KEY!.trim())}`);
          return r.status === 200 ? { what: "YouTube API key", ok: true, text: "Works" } : { what: "YouTube API key", ok: false, text: googleAdvice(r.status, r.body, "YouTube Data API v3") };
        }),
  );

  // YouTube login: the client ID/secret are proven by refreshing the saved token.
  const what = "YouTube login";
  if (!set("YT_CLIENT_ID") || !set("YT_CLIENT_SECRET")) out.push({ what, ok: false, text: "Add your client ID and client secret, then press Connect YouTube" });
  else if (!deps.youtube?.connected) out.push({ what, ok: false, text: sharedApp ? "Press Connect YouTube (the site's app: no keys needed)" : "Keys saved: press Connect YouTube" });
  else
    out.push(
      await attempt(what, async () => {
        try {
          await deps.youtube!.accessToken();
          return { what, ok: true, text: sharedApp ? "Connected (the site's app)" : "Connected" };
        } catch (e) {
          const m = e instanceof Error ? e.message : "";
          return /invalid_grant|expired|revoked/i.test(m)
            ? { what, ok: false, text: sharedApp ? "Google ended the connection (it does after 7 days while the site's app is being tested): press Connect YouTube again" : "Google ended the login (an app in \"Testing\" does after 7 days): switch your app to \"In production\", then Connect YouTube again" }
            : /invalid_client|unauthorized_client/i.test(m)
              ? { what, ok: false, text: "Google refused the client ID or secret: paste both again, then Connect YouTube" }
              : { what, ok: false, text: "The login didn't refresh: press Connect YouTube again" };
        }
      }),
    );

  // The AI: the chosen provider must work; the other is optional (Claude still does edits and the frame check).
  const claude = async (): Promise<KeyCheck> => {
    const r = await getJson(f, "https://api.anthropic.com/v1/models?limit=1", { "x-api-key": env.ANTHROPIC_API_KEY!.trim(), "anthropic-version": "2023-06-01" });
    if (r.status === 200) return { what: "Claude API key", ok: true, text: "Works" };
    if (r.status === 401) return { what: "Claude API key", ok: false, text: "Anthropic refused this key: make a new one at console.anthropic.com → API keys" };
    if (r.status === 403) return { what: "Claude API key", ok: false, text: "This key isn't allowed to use the API: check its workspace and billing at console.anthropic.com" };
    return { what: "Claude API key", ok: false, text: `Anthropic answered ${r.status}: try again in a minute` };
  };
  const openai = async (): Promise<KeyCheck> => {
    const r = await getJson(f, "https://api.openai.com/v1/models", { authorization: `Bearer ${env.OPENAI_API_KEY!.trim()}` });
    if (r.status === 200) return { what: "OpenAI API key", ok: true, text: "Works" };
    if (r.status === 401) return { what: "OpenAI API key", ok: false, text: "OpenAI refused this key: make a new one at platform.openai.com → API keys" };
    if (r.status === 429) return { what: "OpenAI API key", ok: false, text: "The key works, but the account has no credit or hit its limit: check billing at platform.openai.com" };
    return { what: "OpenAI API key", ok: false, text: `OpenAI answered ${r.status}: try again in a minute` };
  };
  // E21: Gemini, listing models is free.
  const gemini = async (): Promise<KeyCheck> => {
    const r = await getJson(f, "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { "x-goog-api-key": env.GEMINI_API_KEY!.trim() });
    if (r.status === 200) return { what: "Gemini API key", ok: true, text: "Works" };
    if (r.status === 400 || r.status === 401 || r.status === 403) return { what: "Gemini API key", ok: false, text: "Google refused this key: make a new one at aistudio.google.com → Get API key" };
    if (r.status === 429) return { what: "Gemini API key", ok: false, text: "The key works, but its quota is used up: check aistudio.google.com" };
    return { what: "Gemini API key", ok: false, text: `Google answered ${r.status}: try again in a minute` };
  };
  if (set("ANTHROPIC_API_KEY")) out.push(await attempt("Claude API key", claude));
  else out.push({ what: "Claude API key", ok: provider === "claude" ? false : null, text: provider === "claude" ? "Not added: your videos are written with Claude, so add a key (Set up → AI)" : "Not added (optional: edits and the frame check use Claude)" });
  if (set("OPENAI_API_KEY")) out.push(await attempt("OpenAI API key", openai));
  else if (provider === "openai") out.push({ what: "OpenAI API key", ok: false, text: "Not added: your videos are written with OpenAI, so add a key (Set up → AI)" });
  if (set("GEMINI_API_KEY")) out.push(await attempt("Gemini API key", gemini));
  else if (provider === "gemini") out.push({ what: "Gemini API key", ok: false, text: "Not added: your videos are written with Gemini, so add a key (Set up → AI)" });

  // The Google voice: listing voices is free.
  out.push(
    !set("GOOGLE_TTS_API_KEY")
      ? { what: "Google voice", ok: null, text: "Not added: videos use the free Kokoro voice" }
      : await attempt("Google voice", async () => {
          const r = await getJson(f, `https://texttospeech.googleapis.com/v1/voices?languageCode=en-IN&key=${encodeURIComponent(env.GOOGLE_TTS_API_KEY!.trim())}`);
          return r.status === 200 ? { what: "Google voice", ok: true, text: "Works" } : { what: "Google voice", ok: false, text: googleAdvice(r.status, r.body, "Cloud Text-to-Speech API") };
        }),
  );

  // E18: the cloned-voice providers. Reading the user's clone (or their voice list) is free and proves the key.
  for (const p of ["fish", "sarvam"] as const) out.push(...(await cloneCheck(p, deps, f)));

  // E43: fal.ai. A request without a prompt makes (and bills) nothing: a good key gets a "missing prompt" answer.
  if (set("FAL_KEY"))
    out.push(
      await attempt("fal.ai images", async () => {
        const res = await f("https://fal.run/fal-ai/flux-2/flash", { method: "POST", headers: { authorization: `Key ${env.FAL_KEY!.trim()}`, "content-type": "application/json" }, body: "{}", signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (res.status === 401 || res.status === 403) return { what: "fal.ai images", ok: false, text: "fal.ai refused this key: make a new one at fal.ai/dashboard/keys, and check the account's balance" };
        if (res.status === 422 || res.status === 400) return { what: "fal.ai images", ok: true, text: "Works" };
        return { what: "fal.ai images", ok: false, text: `fal.ai answered ${res.status}: try again in a minute` };
      }),
    );
  else if (deps.faceless) out.push({ what: "fal.ai images", ok: false, text: "Not added: the AI Faceless Story needs it (Set up)" });

  // Telegram: getMe proves the token; the chat ID is only checked for shape (sending a message would disturb the user).
  if (!set("TELEGRAM_BOT_TOKEN")) out.push({ what: "Telegram", ok: null, text: "Not set up (optional: approve videos on your phone)" });
  else
    out.push(
      await attempt("Telegram", async () => {
        const r = await getJson(f, `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN!.trim()}/getMe`);
        const name = (r.body as { result?: { username?: string } } | null)?.result?.username;
        if (r.status !== 200) return { what: "Telegram", ok: false, text: "Telegram refused the bot token: copy it again from @BotFather" };
        if (!set("TELEGRAM_CHAT_ID")) return { what: "Telegram", ok: false, text: `Bot @${name ?? "?"} works: now press Find my chat ID and save it` };
        return { what: "Telegram", ok: true, text: `Bot @${name ?? "?"} works` };
      }),
    );
  return out;
}

/** The job's printout: one line per key, then a summary. */
export function keyReport(checks: KeyCheck[]): string {
  const mark = (c: KeyCheck) => (c.ok === true ? "OK  " : c.ok === false ? "FIX " : "--  ");
  const bad = checks.filter((c) => c.ok === false).length;
  return [...checks.map((c) => `${mark(c)}${c.what}: ${c.text}`), bad ? `${bad} to fix` : "All set"].join("\n");
}
