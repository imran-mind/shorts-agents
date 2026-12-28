// E59 S59.1 (#251): the plan is config: APP_PLAN='{"name":"…","price":"$…","renews":"24 January"}'. Unset (the default,
// until Imran decides name and price) or not whole: no plan is shown.
import { z } from "zod";

const schema = z.strictObject({ name: z.string().min(1).max(40), price: z.string().min(1).max(20), renews: z.string().min(1).max(40) });

export function planOf(env: Record<string, string | undefined>): z.infer<typeof schema> | null {
  try {
    return schema.parse(JSON.parse(env.APP_PLAN ?? ""));
  } catch {
    return null;
  }
}
