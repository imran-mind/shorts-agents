// The only module that starts `claude`: Claude Code in headless mode, using the owner's login.
// ask()  -> lean call that returns schema-valid data (no tools unless listed)
// work() -> agentic call with file tools in a working folder
// Both stream Claude's events (stream-json), so every tool call shows in Live logs as it happens (lib/live.ts).
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { basename } from "node:path";
import { tmpdir } from "node:os";
import { z } from "zod";
import { live } from "./live.ts";
import { cfg } from "./store.ts";

export type SpawnClaude = (
  command: string,
  args: string[],
  options: { cwd: string; windowsHide: boolean },
) => ChildProcessWithoutNullStreams;

export interface Usage {
  usd: number;
  ms: number;
}

/** A failed call can still cost money, so the error carries its usage. */
export class ClaudeError extends Error {
  override name = "ClaudeError";
  readonly usage: Usage;
  constructor(message: string, usage: Usage) {
    super(message);
    this.usage = usage;
  }
}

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
}

export interface WorkOptions {
  cwd: string;
  allowedTools: string[];
  /** Defaults to config.models.video. */
  model?: string;
  addDirs?: string[];
  /** What the call is for, shown in Live logs. */
  label?: string;
  spawn?: SpawnClaude;
}

const DEFAULT_SYSTEM = "You are a sharp short-form video strategist. Be concrete.";

export async function ask<T>(
  prompt: string,
  schema: z.ZodType<T>,
  opts: AskOptions = {},
): Promise<{ data: T; usage: Usage }> {
  const { $schema: _, ...jsonSchema } = z.toJSONSchema(schema);
  const tools = (opts.tools ?? []).join(",");
  const args = [
    "-p",
    ...STREAM,
    "--json-schema", JSON.stringify(jsonSchema),
    "--model", opts.model ?? cfg().models.text,
    "--no-session-persistence",
    "--strict-mcp-config",
    "--system-prompt", opts.system ?? DEFAULT_SYSTEM,
    "--tools", tools,
  ];
  if (tools) args.push("--allowedTools", tools);

  // Runs outside the repo so this project's CLAUDE.md isn't loaded into every small call.
  const { reply, usage } = await runClaude(args, prompt, tmpdir(), opts.spawn, opts.label);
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
  const args = [
    "-p",
    ...STREAM,
    "--model", opts.model ?? cfg().models.video,
    "--strict-mcp-config",
    "--permission-mode", "acceptEdits",
    "--allowedTools", opts.allowedTools.join(","),
  ];
  for (const dir of opts.addDirs ?? []) args.push("--add-dir", dir);
  const { reply, usage } = await runClaude(args, prompt, opts.cwd, opts.spawn, opts.label);
  return { text: reply.result ?? "", usage };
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
});
type Reply = z.infer<typeof replySchema>;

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

function runClaude(
  args: string[],
  prompt: string,
  cwd: string,
  spawnClaude: SpawnClaude = spawn,
  label = "thinking",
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
    const child = spawnClaude("claude", args, { cwd, windowsHide: true });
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
      const usage = { usd: reply.total_cost_usd, ms: reply.duration_ms ?? elapsed() };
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
