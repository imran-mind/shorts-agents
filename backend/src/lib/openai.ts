// E16: the text steps on OpenAI, for a user who picks it. One Responses API call with plain fetch (no SDK): the reply
// must match the step's JSON schema (re-checked with Zod, one retry), web search when the step asks for it, and the
// cost worked out from the token counts. The OPENAI_API_KEY comes from the user's own keys (Profile → Connections).
import { z } from "zod";
import { live } from "./live.ts";

export const OPENAI_URL = "https://api.openai.com/v1/responses";

/** USD per 1M tokens [input, output]; a model not listed is costed like gpt-5.4-mini. Edit when OpenAI's prices change. */
export const OPENAI_PRICES: Record<string, [number, number]> = {
  "gpt-5.4": [2.5, 15],
  "gpt-5.4-mini": [0.75, 4.5],
  "gpt-5.4-nano": [0.2, 1.25],
  "gpt-5": [1.25, 10],
  "gpt-5-mini": [0.25, 2],
  "gpt-4.1": [2, 8],
};
/** One web search call, USD. */
export const WEB_SEARCH_USD = 0.01;
/** The models the dashboard offers; any other name can be typed. */
export const OPENAI_MODELS = ["gpt-5.4-mini", "gpt-5.4", "gpt-5.4-nano"] as const;

export interface OpenAIUsage {
  input_tokens?: number;
  output_tokens?: number;
}

/** The cost of one reply: tokens × the model's price, plus web searches. */
export function openaiCost(model: string, usage: OpenAIUsage | undefined, searches = 0): number {
  const [inp, out] = OPENAI_PRICES[model] ?? OPENAI_PRICES["gpt-5.4-mini"]!;
  return ((usage?.input_tokens ?? 0) * inp + (usage?.output_tokens ?? 0) * out) / 1_000_000 + searches * WEB_SEARCH_USD;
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
  usage: z.looseObject({ input_tokens: z.number().optional(), output_tokens: z.number().optional() }).optional(),
});

/** The request body: instructions, the prompt, JSON output with the step's schema, web search if asked. */
export function openaiBody(call: Omit<OpenAICall, "key" | "label" | "fetch">): Record<string, unknown> {
  return {
    model: call.model,
    instructions: call.system,
    input: call.prompt,
    text: { format: { type: "json_schema", name: "answer", schema: call.jsonSchema, strict: false } },
    ...(call.web ? { tools: [{ type: "web_search" }] } : {}),
    store: false,
  };
}

/** One call: the parsed JSON (or undefined when the text isn't JSON), the raw text, cost and time. */
export async function callOpenAI(call: OpenAICall): Promise<{ value: unknown; text: string; usd: number; ms: number }> {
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
    const hint = res.status === 401 ? " (check your OpenAI API key in Profile → Connections)" : res.status === 429 ? " (rate limit or no credit left on your OpenAI account)" : "";
    throw Object.assign(new Error(`OpenAI said: ${why}${hint}`), { usd, ms });
  }
  for (let i = 0; i < searches; i++) live("🔎 web search");
  const text = body.output.flatMap((o) => (o.type === "message" ? (o.content ?? []) : [])).filter((c) => c.type === "output_text").map((c) => c.text ?? "").join("");
  live(`✓ OpenAI done in ${(ms / 1000).toFixed(1)} s · $${usd.toFixed(2)}${searches ? ` · ${searches} web search${searches === 1 ? "" : "es"}` : ""}`);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    value = undefined;
  }
  if (body.status === "incomplete") value = undefined;
  return { value, text, usd, ms };
}
