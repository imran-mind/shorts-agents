// Cover + caption agent: title, description, hashtags, tags, pinned comment and the cover line; then the cover still.
import { resolve } from "node:path";
import { ask } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import { settingsOf } from "../lib/settings.ts";
import { metaSchema, scriptSchema, savedTopicSchema, type Meta } from "../lib/schemas.ts";
import { shown } from "../lib/scriptCheck.ts";
import { ROOT, store as defaultStore, type Run, type Store } from "../lib/store.ts";
import { exec, lastJson } from "./video.ts";

export const MAX_TITLE = 60;
/** Acronyms allowed in capitals anywhere; the script's own capitalised words are allowed too. */
const ACRONYMS = new Set(["API", "APIS", "JWT", "SQL", "HTTP", "HTTPS", "CSS", "HTML", "AI", "ML", "URL", "JSON", "DNS", "CPU", "GPU", "RAM", "AWS", "CI", "CD", "UI", "UX", "ID", "OK", "JS", "TS", "SDK", "CLI", "OS", "DB", "REST", "MERN", "TCP", "IP", "SSH", "XSS", "CORS", "OAUTH", "DSA", "FAANG", "IDE"]);

/** Every rule the metadata breaks; empty when it passes. */
export function checkMeta(meta: Meta, lines: string[], guide: { keyword: string; link: string }): string[] {
  const failures: string[] = [];
  const title = meta.title.trim();
  if (!title) failures.push("title is empty");
  if (title.length >= MAX_TITLE) failures.push(`title has ${title.length} characters; it must be under ${MAX_TITLE}`);
  const scriptCaps = new Set(lines.flatMap((l) => shown(l).match(/\b[A-Z][A-Z0-9]+\b/g) ?? []));
  const caps = (title.match(/\b[A-Z][A-Z0-9]+\b/g) ?? []).filter((w) => /[A-Z]{2}/.test(w) && !ACRONYMS.has(w) && !scriptCaps.has(w));
  if (caps.length) failures.push(`title has ALL-CAPS words that aren't acronyms: ${caps.join(", ")}`);

  const descLines = meta.description.split(/\r?\n/).filter((l) => l.trim());
  if (descLines.length !== 2) failures.push(`description has ${descLines.length} lines; it must have exactly 2`);

  if (meta.hashtags.length < 3 || meta.hashtags.length > 5) failures.push(`${meta.hashtags.length} hashtags; use 3 to 5`);
  const badTags = meta.hashtags.filter((h) => !/^#[\p{L}\p{N}_]+$/u.test(h));
  if (badTags.length) failures.push(`hashtags must be # plus one word: ${badTags.join(", ")}`);
  if (!meta.hashtags.some((h) => h.toLowerCase() === "#shorts")) failures.push("hashtags must include #shorts");

  if (meta.tags.length < 8 || meta.tags.length > 12) failures.push(`${meta.tags.length} tags; use 8 to 12`);
  if (meta.tags.join(",").length > 450) failures.push("tags are too long together (YouTube allows about 500 characters)");

  if (!meta.pinnedComment.trim()) failures.push("pinned comment is empty");
  if (guide.link && !meta.pinnedComment.includes(guide.keyword))
    failures.push(`pinned comment must invite viewers to comment "${guide.keyword}" for the guide`);

  if (meta.coverLine < 0 || meta.coverLine >= lines.length - 1)
    failures.push(`coverLine ${meta.coverLine} must be a line from 0 to ${lines.length - 2} (not the last line)`);
  return failures;
}

/** Tidies what doesn't need a retry: spaces, tag case, duplicate tags. */
export function tidyMeta(meta: Meta): Meta {
  return {
    ...meta,
    title: meta.title.trim().replace(/\s+/g, " "),
    description: meta.description.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join("\n"),
    hashtags: [...new Set(meta.hashtags.map((h) => h.trim().replace(/^#?/, "#")))],
    tags: [...new Set(meta.tags.map((t) => t.trim().replace(/^#/, "").toLowerCase()).filter(Boolean))],
    pinnedComment: meta.pinnedComment.trim(),
  };
}

export interface CoverDeps {
  store: Pick<Store, "cfg" | "posted">;
  ask: typeof ask;
  exec: typeof exec;
  videoDir?: string;
}

export async function run(state: Run, deps: CoverDeps = { store: defaultStore, ask, exec }): Promise<void> {
  const cfg = deps.store.cfg();
  const videoDir = deps.videoDir ?? resolve(ROOT, cfg.video.project);
  const id = state.episode;
  if (typeof id !== "string") throw new Error("No episode in this run yet: run `step video` first");
  const script = scriptSchema.parse(state.script);
  const topic = savedTopicSchema.safeParse(state.topic);
  const guide = { keyword: cfg.reply.guideKeyword, link: cfg.reply.guideLink };
  const past = deps.store.posted.get().slice(-6).map((p) => `- ${p.title}`);

  const vars = {
    language: settingsOf(state, cfg).language,
    script_title: script.title,
    topic: topic.success ? topic.data.topic : script.title,
    twist: topic.success ? topic.data.twist : "(see the script)",
    script: script.lines.map((l, i) => `${i}: ${shown(l)}`).join("\n"),
    past_titles: past.length ? past.join("\n") : "(none yet)",
    guide_rule: guide.link
      ? ` End it by inviting viewers to comment "${guide.keyword}" to get the free guide.`
      : "",
  };

  let retry = "";
  let failures: string[] = [];
  let meta: Meta | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { data, usage } = await deps.ask(prompt("caption", { ...vars, retry }), metaSchema, { model: cfg.models.text, label: "writing the title, caption and tags" });
    state.addCost(usage.usd, usage.ms, "cover", usage.provider);
    const tidy = tidyMeta(data);
    failures = checkMeta(tidy, script.lines, guide);
    if (!failures.length) {
      meta = tidy;
      break;
    }
    state.note(`cover: try ${attempt} broke ${failures.length} rule(s): ${failures.join("; ")}`);
    retry = ["", "Your previous answer broke these rules. Fix every one:", ...failures.map((f) => `- ${f}`)].join("\n");
  }
  if (!meta) throw new Error(`The title and caption still break the rules after a retry: ${failures.join("; ")}`);

  const still = lastJson<{ cover: string; frame: number }>(await deps.exec(process.execPath, ["scripts/cover.mjs", id, String(meta.coverLine)], videoDir));
  state.meta = { ...meta, cover: still.cover, coverFrame: still.frame };
  state.note(`cover: "${meta.title}", cover from line ${meta.coverLine}, ${meta.tags.length} tags`);
}
