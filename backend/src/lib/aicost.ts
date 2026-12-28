// E60 S60.1 (#257): one line per AI call: who, which step and model, what it cost, failed tries too. Recorded only when
// AI_COST_FILE is set (the dashboard sets it; its child processes inherit it). Never sent to customers.
import { AsyncLocalStorage } from "node:async_hooks";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

export interface CostLine {
  at: string;
  user: string;
  post?: string;
  step: string;
  model: string;
  usd: number;
  ok: boolean;
}
type Env = Record<string, string | undefined>;

const scope = new AsyncLocalStorage<{ user?: string; post?: string }>();
export const withCost = <T>(who: { user?: string; post?: string }, fn: () => T): T => scope.run({ ...scope.getStore(), ...who }, fn);

/** Who the running AI work is for. */
export const costUser = (): string | undefined => scope.getStore()?.user;

export function recordCost(call: { provider: string; model: string; label?: string; costUsd: number; ok: boolean }, env: Env = process.env, now = new Date()): void {
  const file = env.AI_COST_FILE;
  if (!file) return;
  const who = scope.getStore();
  const line: CostLine = { at: now.toISOString(), user: who?.user ?? env.SHORTS_USER_ID ?? "owner", ...(who?.post ? { post: who.post } : {}), step: call.label ?? "other", model: `${call.provider}/${call.model}`, usd: call.costUsd, ok: call.ok };
  try {
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, `${JSON.stringify(line)}\n`);
  } catch {
    /* never break the caller */
  }
}

/** The lines whose time starts with `prefix` (a day or a month, UTC). */
export function costLines(env: Env, prefix: string): CostLine[] {
  const file = env.AI_COST_FILE;
  if (!file || !existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").flatMap((l) => {
    if (!l.startsWith(`{"at":"${prefix}`)) return [];
    try {
      return [JSON.parse(l) as CostLine];
    } catch {
      return [];
    }
  });
}

export const totalUsd = (lines: CostLine[]): number => lines.reduce((a, l) => a + l.usd, 0);

/** AI_DAY_WARN_USD / AI_DAY_STOP_USD for the whole site per UTC day; unset: no limit. Throws at the stop. */
export function checkDayLimit(env: Env = process.env, now = new Date()): "ok" | "warn" {
  const stop = Number(env.AI_DAY_STOP_USD);
  const warn = Number(env.AI_DAY_WARN_USD);
  if (!(stop > 0) && !(warn > 0)) return "ok";
  const spent = totalUsd(costLines(env, now.toISOString().slice(0, 10)));
  if (stop > 0 && spent >= stop) throw new Error("We have reached today's limit. Please try again tomorrow.");
  if (warn > 0 && spent >= warn) {
    console.warn(`AI cost today ${spent.toFixed(2)} USD is over the warning (${warn})`);
    return "warn";
  }
  return "ok";
}
