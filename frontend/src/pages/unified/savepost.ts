// E51: every change to a draft goes through here, one at a time for a post, each on top of the one before (leaving a
// box and pressing a button happen together, and quick ticks must all count).
import type { AppPost } from "@contract";
import { post } from "../../api/client.ts";

const saving = new Map<string, Promise<AppPost | null>>();

export function savePost(p: AppPost, change: (now: AppPost) => object, onSaved: (p: AppPost) => void): Promise<AppPost> {
  const run = (saving.get(p.id) ?? Promise.resolve(null)).then(async (last) => {
    const base = last && last.version > p.version ? last : p;
    const saved = await post<AppPost>("/api/app/posts/update", { id: p.id, version: base.version, ...change(base) });
    onSaved(saved);
    return saved;
  });
  saving.set(p.id, run.catch(() => null));
  return run;
}
