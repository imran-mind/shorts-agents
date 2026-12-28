// E60 S60.2 (#258): the owner's page: what AI really cost, an estimate, and which models customers are offered.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { OwnerAi } from "../api/types.ts";
import { costLines, totalUsd } from "./aicost.ts";
import { appModels } from "./appmodels.ts";
import type { Features } from "./features.ts";

type Env = Record<string, string | undefined>;
interface Offs {
  off: string[];
  changes: OwnerAi["changes"];
}
const file = (dir: string) => join(dir, "models-off.json");
export const modelsOff = (dir: string): Offs => (existsSync(file(dir)) ? (JSON.parse(readFileSync(file(dir), "utf8")) as Offs) : { off: [], changes: [] });

export function setModel(dir: string, id: string, on: boolean, by: string, at = new Date()): void {
  const was = modelsOff(dir);
  const off = [...was.off.filter((x) => x !== id), ...(on ? [] : [id])];
  writeFileSync(file(dir), JSON.stringify({ off, changes: [{ id, on, by, at: at.toISOString() }, ...was.changes].slice(0, 100) }));
}

export const STOPS = ["all", "youtube", "instagram", "linkedin", "x"];
const stopFile = (dir: string) => join(dir, "posting-stop.json");
/** E61: what may not be posted now. Read on every send, so a change works within a minute. */
export const postingStopped = (dir: string): string[] => (existsSync(stopFile(dir)) ? (JSON.parse(readFileSync(stopFile(dir), "utf8")) as string[]) : []);
export function setPostingStop(dir: string, what: string, stop: boolean): void {
  writeFileSync(stopFile(dir), JSON.stringify([...postingStopped(dir).filter((x) => x !== what), ...(stop ? [what] : [])]));
}

/** An estimate, not a measure: a post is taken as 2000 tokens in and 1000 out, a video as 5 posts' worth. */
const postUsd = (price?: { in: number; out: number }) => (price ? (2000 * price.in + 1000 * price.out) / 1_000_000 : 0);

export function ownerAi(f: Features, env: Env, dir: string, now = new Date()): OwnerAi {
  const all = appModels(f, env, { writer: "", voice: "" }, { code: "en", name: "English" });
  const { off, changes } = modelsOff(dir);
  const price = (id: string) => {
    const [p, m] = id.split(/\/(.*)/) as [string, string];
    return f.ai.writer.providers[p]?.models[m]?.price;
  };
  return {
    quick: (["fast", "balanced", "best"] as const).map((k) => {
      const post = postUsd(price(all.quick[k].writer));
      return { name: k, writer: all.quick[k].writer, voice: all.quick[k].voice, image: "drawn on our server", video: "Remotion", postUsd: post, videoUsd: post * 5, month: post * 30 + post * 5 * 10 };
    }),
    monthUsd: totalUsd(costLines(env, now.toISOString().slice(0, 7))),
    todayUsd: totalUsd(costLines(env, now.toISOString().slice(0, 10))),
    models: [...all.writers, ...all.voices].map((m) => ({ ...m, on: !off.includes(m.id) })),
    changes,
    stopped: postingStopped(dir),
  };
}
