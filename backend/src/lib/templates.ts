// E23 (issue #23): channel categories and video templates, from config/templates.yml.
// A template is a config bundle: the script prompt, the scene style and the music mood read it today; editing and
// caption fields are stored for the Pro Editing Engine (#15). Every video keeps a snapshot (`run.template`), so a
// later change to the file or to the user's choice never changes a video already started.
//
// Precedence, highest first:
//   1. this video's choice (Create → Template → Change: `run --template <id>`)
//   2. the user's own settings: layout, language, length, voice, AI, brand (a template never overrides them)
//   3. the template (the user's default from Video settings → Video templates)
//   4. the platform defaults (`default` in templates.yml: the Classic Explainer, which is the behaviour before E23)
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { LAYOUT_IDS } from "./layouts.ts";
import { FACELESS } from "./looks.ts";
import { MOODS } from "./scenes.ts";

/** The scene styles the video engine renders today (video/src/theme.ts); `rotate` = the channel's usual rotation. */
export const RENDERED_STYLES = ["box-world", "neon", "chapters", "3d", FACELESS] as const; // E38: "3d" = the gadget showcase studio; E42: AI pictures
/** Styles a template may name; those not rendered yet need `renders: false`. */
export const VISUAL_STYLES = [...RENDERED_STYLES, "rotate", "whiteboard", "anime", "infographic", "documentary", "photoreal", "stock"] as const;

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{1,40}$/, "a kebab-case id");
const line = (max: number) => z.string().trim().min(1).max(max);

export const categorySchema = z.strictObject({
  id,
  icon: z.string().min(1).max(8),
  label: line(60),
  /** The Hindi label (Devanagari). */
  hi: line(80),
  description: line(140),
});

export const templateSchema = z.strictObject({
  id,
  /** Raise it when the settings change; videos keep the version they were made with. */
  version: z.int().positive(),
  name: line(50),
  description: line(160),
  /** Offered in every category (2–3 of them). */
  universal: z.boolean().default(false),
  categories: z.array(id).default([]),
  order: z.int().min(0).default(100),
  enabled: z.boolean().default(true),
  /** false: needs a visual style the engine can't make yet; shown as "Coming soon", can't be picked. */
  renders: z.boolean().default(true),
  tags: z.array(line(30)).max(6).default([]),
  badges: z.array(z.enum(["popular", "new"])).default([]),
  layouts: z.array(z.enum(LAYOUT_IDS)).min(1),
  languages: z.array(z.enum(["english", "hinglish"])).min(1),
  script: z
    .strictObject({
      tone: z.enum(["dramatic", "friendly", "authoritative", "playful"]).optional(),
      hook: z.enum(["question", "shock", "story", "claim"]).optional(),
      body: z.enum(["list", "narrative", "step-by-step"]).optional(),
      // Endings stay inside the channel's rule: a finished video, no cliffhanger or call to action.
      ending: z.enum(["takeaway", "punchline", "callback"]).optional(),
      readingLevel: z.enum(["simple", "standard"]).optional(),
      rules: z.string().trim().max(400).optional(),
    })
    .default({}),
  visual: z.strictObject({
    style: z.enum(VISUAL_STYLES),
    look: z.string().max(120).optional(),
    grade: z.string().max(40).optional(),
    overlays: z.array(z.string().max(30)).optional(),
  }),
  editing: z
    .strictObject({
      pacing: z.enum(["slow", "steady", "fast"]).optional(),
      cutsPerMinute: z.int().min(1).max(120).optional(),
      transitions: z.string().max(40).optional(),
      motion: z.enum(["low", "medium", "high"]).optional(),
    })
    .default({}),
  captions: z
    .strictObject({ preset: z.string().max(40).optional(), position: z.enum(["center", "lower-third", "top"]).optional() })
    .default({}),
  audio: z
    .strictObject({
      mood: z.enum(MOODS).optional(),
      musicVolume: z.enum(["low", "medium", "high"]).optional(),
      sfx: z.enum(["none", "low", "medium", "high"]).optional(),
      voicePace: z.enum(["slow", "normal", "fast"]).optional(),
    })
    .default({}),
});

export const templatesFileSchema = z.strictObject({
  version: z.int().positive(),
  /** The template for a user who hasn't picked one: universal, enabled and renderable. */
  default: id,
  categories: z.array(categorySchema).min(1),
  templates: z.array(templateSchema).min(1),
});

export type Category = z.infer<typeof categorySchema>;
export type Template = z.infer<typeof templateSchema>;
export type TemplatesFile = z.infer<typeof templatesFileSchema>;

/** What a video keeps of its template (run.template): enough to make and re-make it without the file. */
export interface TemplateSnapshot {
  id: string;
  version: number;
  name: string;
  /** The category the user picked it under (null: none picked). */
  category: string | null;
  /** Who chose it: this video (Create) or the user's default. */
  from: "video" | "default" | "platform";
  config: Pick<Template, "script" | "visual" | "editing" | "captions" | "audio" | "layouts" | "languages">;
}

/** Everything wrong with the file (beyond the schema), one line each. */
export function templateProblems(f: TemplatesFile): string[] {
  const out: string[] = [];
  const dup = (xs: string[]) => xs.filter((x, i) => xs.indexOf(x) !== i);
  for (const d of new Set(dup(f.categories.map((c) => c.id)))) out.push(`category ${d} is listed twice`);
  for (const d of new Set(dup(f.templates.map((t) => t.id)))) out.push(`template ${d} is listed twice`);
  const cats = new Set(f.categories.map((c) => c.id));
  for (const t of f.templates) {
    for (const c of t.categories) if (!cats.has(c)) out.push(`template ${t.id}: no category ${c}`);
    if (!t.universal && t.categories.length === 0) out.push(`template ${t.id}: give categories or universal: true`);
    if (t.renders && !(RENDERED_STYLES as readonly string[]).includes(t.visual.style) && t.visual.style !== "rotate")
      out.push(`template ${t.id}: the engine can't render "${t.visual.style}" yet: add renders: false`);
  }
  const def = f.templates.find((t) => t.id === f.default);
  if (!def) out.push(`default: no template ${f.default}`);
  else if (!def.universal || !def.enabled || !def.renders) out.push(`default: ${f.default} must be universal, enabled and renderable`);
  return out;
}

export const TEMPLATES_FILE = join(import.meta.dirname, "..", "..", "config", "templates.yml");

export function loadTemplates(path = TEMPLATES_FILE): TemplatesFile {
  if (!existsSync(path)) throw new Error(`Templates file missing: ${path}`);
  let raw: unknown;
  try {
    raw = parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new Error(`Templates file isn't valid YAML: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
  }
  const parsed = templatesFileSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`Templates file (backend/config/templates.yml) is invalid:\n${z.prettifyError(parsed.error)}`);
  const list = templateProblems(parsed.data);
  if (list.length) throw new Error(`Templates file (backend/config/templates.yml) is invalid:\n- ${list.join("\n- ")}`);
  return parsed.data;
}

let current: TemplatesFile | null = null;
export function templates(): TemplatesFile {
  current ??= loadTemplates();
  return current;
}
/** Tests: use these templates (null: back to the file). */
export function setTemplates(f: TemplatesFile | null): void {
  current = f;
}

export const findTemplate = (id: string | null | undefined, f: TemplatesFile = templates()): Template | undefined =>
  id ? f.templates.find((t) => t.id === id) : undefined;
export const isCategory = (id: unknown, f: TemplatesFile = templates()): id is string => typeof id === "string" && f.categories.some((c) => c.id === id);

/** A template the user may pick now (enabled and renderable). */
export const pickable = (t: Template | undefined): t is Template => !!t && t.enabled && t.renders;

/** A category's templates, its own first (by order), then the universal ones; disabled ones left out. */
export function templatesFor(category: string | null, f: TemplatesFile = templates()): Template[] {
  const on = f.templates.filter((t) => t.enabled);
  const own = category ? on.filter((t) => !t.universal && t.categories.includes(category)) : [];
  const byOrder = (a: Template, b: Template) => a.order - b.order || a.name.localeCompare(b.name);
  return [...own.sort(byOrder), ...on.filter((t) => t.universal).sort(byOrder)];
}

/** Why `templateId` can't be chosen (null: it can). */
export function templateProblem(templateId: string, f: TemplatesFile = templates()): string | null {
  const t = findTemplate(templateId, f);
  if (!t || !t.enabled) return `There is no template ${templateId}`;
  if (!t.renders) return `${t.name} is coming soon: pick another template`;
  return null;
}

/** The snapshot a new video keeps: this video's choice, else the user's default, else the platform default. */
export function snapshotFor(
  choice: { video?: string | null; saved?: { category: string | null; id: string | null } },
  f: TemplatesFile = templates(),
): TemplateSnapshot {
  const fromVideo = findTemplate(choice.video, f);
  const fromSaved = findTemplate(choice.saved?.id, f);
  const [t, from] = pickable(fromVideo)
    ? [fromVideo, "video" as const]
    : pickable(fromSaved)
      ? [fromSaved, "default" as const]
      : [findTemplate(f.default, f)!, "platform" as const];
  const { script, visual, editing, captions, audio, layouts, languages } = t;
  return { id: t.id, version: t.version, name: t.name, category: choice.saved?.category ?? null, from, config: structuredClone({ script, visual, editing, captions, audio, layouts, languages }) };
}

/** A run's snapshot, or undefined for a video made before E23 (it keeps the behaviour it had). */
export function snapshotOf(run: object): TemplateSnapshot | undefined {
  const t = (run as { template?: unknown }).template as Partial<TemplateSnapshot> | undefined;
  return t && typeof t.id === "string" && t.config && typeof t.config === "object" ? (t as TemplateSnapshot) : undefined;
}

/** The scene style a snapshot asks for (undefined: the usual rotation). */
export function styleOf(s: TemplateSnapshot | undefined): string | undefined {
  const style = s?.config.visual?.style;
  return style && (RENDERED_STYLES as readonly string[]).includes(style) ? style : undefined;
}

/** The music mood a snapshot asks for (undefined: the scene plan's own). */
export const moodOf = (s: TemplateSnapshot | undefined): (typeof MOODS)[number] | undefined => s?.config.audio?.mood;

const TONE: Record<string, string> = {
  dramatic: "dramatic and suspenseful: short sentences, tension that builds",
  friendly: "warm and friendly, like explaining to a friend",
  authoritative: "confident and precise, like an expert who keeps it simple",
  playful: "playful and energetic, with a light sense of humour",
};
const HOOK: Record<string, string> = {
  question: "a question the viewer wants answered",
  shock: "a surprising, hard-to-believe statement",
  story: "the first moment of a story (someone, somewhere, something happens)",
  claim: "a bold claim the video then proves",
};
const BODY: Record<string, string> = {
  list: "a quick list of points, one per line",
  narrative: "a story that moves forward line by line",
  "step-by-step": "numbered steps, each one small and visual",
};
const ENDING: Record<string, string> = {
  takeaway: "the takeaway as one clear sentence",
  punchline: "a punchy final line that is still the complete takeaway",
  callback: "a callback to the opening moment, now resolved, stating the takeaway",
};

/**
 * The script prompt's "template style" block. Inside the channel's own rules (the prompt says those win), so a
 * template can change the voice and shape but never break the finished-ending or no-call-to-action rules.
 */
export function templateRules(s: TemplateSnapshot | undefined): string {
  const c = s?.config.script;
  if (!s || !c || Object.values(c).every((v) => v === undefined)) return "(none: use the channel's usual style)";
  const out = [`Template: ${s.name}.`];
  if (c.tone) out.push(`- Tone: ${TONE[c.tone]}.`);
  if (c.hook) out.push(`- Hook style: ${HOOK[c.hook]} (adapt the given hook to this style).`);
  if (c.body) out.push(`- Body: ${BODY[c.body]}.`);
  if (c.ending) out.push(`- Ending: ${ENDING[c.ending]}.`);
  if (c.readingLevel === "simple") out.push("- Reading level: very simple words a 12-year-old knows.");
  if (c.rules) out.push(`- ${c.rules}`);
  return out.join("\n");
}

/** What a template doesn't support of the user's own settings: warnings for the card; the video still renders. */
export function fitWarnings(t: Pick<Template, "layouts" | "languages">, layout: string, language: string): string[] {
  const out: string[] = [];
  if (!(t.layouts as string[]).includes(layout)) out.push(layout === "desktop" ? "Made for 9:16: your 16:9 videos use it as best they can" : "Made for 16:9: your 9:16 videos use it as best they can");
  if (!(t.languages as string[]).includes(language)) out.push(`Not tuned for ${language === "hinglish" ? "Hinglish" : "English"} yet`);
  return out;
}

const MOOD_TEXT: Record<string, string> = { curious: "curious", upbeat: "upbeat", calm: "calm", tense: "tense, suspenseful" };

/** What a template controls, one line each, for the detail view. */
export function controlsOf(t: Template): string[] {
  const out: string[] = [];
  const s = t.script;
  if (s.tone) out.push(`Script tone: ${s.tone}`);
  const shape = [s.hook && `${s.hook} hook`, s.body && `${s.body} body`, s.ending && `${s.ending} ending`].filter(Boolean);
  if (shape.length) out.push(`Script shape: ${shape.join(", ")}`);
  if (s.readingLevel) out.push(`Reading level: ${s.readingLevel}`);
  out.push(`Visual style: ${t.visual.style === "rotate" ? "your usual scene styles, rotating" : t.visual.style}${t.visual.look ? ` (${t.visual.look})` : ""}`);
  out.push(`Music: ${t.audio.mood ? MOOD_TEXT[t.audio.mood] : "chosen for each video's mood"}`);
  const later = [t.editing.pacing && `${t.editing.pacing} pacing`, t.captions.preset && `${t.captions.preset} captions`, t.audio.sfx && `${t.audio.sfx} sound effects`].filter(Boolean);
  if (later.length) out.push(`With the Pro Editing Engine (coming): ${later.join(", ")}`);
  return out;
}

/** GET /api/templates: the categories (with how many templates each has) and every enabled template. */
export function templatesList(saved: { category: string | null; id: string | null }, f: TemplatesFile = templates()) {
  const on = f.templates.filter((t) => t.enabled);
  return {
    categories: f.categories.map((c) => ({ ...c, own: on.filter((t) => !t.universal && t.categories.includes(c.id)).length })),
    templates: on
      .slice()
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
      .map((t) => ({
        id: t.id,
        version: t.version,
        name: t.name,
        description: t.description,
        universal: t.universal,
        categories: t.categories,
        renders: t.renders,
        tags: t.tags,
        badges: t.badges,
        layouts: t.layouts,
        languages: t.languages,
        style: t.visual.style,
        controls: controlsOf(t),
      })),
    defaultTemplate: f.default,
    selected: { category: isCategory(saved.category, f) ? saved.category : null, template: pickable(findTemplate(saved.id, f)) ? saved.id : null },
  };
}
