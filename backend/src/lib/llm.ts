// The only module that starts `claude`: Claude Code in headless mode, using the owner's login.
// ask()  -> lean call that returns schema-valid data (no tools unless listed)
// work() -> agentic call with file tools in a working folder
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { tmpdir } from "node:os";
import { z } from "zod";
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
  spawn?: SpawnClaude;
}

export interface WorkOptions {
  cwd: string;
  allowedTools: string[];
  /** Defaults to config.models.video. */
  model?: string;
  addDirs?: string[];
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
    "--output-format", "json",
    "--json-schema", JSON.stringify(jsonSchema),
    "--model", opts.model ?? cfg().models.text,
    "--no-session-persistence",
    "--strict-mcp-config",
    "--system-prompt", opts.system ?? DEFAULT_SYSTEM,
    "--tools", tools,
  ];
  if (tools) args.push("--allowedTools", tools);

  // Runs outside the repo so this project's CLAUDE.md isn't loaded into every small call.
  const { reply, usage } = await runClaude(args, prompt, tmpdir(), opts.spawn);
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
    "--output-format", "json",
    "--model", opts.model ?? cfg().models.video,
    "--strict-mcp-config",
    "--permission-mode", "acceptEdits",
    "--allowedTools", opts.allowedTools.join(","),
  ];
  for (const dir of opts.addDirs ?? []) args.push("--add-dir", dir);
  const { reply, usage } = await runClaude(args, prompt, opts.cwd, opts.spawn);
  return { text: reply.result ?? "", usage };
}

// ---------- Process handling ----------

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

function parseReply(stdout: string): Reply | null {
  try {
    const json: unknown = JSON.parse(stdout);
    // With "verbose" on in the user's settings, the CLI prints every message; the result is last.
    return replySchema.safeParse(Array.isArray(json) ? json.at(-1) : json).data ?? null;
  } catch {
    return null;
  }
}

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
): Promise<{ reply: Reply; usage: Usage }> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const elapsed = () => Date.now() - started;
    // No shell: arguments reach claude exactly as written, with nothing to quote or inject.
    const child = spawnClaude("claude", args, { cwd, windowsHide: true });
    let out = "";
    let err = "";
    child.stdout.setEncoding("utf8").on("data", (d: string) => (out += d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => (err += d));
    child.stdin.on("error", () => {}); // claude quit before reading; "error"/"close" below reports why

    child.on("error", (e: NodeJS.ErrnoException) => {
      const message =
        e.code === "ENOENT"
          ? `Can't start \`claude\`: install Claude Code, check \`claude --version\` works, and that this folder exists: ${cwd}`
          : `Can't start \`claude\`: ${e.message}`;
      reject(new ClaudeError(message, { usd: 0, ms: elapsed() }));
    });

    child.on("close", (code) => {
      const reply = parseReply(out);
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
