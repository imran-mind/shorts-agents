// E16: the text steps on OpenAI, for a user who picks it. One Responses API call with plain fetch (no SDK): the reply
// must match the step's JSON schema (re-checked with Zod, one retry), web search when the step asks for it, and the
// cost worked out from the token counts. The OPENAI_API_KEY comes from the user's own keys (Set up).
import { createHash } from "node:crypto";
import { z } from "zod";
import { live } from "./live.ts";
import { features, tokenPrice, webSearchUsd, type Features } from "./features.ts";

export const OPENAI_URL = "https://api.openai.com/v1/responses";

// E21: the models and their prices are in config/features.yml (ai.writer.providers.openai), the one registry.

export interface OpenAIUsage {
  input_tokens?: number;
  output_tokens?: number;
  input_tokens_details?: { cached_tokens?: number };
}

/** The cost of one reply: tokens × the model's price (features.yml), plus web searches. */
export function openaiCost(model: string, usage: OpenAIUsage | undefined, searches = 0, f: Features = features()): number {
  const p = tokenPrice("openai", model, f);
  return ((usage?.input_tokens ?? 0) * p.in + (usage?.output_tokens ?? 0) * p.out) / 1_000_000 + searches * webSearchUsd("openai", f);
}

export interface OpenAICall {
  prompt: string;
  system: string;
  /** The JSON schema the answer must match (from z.toJSONSchema). */
  jsonSchema: Record<string, unknown>;
  model: string;
  web: boolean;
  key: string;
  label: string;
  fetch?: typeof fetch;
}

const responseSchema = z.looseObject({
  status: z.string().optional(),
  error: z.looseObject({ message: z.string().optional() }).nullable().optional(),
  incomplete_details: z.looseObject({ reason: z.string().optional() }).nullable().optional(),
  output: z.array(z.looseObject({ type: z.string(), content: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })).optional() })).default([]),
  usage: z.looseObject({ input_tokens: z.number().optional(), output_tokens: z.number().optional(), input_tokens_details: z.looseObject({ cached_tokens: z.number().optional() }).optional() }).optional(),
});

/**
 * S41.2: OpenAI caches a prompt's repeated start (1,024 tokens or more) by itself; this key sends the calls of one
 * kind (same model and instructions) to the same cache, so more of them hit it. Holds no user data: a hash only.
 */
export const promptCacheKey = (model: string, system: string): string => `shorts-${createHash("sha256").update(`${model}\n${system}`).digest("hex").slice(0, 16)}`;

/** The request body: instructions, the prompt, JSON output with the step's schema, web search if asked. */
export function openaiBody(call: Omit<OpenAICall, "key" | "label" | "fetch">): Record<string, unknown> {
  return {
    model: call.model,
    instructions: call.system,
    input: call.prompt,
    text: { format: { type: "json_schema", name: "answer", schema: call.jsonSchema, strict: false } },
    ...(call.web ? { tools: [{ type: "web_search" }] } : {}),
    prompt_cache_key: promptCacheKey(call.model, call.system),
    store: false,
  };
}

/** One call: the parsed JSON (or undefined when the text isn't JSON), the raw text, cost and time. */
export async function callOpenAI(call: OpenAICall): Promise<{ value: unknown; text: string; usd: number; ms: number; tokensIn?: number; tokensOut?: number; cachedTokens?: number }> {
  const started = Date.now();
  live(`▸ OpenAI (${call.model}): ${call.label}…`);
  const res = await (call.fetch ?? fetch)(OPENAI_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${call.key}`, "content-type": "application/json" },
    body: JSON.stringify(openaiBody(call)),
  });
  const ms = Date.now() - started;
  const raw = (await res.json().catch(() => ({}))) as unknown;
  const parsed = responseSchema.safeParse(raw);
  const body = parsed.success ? parsed.data : { output: [], status: undefined, error: undefined, usage: undefined, incomplete_details: undefined };
  const searches = body.output.filter((o) => o.type === "web_search_call").length;
  const usd = openaiCost(call.model, body.usage, searches);
  if (!res.ok || body.error?.message) {
    const why = body.error?.message ?? `HTTP ${res.status}`;
    live(`✗ OpenAI stopped after ${(ms / 1000).toFixed(1)} s`);
    const hint = res.status === 401 ? " (check the OpenAI API key)" : res.status === 429 ? " (rate limit or no credit left on your OpenAI account)" : "";
    throw Object.assign(new Error(`OpenAI said: ${why}${hint}`), { usd, ms, status: res.status });
  }
  for (let i = 0; i < searches; i++) live("🔎 web search");
  const text = body.output.flatMap((o) => (o.type === "message" ? (o.content ?? []) : [])).filter((c) => c.type === "output_text").map((c) => c.text ?? "").join("");
  const cached = body.usage?.input_tokens_details?.cached_tokens ?? 0;
  live(`✓ OpenAI done in ${(ms / 1000).toFixed(1)} s · $${usd.toFixed(2)}${searches ? ` · ${searches} web search${searches === 1 ? "" : "es"}` : ""}${cached ? ` · ${cached} tokens from cache` : ""}`);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    value = undefined;
  }
  if (body.status === "incomplete") value = undefined;
  const u = body.usage;
  const tokens = u?.input_tokens !== undefined ? { tokensIn: u.input_tokens, tokensOut: u.output_tokens ?? 0, cachedTokens: u.input_tokens_details?.cached_tokens ?? 0 } : {};
  return { value, text, usd, ms, ...tokens };
}
