// E54 S54.6 (#222): which failures are tried again by us, and what the user can do about the rest.
import type { Delivery } from "../api/types.ts";

/** A problem that passes by itself, met before anything was published: safe to send again. */
export class ShortProblem extends Error {}

/** The waits before each new try, in minutes; after the last one it has failed. */
export const RETRY_MINUTES = [2, 10, 30];

/** Runs a step that publishes nothing: a network error, a time-out or a server error there is a short problem. */
export async function beforePublish<T>(step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (e) {
    const err = e as { name?: string; code?: string; transient?: boolean; message?: string };
    if (err.transient || err.code === "RETRY" || err.name === "TimeoutError" || err.name === "TypeError" && /fetch/i.test(err.message ?? "")) throw new ShortProblem(err.message ?? "Try again later");
    throw e;
  }
}

/** The one thing the user can do about a reason. */
export function actionFor(reason: string): NonNullable<Delivery["action"]> {
  if (/signed you out|not connected|connect \w+ again/i.test(reason)) return "connect";
  if (/280 characters|4 pictures|no PDF|already posted|Make it shorter|no picture|Make it again/i.test(reason)) return "edit";
  if (/not sure/i.test(reason)) return "check";
  return "retry";
}
