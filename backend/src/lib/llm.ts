// The only module that starts `claude`: Claude Code in headless mode, using the owner's login.
// ask()  -> lean call that returns schema-valid data (no tools unless listed)
// work() -> agentic call with file tools in a working folder
// Both stream Claude's events (stream-json), so every tool call shows in Live logs as it happens (lib/live.ts).
import { AsyncLocalStorage } from "node:async_hooks";
import { checkDayLimit } from "./aicost.ts";
import { trackEvent } from "./events.ts";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { basename } from "node:path";
import { tmpdir } from "node:os";
import { z } from "zod";
import { live } from "./live.ts";
import { callOpenAI } from "./openai.ts";
import { callGemini } from "./gemini.ts";
import { features, pick, type WriterProvider } from "./features.ts";
import type { Config, Provider } from "./schemas.ts";
import { cfg } from "./store.ts";
import { noteLlm } from "./timings.ts";

export type SpawnClaude = (
  command: string,
  args: string[],
  options: { cwd: string; windowsHide: boolean; env?: NodeJS.ProcessEnv },
) => ChildProcessWithoutNullStreams;

export interface Usage {
  usd: number;
  ms: number;
  /** Who was paid (E16); left out for Claude. */
  provider?: Provider;
  /** E23: the model that answered (shown next to the step's cost). */
  model?: string;
  /** E23: another AI answered because the chosen one failed. */
  fallback?: boolean;
  /** S41.1: tokens read (cached ones included), written, and read from the prompt cache. */
  tokensIn?: number;
  tokensOut?: number;
  cachedTokens?: number;
}

/** A failed call can still cost money, so the error carries its usage. */
export class ClaudeError extends Error {
  override name = "ClaudeError";
  readonly usage: Usage;
  /** E23: a rate limit, an overloaded or failing server, or a network error: worth trying again or on another AI. */
  readonly transient: boolean;
  constructor(message: string, usage: Usage, transient = false) {
    super(message);
    this.usage = usage;
    this.transient = transient;
  }
}

/** E23: an error a later try (or another AI) may not hit: rate limits, overload, 5xx, timeouts, network drops. */
export function isTransient(status: number | undefined, message: string): boolean {
  if (status !== undefined && (status === 408 || status === 429 || status >= 500)) return true;
  return /\b(429|500|502|503|504|529)\b|overloaded|rate.?limit|timed? ?out|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|fetch failed|socket hang up|temporarily unavailable/i.test(message);
}

/** E23: waits between tries of one AI (ms); tests set it to zeros. */
let retryWaits = [2000, 6000];
export function setRetryWaits(ms: number[]): void {
  retryWaits = ms;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * E23: the AI this video was made with (Create → "Write with"), pinned on the run. pipeline.ts sets it around each
 * step, so every text step of that video, and its later edits, use it instead of the profile's choice.
 */
let pinnedGlobal: { provider: Provider; model: string } | undefined;
export function pinWriter(w: { provider: Provider; model: string } | undefined): void {
  pinnedGlobal = w;
}
/** S41.3: the writer pinned for the code running now (one step of several running at once), else the global pin. */
const writerScope = new AsyncLocalStorage<{ w: { provider: Provider; model: string } | undefined }>();
/** Runs `fn` with this writer pinned for it and everything it starts (its own early work too), beside other steps. */
export function withWriter<T>(w: { provider: Provider; model: string } | undefined, fn: () => Promise<T>): Promise<T> {
  return writerScope.run({ w }, fn);
}
const pinnedNow = () => {
  const scoped = writerScope.getStore();
  return scoped ? scoped.w : pinnedGlobal;
};

export interface AskOptions {
  /** Short role prompt; replaces Claude Code's own system prompt. */
  system?: string;
  /** Defaults to config.models.text. */
  model?: string;
  /** Built-in tools this call may use, e.g. ["WebSearch", "WebFetch"]. Default: none. */
  tools?: string[];
  /** What the call is for, shown in Live logs: "writing the script". Default "thinking". */
  label?: string;
  spawn?: SpawnClaude;
  /** E16: the keys this call runs with (default process.env: a job's env is its user's). */
  env?: NodeJS.ProcessEnv;
  /** E16: which AI (default the profile's llm setting). */
  llm?: Pick<Config["llm"], "provider" | "openaiModel"> & { geminiModel?: string };
  fetch?: typeof fetch;
  /** E23: false = no other AI when this one fails (Check my keys, comparisons). Default: features.yml's fallback list. */
  fallback?: boolean;
  /**
   * E36 (S36.1): absolute paths of files Claude reads for this call (a LinkedIn profile PDF). Always Claude (its Read
   * tool reads PDFs), with Read allowed for exactly these files and nothing else.
   */
  readFiles?: string[];
}

export interface WorkOptions {
  cwd: string;
  allowedTools: string[];
  /** E17: rules that win over allowedTools (e.g. other episodes' files: episodefiles.jobTools). */
  disallowedTools?: string[];
  /** Defaults to config.models.video. */
  model?: string;
  addDirs?: string[];
  /** What the call is for, shown in Live logs. */
  label?: string;
  spawn?: SpawnClaude;
  env?: NodeJS.ProcessEnv;
}

/**
 * On the owner's own computer (`npm run dashboard` sets SHORTS_LOCAL=1), Claude runs on this computer's Claude login,
 * never an API key. Never in the deployed image (NODE_ENV=production), even if SHORTS_LOCAL were set there: the hosted
 * site always uses each user's own keys.
 */
export function claudeLoginHere(env: NodeJS.ProcessEnv): boolean {
  return env.SHORTS_LOCAL === "1" && env.NODE_ENV !== "production";
}

/** The env var each writer's key is in (E21: features.yml's apiKeyEnv, else the usual name). */
export function keyName(provider: Provider): string {
  const fallback = provider === "openai" ? "OPENAI_API_KEY" : provider === "gemini" ? "GEMINI_API_KEY" : "ANTHROPIC_API_KEY";
  return features().ai.writer.providers[provider]?.apiKeyEnv ?? fallback;
}
const NAMES: Record<Provider, string> = { claude: "Claude", openai: "OpenAI", gemini: "Gemini" };

/**
 * E16: on the hosted site every user (SHORTS_OWN_KEYS=1) runs only on their own key, never the machine's Claude login.
 * E21: with the site's keys (SHORTS_KEYS=platform) a missing key is the owner's to add, so the message says so.
 */
export function needKey(env: NodeJS.ProcessEnv, provider: Provider): string | null {
  const name = keyName(provider);
  if (env[name]?.trim()) return null;
  if (provider === "claude" && (env.SHORTS_OWN_KEYS !== "1" || claudeLoginHere(env))) return null; // login off, or local: this computer's login
  if (env.SHORTS_KEYS === "platform") return `The site's ${NAMES[provider]} key isn't set up yet: the site owner needs to add ${name}`;
  return `Add your ${NAMES[provider]} API key in Set up`;
}

const DEFAULT_SYSTEM = "You are a sharp short-form video strategist. Be concrete.";

export async function ask<T>(
  prompt: string,
  schema: z.ZodType<T>,
  opts: AskOptions = {},
): Promise<{ data: T; usage: Usage }> {
  const { $schema: _, ...jsonSchema } = z.toJSONSchema(schema);
  const env = opts.env ?? process.env;
  checkDayLimit(env); // E60: the owner's daily stop
  const llm = opts.llm ?? cfg().llm;
  // E21: the provider and model come through the feature config: a turned-off one is never called (its default is).
  // E23: a video's own choice (pinWriter) wins over the profile's.
  const pinned = pinnedNow();
  const provider = pinned?.provider ?? llm.provider;
  const saved = pinned
    ? pinned.provider === "claude" ? (opts.model ?? pinned.model) : pinned.model
    : llm.provider === "openai" ? llm.openaiModel : llm.provider === "gemini" ? llm.geminiModel : (opts.model ?? cfg().models.text);
  if (opts.readFiles?.length) {
    const claude = pick("writer", "claude", opts.model ?? cfg().models.text);
    if (claude.provider !== "claude") throw new ClaudeError("Reading files needs Claude, and Claude is turned off in features.yml", { usd: 0, ms: 0 });
    const r = await askWith("claude", claude.model, prompt, schema, jsonSchema, env, opts);
    trackEvent("LlmCall", { provider: "claude", model: claude.model, label: opts.label, durationMs: r.usage.ms, costUsd: r.usage.usd, ok: true, fallback: false });
    return r;
  }
  const first = pick("writer", provider, saved);
  const chain = opts.fallback === false ? [first] : writerChain(first, env, (p) => (p === llm.provider ? saved : savedModelOf(llm, p)));
  const spent: Usage = { usd: 0, ms: 0 };
  for (const [i, w] of chain.entries()) {
    try {
      const r = await askWith(w.provider as WriterProvider, w.model, prompt, schema, jsonSchema, env, opts);
      trackEvent("LlmCall", { provider: w.provider, model: w.model, label: opts.label, durationMs: r.usage.ms, costUsd: r.usage.usd, ok: true, fallback: i > 0 });
      return { data: r.data, usage: { ...r.usage, usd: r.usage.usd + spent.usd, ms: r.usage.ms + spent.ms, ...(i > 0 ? { fallback: true } : {}) } };
    } catch (e) {
      if (!(e instanceof ClaudeError)) throw e;
      trackEvent("LlmCall", { provider: w.provider, model: w.model, label: opts.label, durationMs: e.usage.ms, costUsd: e.usage.usd, ok: false, fallback: i > 0 });
      spent.usd += e.usage.usd;
      spent.ms += e.usage.ms;
      const next = chain[i + 1];
      if (!next || !e.transient) throw new ClaudeError(e.message, { ...e.usage, usd: spent.usd, ms: spent.ms }, e.transient);
      live(`↪ ${NAMES[w.provider as Provider]} failed (${e.message.split("\n")[0]!.slice(0, 120)}); trying ${NAMES[next.provider as Provider]} (${next.model})`);
    }
  }
  throw new ClaudeError("no AI to ask", spent);
}

function savedModelOf(llm: NonNullable<AskOptions["llm"]>, p: string): string | undefined {
  return p === "openai" ? llm.openaiModel : p === "gemini" ? llm.geminiModel : p === "claude" ? cfg().models.text : undefined;
}

/**
 * E23: who to ask, in order: the chosen AI, then features.yml's `ai.writer.fallback` providers that are enabled and
 * have a key here (each on the user's model for it, else its default). Never the same provider twice.
 */
export function writerChain(
  first: { provider: string; model: string },
  env: NodeJS.ProcessEnv,
  modelOf: (provider: string) => string | undefined = () => undefined,
): { provider: string; model: string }[] {
  const f = features();
  const out = [first];
  for (const p of f.ai.writer.fallback) {
    if (out.some((w) => w.provider === p) || !f.ai.writer.providers[p]?.enabled || needKey(env, p)) continue;
    out.push(pick("writer", p, modelOf(p)));
  }
  return out;
}

/** One AI, with retries (E23): a transient failure is tried again after a short wait; anything else stops at once. */
async function askWith<T>(
  provider: WriterProvider,
  model: string,
  prompt: string,
  schema: z.ZodType<T>,
  jsonSchema: Record<string, unknown>,
  env: NodeJS.ProcessEnv,
  opts: AskOptions,
): Promise<{ data: T; usage: Usage }> {
  const spent: Usage = { usd: 0, ms: 0 };
  for (let attempt = 0; ; attempt++) {
    try {
      const r = provider === "claude" ? await askClaude(model, prompt, schema, jsonSchema, env, opts) : await askApi(provider, prompt, schema, jsonSchema, model, env, opts);
      noteLlm(opts.label, { ...r.usage, provider, model }); // S41.1
      return { data: r.data, usage: { ...r.usage, usd: r.usage.usd + spent.usd, ms: r.usage.ms + spent.ms, model } };
    } catch (e) {
      if (!(e instanceof ClaudeError)) throw e;
      // #22: every failed attempt (a retry or a fallback follows, or the step fails).
      trackEvent("LlmCall", { provider, model, label: opts.label, durationMs: e.usage.ms, costUsd: e.usage.usd, ok: false, fallback: false });
      noteLlm(opts.label, { ...e.usage, provider, model }, false);
      spent.usd += e.usage.usd;
      spent.ms += e.usage.ms;
      const wait = retryWaits[attempt];
      const usage = { ...e.usage, usd: spent.usd, ms: spent.ms, model };
      if (!e.transient || wait === undefined) throw new ClaudeError(e.message, usage, e.transient);
      live(`⟳ ${NAMES[provider]} busy (${e.message.split("\n")[0]!.slice(0, 120)}); trying again in ${Math.round(wait / 1000)} s`);
      await sleep(wait);
    }
  }
}

async function askClaude<T>(
  model: string,
  prompt: string,
  schema: z.ZodType<T>,
  jsonSchema: Record<string, unknown>,
  env: NodeJS.ProcessEnv,
  opts: AskOptions,
): Promise<{ data: T; usage: Usage }> {
  const missing = needKey(env, "claude");
  if (missing) throw new ClaudeError(missing, { usd: 0, ms: 0 });
  const files = opts.readFiles ?? [];
  const tools = [...(opts.tools ?? []), ...(files.length ? ["Read"] : [])].join(",");
  // Path-scoped: "Read(//abs/path)" allows that one file; a bare "Read" would reach any file (backend/.env too).
  const allow = [...(opts.tools ?? []), ...files.map((f) => `Read(/${f.startsWith("/") ? f : `/${f}`})`)].join(",");
  const args = [
    "-p",
    ...STREAM,
    "--json-schema", JSON.stringify(jsonSchema),
    "--model", model,
    "--no-session-persistence",
    "--strict-mcp-config",
    "--system-prompt", opts.system ?? DEFAULT_SYSTEM,
    "--tools", tools,
  ];
  if (allow) args.push("--allowedTools", allow);

  // Runs outside the repo so this project's CLAUDE.md isn't loaded into every small call.
  let got: Awaited<ReturnType<typeof runClaude>>;
  try {
    got = await runClaude(args, prompt, tmpdir(), opts.spawn, opts.label, opts.env);
  } catch (e) {
    if (e instanceof ClaudeError) throw new ClaudeError(e.message, e.usage, isTransient(undefined, e.message));
    throw e;
  }
  const { reply, usage } = got;
  const parsed = schema.safeParse(reply.structured_output);
  if (!parsed.success) {
    const got = JSON.stringify(reply.structured_output) ?? reply.result ?? "nothing";
    throw new ClaudeError(
      `Claude's answer doesn't match the schema: check the prompt and its schema agree.\n` +
        `${z.prettifyError(parsed.error)}\nGot: ${got.slice(0, 500)}`,
      usage,
    );
  }
  return { data: parsed.data, usage };
}

export async function work(prompt: string, opts: WorkOptions): Promise<{ text: string; usage: Usage }> {
  if (opts.allowedTools.length === 0) throw new Error("work() needs an explicit allowedTools list");
  const missing = needKey(opts.env ?? process.env, "claude");
  if (missing) throw new ClaudeError(`${missing}: video edits and the frame check always use Claude`, { usd: 0, ms: 0 });
  checkDayLimit(opts.env ?? process.env);
  const model = pick("video", "claude", opts.model ?? cfg().models.video).model;
  const args = [
    "-p",
    ...STREAM,
    "--model", model, // E21: an enabled video model only
    "--strict-mcp-config",
    // E17: no acceptEdits: only the edits allowedTools names (path-scoped) can be made; everything else is refused.
    "--allowedTools", opts.allowedTools.join(","),
    ...(opts.disallowedTools?.length ? ["--disallowedTools", opts.disallowedTools.join(",")] : []),
  ];
  for (const dir of opts.addDirs ?? []) args.push("--add-dir", dir);
  try {
    const { reply, usage } = await runClaude(args, prompt, opts.cwd, opts.spawn, opts.label, opts.env);
    trackEvent("LlmCall", { provider: "claude", model, label: opts.label, durationMs: usage.ms, costUsd: usage.usd, ok: true, fallback: false });
    noteLlm(opts.label, { ...usage, model }); // S41.1
    return { text: reply.result ?? "", usage: { ...usage, model } };
  } catch (e) {
    if (e instanceof ClaudeError) trackEvent("LlmCall", { provider: "claude", model, label: opts.label, durationMs: e.usage.ms, costUsd: e.usage.usd, ok: false, fallback: false });
    if (e instanceof ClaudeError) noteLlm(opts.label, { ...e.usage, model }, false);
    throw e;
  }
}

/** The text step on OpenAI or (E21) Gemini: JSON in the step's schema, web search when the step lists WebSearch; one retry on a bad answer. */
async function askApi<T>(
  provider: Exclude<WriterProvider, "claude">,
  prompt: string,
  schema: z.ZodType<T>,
  jsonSchema: Record<string, unknown>,
  model: string,
  env: NodeJS.ProcessEnv,
  opts: AskOptions,
): Promise<{ data: T; usage: Usage }> {
  const missing = needKey(env, provider);
  if (missing) throw new ClaudeError(missing, { usd: 0, ms: 0, provider });
  const usage: Usage = { usd: 0, ms: 0, provider };
  const call = provider === "gemini" ? callGemini : callOpenAI;
  const web = (opts.tools ?? []).some((t) => t === "WebSearch" || t === "WebFetch");
  let problem = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const again = problem ? `

Your last answer didn't match the JSON schema (${problem}). Answer again, exactly in the schema.` : "";
    let r: Awaited<ReturnType<typeof callOpenAI>>;
    try {
      r = await call({ prompt: prompt + again, system: opts.system ?? DEFAULT_SYSTEM, jsonSchema, model, web, key: env[keyName(provider)]!.trim(), label: opts.label ?? "thinking", fetch: opts.fetch });
    } catch (e) {
      const cost = e as { usd?: number; ms?: number; status?: number };
      const msg = e instanceof Error ? e.message : String(e);
      throw new ClaudeError(msg, { usd: usage.usd + (cost.usd ?? 0), ms: usage.ms + (cost.ms ?? 0), provider }, isTransient(cost.status, msg));
    }
    usage.usd += r.usd;
    usage.ms += r.ms;
    if (r.tokensIn !== undefined) {
      usage.tokensIn = (usage.tokensIn ?? 0) + r.tokensIn;
      usage.tokensOut = (usage.tokensOut ?? 0) + (r.tokensOut ?? 0);
      usage.cachedTokens = (usage.cachedTokens ?? 0) + (r.cachedTokens ?? 0);
    }
    const parsed = schema.safeParse(r.value);
    if (parsed.success) return { data: parsed.data, usage };
    problem = r.value === undefined ? "not JSON" : z.prettifyError(parsed.error).slice(0, 400);
    if (attempt === 1) throw new ClaudeError(`${NAMES[provider]}'s answer doesn't match the schema: ${problem}
Got: ${r.text.slice(0, 500)}`, usage);
  }
  throw new ClaudeError("unreachable", usage);
}

// ---------- Process handling ----------

/** One JSON event per line as it happens; the last one is the result (the same fields as --output-format json). */
const STREAM = ["--output-format", "stream-json", "--verbose"];

const replySchema = z.looseObject({
  type: z.literal("result"),
  subtype: z.string().optional(),
  is_error: z.boolean(),
  result: z.string().optional(),
  structured_output: z.unknown().optional(),
  total_cost_usd: z.number().default(0),
  duration_ms: z.number().optional(),
  usage: z.looseObject({ input_tokens: z.number().optional(), output_tokens: z.number().optional(), cache_read_input_tokens: z.number().optional(), cache_creation_input_tokens: z.number().optional() }).optional(),
});
type Reply = z.infer<typeof replySchema>;

/** S41.1: Claude's token counts (input counts the cached and cache-written tokens too). */
export function claudeTokens(u: Reply["usage"]): Pick<Usage, "tokensIn" | "tokensOut" | "cachedTokens"> {
  if (!u || u.input_tokens === undefined) return {};
  const cached = u.cache_read_input_tokens ?? 0;
  return { tokensIn: u.input_tokens + cached + (u.cache_creation_input_tokens ?? 0), tokensOut: u.output_tokens ?? 0, cachedTokens: cached };
}

/** The result event: the last line of stream-json, or (older output) one JSON object or an array ending in it. */
export function parseReply(stdout: string): Reply | null {
  const whole = parseJson(stdout.trim());
  if (whole !== undefined) return replySchema.safeParse(Array.isArray(whole) ? whole.at(-1) : whole).data ?? null;
  const lines = stdout.split("\n").map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const r = replySchema.safeParse(parseJson(lines[i]!));
    if (r.success) return r.data;
  }
  return null;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// ---------- Live lines ----------

const clip = (s: string, n = 110) => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};
const str = (v: unknown) => (typeof v === "string" ? v : "");
const shortUrl = (u: string) => clip(u.replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, ""), 90);
const fileOf = (input: Record<string, unknown>) => basename(str(input.file_path) || str(input.path) || str(input.notebook_path)) || "a file";

/** One Live logs line for a tool Claude calls; null for bookkeeping tools nobody needs to see. */
export function describeTool(name: string, input: Record<string, unknown> = {}): string | null {
  switch (name) {
    case "StructuredOutput": case "TodoWrite": return null;
    case "WebSearch": return `🔎 web search "${clip(str(input.query), 90)}"`;
    case "WebFetch": return `📄 reading ${shortUrl(str(input.url))}`;
    case "Read": return `📖 reading ${fileOf(input)}`;
    case "Edit": case "Write": case "MultiEdit": case "NotebookEdit": return `✎ editing ${fileOf(input)}`;
    case "Bash": return `$ ${clip(str(input.command).split("\n")[0] ?? "")}`;
    case "Glob": case "Grep": return `🔍 looking for ${clip(str(input.pattern), 80)}`;
  }
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
  return mcp ? `🧩 ${mcp[1]}: ${mcp[2]}` : `⚙ ${name}`;
}

/** Turns stream-json events into Live logs lines as they come; counts tool calls for the closing line. */
export function eventLines(): { feed(event: unknown): string[]; tools(): number } {
  const names = new Map<string, string>(); // tool_use id → name, for error results
  let tools = 0;
  return {
    tools: () => tools,
    feed(event) {
      const e = event as { type?: string; message?: { content?: unknown } };
      const content = Array.isArray(e.message?.content) ? (e.message.content as Record<string, unknown>[]) : [];
      const out: string[] = [];
      for (const c of content) {
        if (e.type === "assistant" && c.type === "tool_use") {
          const name = str(c.name);
          names.set(str(c.id), name);
          const line = describeTool(name, (c.input ?? {}) as Record<string, unknown>);
          if (line) (tools++, out.push(line));
        } else if (e.type === "user" && c.type === "tool_result" && c.is_error) {
          const text = typeof c.content === "string" ? c.content : JSON.stringify(c.content ?? "");
          out.push(`✗ ${names.get(str(c.tool_use_id)) ?? "tool"} failed: ${clip(text, 100)}`);
        }
      }
      return out;
    },
  };
}

const secs = (ms: number) => (ms < 10_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`);
const HEARTBEAT_MS = 15_000;

const SIGNED_OUT = /not logged in|please run \/login|invalid api key|oauth token|authentication_error/i;

function explain(text: string, otherwise: string): string {
  const detail = text.trim().slice(0, 500) || "(no output)";
  return SIGNED_OUT.test(text)
    ? `Claude Code isn't signed in: run \`claude\`, type /login, then retry. Claude said: ${detail}`
    : `${otherwise}: ${detail}`;
}

/** AGENT_DEBUG=1: one stderr line per Claude call, as it happens. */
export function debugLine(args: string[], usage: Usage): string {
  const i = args.indexOf("--model");
  const model = i >= 0 ? (args[i + 1] ?? "?") : "default";
  const kind = args.includes("--json-schema") ? "ask" : "work";
  return `[claude] ${kind} ${model}: $${usage.usd.toFixed(4)} in ${(usage.ms / 1000).toFixed(1)}s`;
}
function debugCost(args: string[], usage: Usage): void {
  if (process.env.AGENT_DEBUG === "1") console.error(debugLine(args, usage));
}

/** What `claude` may see of the environment (E17): the system basics, proxies, and the Claude key or login only. */
const CLAUDE_ENV = /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|SYSTEMDRIVE|PROGRAMFILES|PROGRAMFILES\(X86\)|PROGRAMDATA|COMMONPROGRAMFILES|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|TEMP|TMP|TMPDIR|USER|USERNAME|LOGNAME|SHELL|LANG|LC_[A-Z]+|TERM|TZ|XDG_[A-Z_]+|HTTPS?_PROXY|NO_PROXY|SSL_CERT_FILE|SSL_CERT_DIR|NODE_EXTRA_CA_CERTS|ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|CLAUDE_CODE_OAUTH_TOKEN|CLAUDE_CONFIG_DIR|CLAUDE_CODE_GIT_BASH_PATH)$/i;

/**
 * Only the allowed names: SECRETS_KEY, MONGODB_URI, SMTP_*, other keys and the app's settings never reach Claude.
 * Locally (`claudeLoginHere`) the API key is left out too, so `claude` uses this computer's Claude login.
 */
export function claudeEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out = Object.fromEntries(Object.entries(env).filter(([k, v]) => v !== undefined && CLAUDE_ENV.test(k)));
  if (claudeLoginHere(env)) delete out.ANTHROPIC_API_KEY;
  return out;
}

function runClaude(
  args: string[],
  prompt: string,
  cwd: string,
  spawnClaude: SpawnClaude = spawn,
  label = "thinking",
  env?: NodeJS.ProcessEnv,
): Promise<{ reply: Reply; usage: Usage }> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const elapsed = () => Date.now() - started;
    const model = args[args.indexOf("--model") + 1] ?? "claude";
    live(`▸ Claude (${model}): ${label}…`);
    // Quiet for a while (Claude is thinking): say so, so Live logs never looks stuck.
    let lastEvent = Date.now();
    const beat = setInterval(() => {
      if (Date.now() - lastEvent >= HEARTBEAT_MS) (live(`… still working (${secs(elapsed())})`), (lastEvent = Date.now()));
    }, 1000);
    beat.unref();
    // No shell: arguments reach claude exactly as written, with nothing to quote or inject.
    const child = spawnClaude("claude", args, { cwd, windowsHide: true, env: claudeEnv(env ?? process.env) });
    let out = "";
    let err = "";
    let partial = "";
    const events = eventLines();
    child.stdout.setEncoding("utf8").on("data", (d: string) => {
      out += d;
      const lines = (partial + d).split("\n");
      partial = lines.pop() ?? "";
      for (const line of lines) {
        const event = parseJson(line.trim());
        if (event === undefined) continue;
        lastEvent = Date.now();
        for (const l of events.feed(event)) live(l);
      }
    });
    child.stderr.setEncoding("utf8").on("data", (d: string) => (err += d));
    child.stdin.on("error", () => {}); // claude quit before reading; "error"/"close" below reports why

    child.on("error", (e: NodeJS.ErrnoException) => {
      clearInterval(beat);
      const message =
        e.code === "ENOENT"
          ? `Can't start \`claude\`: install Claude Code, check \`claude --version\` works, and that this folder exists: ${cwd}`
          : `Can't start \`claude\`: ${e.message}`;
      reject(new ClaudeError(message, { usd: 0, ms: elapsed() }));
    });

    child.on("close", (code) => {
      clearInterval(beat);
      const reply = parseReply(out);
      const n = events.tools();
      const toolNote = n ? ` · ${n} tool use${n === 1 ? "" : "s"}` : "";
      if (!reply || reply.is_error) live(`✗ Claude stopped after ${secs(elapsed())}${toolNote}`);
      else live(`✓ Claude done in ${secs(reply.duration_ms ?? elapsed())} · $${reply.total_cost_usd.toFixed(2)}${toolNote}`);
      if (!reply) {
        const message = explain(err.trim() || out, `Claude exited with code ${code} and no valid JSON result`);
        return reject(new ClaudeError(message, { usd: 0, ms: elapsed() }));
      }
      const usage = { usd: reply.total_cost_usd, ms: reply.duration_ms ?? elapsed(), ...claudeTokens(reply.usage) };
      debugCost(args, usage);
      if (reply.is_error) {
        const message = explain(reply.result || reply.subtype || err, "Claude reported an error");
        return reject(new ClaudeError(message, usage));
      }
      resolve({ reply, usage });
    });

    child.stdin.end(prompt);
  });
}
