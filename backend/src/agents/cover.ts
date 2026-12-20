// Cover + caption agent: title, description, hashtags, tags, pinned comment and the cover line; then the cover still.
import { timed } from "../lib/timings.ts";
import { DISCLAIMER } from "../lib/safety.ts";
import { resolve } from "node:path";
import { ask } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import { runLayout, settingsOf } from "../lib/settings.ts";
import { LAYOUTS } from "../lib/layouts.ts";
import { metaSchema, scriptSchema, savedTopicSchema, type Meta } from "../lib/schemas.ts";
import { shown } from "../lib/scriptCheck.ts";
import { ROOT, store as defaultStore, type Run, type Store } from "../lib/store.ts";
import { exec, lastJson } from "./video.ts";
import { earlyKey, startEarly, takeEarly } from "../lib/early.ts";
import { scoreVirality } from "./virality.ts";

export const MAX_TITLE = 60;
/** Acronyms allowed in capitals anywhere; the script's own capitalised words are allowed too. */
const ACRONYMS = new Set(["API", "APIS", "JWT", "SQL", "HTTP", "HTTPS", "CSS", "HTML", "AI", "ML", "URL", "JSON", "DNS", "CPU", "GPU", "RAM", "AWS", "CI", "CD", "UI", "UX", "ID", "OK", "JS", "TS", "SDK", "CLI", "OS", "DB", "REST", "MERN", "TCP", "IP", "SSH", "XSS", "CORS", "OAUTH", "DSA", "FAANG", "IDE"]);

/** #shorts and its spellings: a 16:9 video isn't a Short, so it never carries one (E22). */
const SHORTS_TAG = /^#shorts?$/i;

/**
 * Every rule the metadata breaks; empty when it passes. `short`: a vertical Short (must carry #shorts); a 16:9 video
 * (S22.8) must not, since YouTube doesn't show it as a Short and the tag would mislabel it.
 */
export function checkMeta(meta: Meta, lines: string[], short = true): string[] {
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
  if (short && !meta.hashtags.some((h) => h.toLowerCase() === "#shorts")) failures.push("hashtags must include #shorts");
  if (!short && meta.hashtags.some((h) => SHORTS_TAG.test(h))) failures.push("this is a 16:9 video, not a Short: no #shorts hashtag");
  if (!short && meta.tags.some((t) => /^shorts?$/i.test(t))) failures.push('this is a 16:9 video, not a Short: no "shorts" tag');

  if (meta.tags.length < 8 || meta.tags.length > 12) failures.push(`${meta.tags.length} tags; use 8 to 12`);
  if (meta.tags.join(",").length > 450) failures.push("tags are too long together (YouTube allows about 500 characters)");

  if (!meta.pinnedComment.trim()) failures.push("pinned comment is empty");

  if (meta.coverLine < 0 || meta.coverLine >= lines.length - 1)
    failures.push(`coverLine ${meta.coverLine} must be a line from 0 to ${lines.length - 2} (not the last line)`);
  return failures;
}

/** Tidies what doesn't need a retry: spaces, tag case, duplicate tags; on a 16:9 video (`short` false), #shorts goes. */
export function tidyMeta(meta: Meta, short = true): Meta {
  const hashtags = [...new Set(meta.hashtags.map((h) => h.trim().replace(/^#?/, "#")))];
  const tags = [...new Set(meta.tags.map((t) => t.trim().replace(/^#/, "").toLowerCase()).filter(Boolean))];
  return {
    ...meta,
    title: meta.title.trim().replace(/\s+/g, " "),
    description: meta.description.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join("\n"),
    hashtags: short ? hashtags : hashtags.filter((h) => !SHORTS_TAG.test(h)),
    tags: short ? tags : tags.filter((t) => !/^shorts?$/.test(t)),
    pinnedComment: meta.pinnedComment.trim(),
  };
}

export interface CoverDeps {
  store: Pick<Store, "cfg" | "posted">;
  ask: typeof ask;
  exec: typeof exec;
  videoDir?: string;
}

/** What the title/caption prompt is written from (the early call and the step must use the same). */
function metaInputs(state: Run, deps: Pick<CoverDeps, "store">) {
  const cfg = deps.store.cfg();
  const script = scriptSchema.parse(state.script);
  const topic = savedTopicSchema.safeParse(state.topic);
  const past = deps.store.posted.get().slice(-6).map((p) => `- ${p.title}`);
  // S22.8: a 16:9 video is a regular YouTube video, not a Short.
  const short = LAYOUTS[runLayout(state, cfg)].short;
  const vars = {
    language: settingsOf(state, cfg).language,
    video_kind: short ? "one YouTube Short (vertical, 9:16)" : "one regular YouTube video (horizontal, 16:9; not a Short)",
    hashtag_rule: short ? "3 to 5, each starting with #, one of them #shorts." : "3 to 5, each starting with #. Never #shorts or #short: this video is not a Short.",
    script_title: script.title,
    topic: topic.success ? topic.data.topic : script.title,
    twist: topic.success ? topic.data.twist : "(see the script)",
    script: script.lines.map((l, i) => `${i}: ${shown(l)}`).join("\n"),
    past_titles: past.length ? past.join("\n") : "(none yet)",
  };
  return { vars, short, lines: script.lines, model: cfg.models.text };
}

/** The title, caption and tags, checked in code with one retry; throws when they still break the rules. */
async function writeMeta(
  m: ReturnType<typeof metaInputs>,
  ask_: typeof ask,
  addCost: (usd: number, ms: number, usage: Parameters<Run["addCost"]>[3]) => void,
  note: (msg: string) => void,
): Promise<Meta> {
  let retry = "";
  let failures: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { data, usage } = await ask_(prompt("caption", { ...m.vars, retry }), metaSchema, { model: m.model, label: "writing the title, caption and tags" });
    addCost(usage.usd, usage.ms, usage);
    const tidy = tidyMeta(data, m.short);
    failures = checkMeta(tidy, m.lines, m.short);
    if (!failures.length) return tidy;
    note(`cover: try ${attempt} broke ${failures.length} rule(s): ${failures.join("; ")}`);
    retry = ["", "Your previous answer broke these rules. Fix every one:", ...failures.map((f) => `- ${f}`)].join("\n");
  }
  throw new Error(`The title and caption still break the rules after a retry: ${failures.join("; ")}`);
}

/**
 * S41.2: writes the title, caption and tags now, beside the video step (they need only the final script). The cover
 * step uses them when nothing they were written from changed.
 */
export function startEarlyMeta(state: Run, deps: Pick<CoverDeps, "store" | "ask"> = { store: defaultStore, ask }): void {
  if (!scriptSchema.safeParse(state.script).success) return;
  const m = metaInputs(state, deps);
  const notes: string[] = [];
  startEarly(state.date, "title and caption", "cover", earlyKey(m), async (addCost) => {
    const meta = await writeMeta(m, deps.ask, addCost, (n) => notes.push(n));
    return { meta, notes };
  });
}

export async function run(state: Run, deps: CoverDeps = { store: defaultStore, ask, exec }): Promise<void> {
  const cfg = deps.store.cfg();
  const videoDir = deps.videoDir ?? resolve(ROOT, cfg.video.project);
  const id = state.episode;
  if (typeof id !== "string") throw new Error("No episode in this run yet: run `step video` first");
  const m = metaInputs(state, deps);
  const early = await takeEarly<{ meta: Meta; notes: string[] }>(state, "title and caption", earlyKey(m), "cover");
  for (const n of early?.notes ?? []) state.note(n);
  let meta: Meta = early?.meta ?? (await writeMeta(m, deps.ask, (usd, ms, usage) => state.addCost(usd, ms, "cover", usage), (n) => state.note(n)));

  const coverLine = String(meta.coverLine);
  const still = lastJson<{ cover: string; frame: number }>(await timed("still", () => deps.exec(process.execPath, ["scripts/cover.mjs", id, coverLine], videoDir)));
  // E28: a sensitive topic (health, money, law) carries the disclaimer in its description; AI help is credited.
  const sensitive = (state.safety as { classification?: { sensitive?: string } } | undefined)?.classification?.sensitive;
  const extra = [sensitive && sensitive !== "none" && !meta.description.includes(DISCLAIMER) ? DISCLAIMER : null].filter(Boolean);
  if (extra.length) meta = { ...meta, description: [meta.description, ...extra].join("\n") };
  state.meta = { ...meta, cover: still.cover, coverFrame: still.frame };
  state.note(`cover: "${meta.title}", cover from line ${meta.coverLine}, ${meta.tags.length} tags`);
  // S41.7: the virality score (guidance only): a failure is a note, never a failed video.
  try {
    await scoreVirality(state, { store: deps.store, ask: deps.ask, videoDir });
  } catch (e) {
    state.note(`virality: not scored (${e instanceof Error ? e.message.slice(0, 120) : String(e)})`);
  }
}
