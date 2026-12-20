// E21: the text steps on Google Gemini, for a user (or the site) that picks it. One generateContent call with plain
// fetch (no SDK): JSON in the step's schema (responseJsonSchema, re-checked with Zod in llm.ts), Google Search
// grounding when the step asks for web search, and the cost from the token counts and features.yml's prices.
import { z } from "zod";
import { live } from "./live.ts";
import { features, tokenPrice, webSearchUsd, type Features } from "./features.ts";

export const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models";

export interface GeminiUsage {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  cachedContentTokenCount?: number;
}

/** The cost of one reply: tokens × the model's price (thinking tokens are billed as output), plus a grounded prompt. */
export function geminiCost(model: string, usage: GeminiUsage | undefined, searches = 0, f: Features = features()): number {
  const p = tokenPrice("gemini", model, f);
  const out = (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0);
  return ((usage?.promptTokenCount ?? 0) * p.in + out * p.out) / 1_000_000 + searches * webSearchUsd("gemini", f);
}

export interface GeminiCall {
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
  candidates: z
    .array(
      z.looseObject({
        content: z.looseObject({ parts: z.array(z.looseObject({ text: z.string().optional(), thought: z.boolean().optional() })).default([]) }).optional(),
        finishReason: z.string().optional(),
        groundingMetadata: z.looseObject({ webSearchQueries: z.array(z.string()).optional() }).optional(),
      }),
    )
    .default([]),
  usageMetadata: z.looseObject({ promptTokenCount: z.number().optional(), candidatesTokenCount: z.number().optional(), thoughtsTokenCount: z.number().optional(), cachedContentTokenCount: z.number().optional() }).optional(),
  error: z.looseObject({ message: z.string().optional(), status: z.string().optional() }).optional(),
  promptFeedback: z.looseObject({ blockReason: z.string().optional() }).optional(),
});

/** The request body: system instruction, the prompt, JSON output in the step's schema, Google Search if asked. */
export function geminiBody(call: Omit<GeminiCall, "key" | "label" | "fetch">): Record<string, unknown> {
  return {
    systemInstruction: { parts: [{ text: call.system }] },
    contents: [{ role: "user", parts: [{ text: call.prompt }] }],
    generationConfig: { responseMimeType: "application/json", responseJsonSchema: call.jsonSchema },
    ...(call.web ? { tools: [{ google_search: {} }] } : {}),
  };
}

/** A JSON answer, even if Gemini wrapped it in a ``` fence. */
function parseJson(text: string): unknown {
  const t = text.trim();
  const fenced = t.startsWith("```") ? t.replace(/^```[a-z]*\s*/i, "").replace(/\s*```$/, "") : t;
  try {
    return JSON.parse(fenced);
  } catch {
    return undefined;
  }
}

/** One call: the parsed JSON (or undefined when the text isn't JSON), the raw text, cost and time. */
export async function callGemini(call: GeminiCall): Promise<{ value: unknown; text: string; usd: number; ms: number; tokensIn?: number; tokensOut?: number; cachedTokens?: number }> {
  const started = Date.now();
  live(`▸ Gemini (${call.model}): ${call.label}…`);
  const res = await (call.fetch ?? fetch)(`${GEMINI_URL}/${encodeURIComponent(call.model)}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": call.key, "content-type": "application/json" },
    body: JSON.stringify(geminiBody(call)),
  });
  const ms = Date.now() - started;
  const parsed = responseSchema.safeParse(await res.json().catch(() => ({})));
  const body = parsed.success ? parsed.data : { candidates: [], usageMetadata: undefined, error: undefined, promptFeedback: undefined };
  const first = body.candidates[0];
  const searches = first?.groundingMetadata?.webSearchQueries?.length ? 1 : 0; // Google bills per grounded prompt
  const usd = geminiCost(call.model, body.usageMetadata, searches);
  if (!res.ok || body.error?.message) {
    const why = body.error?.message ?? `HTTP ${res.status}`;
    live(`✗ Gemini stopped after ${(ms / 1000).toFixed(1)} s`);
    const hint = /API key/i.test(why) ? " (check the Gemini API key)" : res.status === 429 ? " (rate limit or quota used up on the Gemini account)" : "";
    throw Object.assign(new Error(`Gemini said: ${why}${hint}`), { usd, ms, status: res.status });
  }
  if (body.promptFeedback?.blockReason) throw Object.assign(new Error(`Gemini blocked the prompt (${body.promptFeedback.blockReason})`), { usd, ms });
  if (searches) live("🔎 Google Search");
  const text = (first?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("");
  live(`✓ Gemini done in ${(ms / 1000).toFixed(1)} s · $${usd.toFixed(2)}${searches ? " · grounded with Google Search" : ""}`);
  const value = first?.finishReason && first.finishReason !== "STOP" ? undefined : parseJson(text);
  const u = body.usageMetadata;
  const tokens = u?.promptTokenCount !== undefined ? { tokensIn: u.promptTokenCount, tokensOut: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0), cachedTokens: u.cachedContentTokenCount ?? 0 } : {};
  return { value, text, usd, ms, ...tokens };
}
