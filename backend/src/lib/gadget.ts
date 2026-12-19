// E38 (issue #89): the 3D Gadget Showcase template. Pure helpers: the gadget the creator asked for, the specs the
// research found (each with its source), the specs the creator reviewed and featured, the units read aloud, which
// script line talks about which spec, and the product-shot scene plan with spec call-outs synced to those words.
// No imports from the video engine; the video engine imports the scene props from lib/scenes.ts.
import { z } from "zod";
import type { ScenePlan } from "./scenes.ts";

/** The template that turns this on (config/templates.yml). */
export const GADGET_TEMPLATE = "gadget-3d-showcase";

export const GADGET_KINDS = ["phone", "laptop", "earbuds", "watch", "tablet", "other"] as const;
export type GadgetKind = (typeof GADGET_KINDS)[number];

/** Where on the product a spec lives: the call-out's leader line points there (no vision model in the 2.5D tier). */
export const SPEC_AREAS = ["camera", "display", "battery", "chip", "body", "ports", "audio", "other"] as const;
export type SpecArea = (typeof SPEC_AREAS)[number];

export const MIN_FEATURED = 4;
export const MAX_FEATURED = 8;
export const MAX_IMAGES = 5;
export const IMAGE_TYPES: Record<string, "png" | "jpg" | "webp"> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/** What Create sends (`run --gadget <json>`). */
export const gadgetInputSchema = z.strictObject({
  name: z.string().trim().min(2).max(80),
  focus: z.string().trim().max(80).optional(),
  audience: z.string().trim().max(120).optional(),
  /** Uploaded product images (POST /api/gadget/image ids), front first. */
  images: z.array(z.string().regex(/^[a-f0-9]{16}\.(png|jpg|webp)$/)).max(MAX_IMAGES).optional(),
});
export type GadgetInput = z.infer<typeof gadgetInputSchema>;

const httpsUrl = z.string().max(500).regex(/^https:\/\/[^\s]+$/);

/** One spec as the research found it. */
export const specSchema = z.object({
  name: z.string().min(1).max(40),
  value: z.string().min(1).max(60),
  area: z.enum(SPEC_AREAS),
  /** The page the value was read on (https). Never empty: a spec without a source is dropped. */
  source: httpsUrl,
});
export type Spec = z.infer<typeof specSchema>;

/** The research step's answer (prompts/specs.md). */
export const specsResultSchema = z.object({
  found: z.boolean(),
  /** The product's exact name as the maker writes it. */
  product: z.string().max(80),
  kind: z.enum(GADGET_KINDS),
  specs: z.array(specSchema).max(20),
  /** Why something is missing or uncertain, in one sentence ("" when everything was found). */
  note: z.string().max(300),
});
export type SpecsResult = z.infer<typeof specsResultSchema>;

/** A spec the creator kept for the video (the source may be empty for one they typed themselves). */
export const featuredSpecSchema = z.strictObject({
  name: z.string().trim().min(1).max(40),
  value: z.string().trim().min(1).max(60),
  area: z.enum(SPEC_AREAS).default("other"),
  source: z.union([httpsUrl, z.literal("")]).default(""),
});
export type FeaturedSpec = z.infer<typeof featuredSpecSchema>;

/** The whole gadget part of a run (`run.gadget`). */
export interface RunGadget extends GadgetInput {
  kind?: GadgetKind;
  product?: string;
  found?: boolean;
  note?: string;
  specs?: Spec[];
  featured?: FeaturedSpec[];
  /** "waiting" until the creator approves the featured specs (no video is made from unreviewed specs). */
  review?: { status: "waiting" | "approved"; at: string };
}

export const gadgetOf = (run: object): RunGadget | undefined => {
  const g = (run as { gadget?: unknown }).gadget;
  return g && typeof g === "object" && typeof (g as { name?: unknown }).name === "string" ? (g as RunGadget) : undefined;
};

/** The specs the research found that keep their source; duplicates (same name) once. */
export function cleanSpecs(specs: readonly Spec[]): Spec[] {
  const seen = new Set<string>();
  return specs.filter((s) => {
    const k = s.name.trim().toLowerCase();
    if (!s.source.startsWith("https://") || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Checks the creator's featured list; null when it's fine, else what to fix. */
export function featuredProblem(list: unknown): string | null {
  if (!Array.isArray(list) || list.length < MIN_FEATURED || list.length > MAX_FEATURED) return `Pick ${MIN_FEATURED} to ${MAX_FEATURED} specs to feature`;
  for (const s of list) if (!featuredSpecSchema.safeParse(s).success) return "Each spec needs a name (≤ 40 characters) and a value (≤ 60); a source must be an https link";
  return null;
}

// ---------- the units read aloud (TTS) ----------

const UNIT_WORDS: [RegExp, string, string][] = [
  // [pattern after a number, English, Hinglish]: the shown text keeps the standard unit.
  [/^mAh$/i, "milliamp hours", "milliamp hour"],
  [/^GHz$/i, "gigahertz", "gigahertz"],
  [/^MHz$/i, "megahertz", "megahertz"],
  [/^Hz$/i, "hertz", "hertz"],
  [/^MP$/i, "megapixel", "megapixel"],
  [/^TB$/i, "terabytes", "terabyte"],
  [/^GB$/i, "gigabytes", "GB"],
  [/^W$/, "watts", "watt"],
  [/^Wh$/i, "watt hours", "watt hour"],
  [/^mm$/i, "millimetres", "millimetre"],
  [/^g$/, "grams", "gram"],
  [/^kg$/i, "kilos", "kilo"],
  [/^nits$/i, "nits", "nits"],
  [/^(in|inch|inches|")$/i, "inches", "inch"],
  [/^ms$/i, "milliseconds", "millisecond"],
];

/**
 * Units after a number in a script line, written so the voice says them right (English and Hinglish): "5000mAh" or
 * "5000 mAh" becomes the markup `[5000 milliamp hours|5000 mAh]` (spoken | shown), so captions keep the standard
 * unit. Text already inside markup is left alone.
 */
export function speakUnits(line: string, language: "english" | "hinglish" = "english"): string {
  const parts = line.split(/(\[[^\]|]*\|[^\]]*\])/);
  return parts
    .map((part, i) => {
      if (i % 2 === 1) return part; // existing markup
      return part.replace(/(\d+(?:[.,]\d+)?)\s?(mAh|GHz|MHz|Hz|MP|TB|GB|Wh|W|mm|kg|g|nits|inches|inch|in|"|ms)(?![\p{L}\d])/gu, (all, n: string, unit: string) => {
        const u = UNIT_WORDS.find(([re]) => re.test(unit));
        if (!u) return all;
        // "in" alone is too common a word: only after a number with a space it's ambiguous, so keep it as is.
        if (/^in$/i.test(unit)) return all;
        const said = language === "hinglish" ? u[2] : u[1];
        return `[${n} ${said}|${n} ${unit}]`;
      });
    })
    .join("");
}

// ---------- which line talks about which spec ----------

const words = (s: string) => s.toLowerCase().replace(/\[([^\]|]*)\|([^\]]*)\]/g, "$1 $2").split(/[^\p{L}\p{N}.]+/u).filter(Boolean);
const numbersIn = (s: string) => (s.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(",", "."));

/**
 * For each featured spec, the script line that talks about it (the body is one section per spec, in order): the first
 * line after the hook (and after the previous spec's line) that has the spec's number, else a word of its name; a spec
 * no line names takes the next free line before the last. -1 when the script is too short.
 */
export function specLines(lines: readonly string[], specs: readonly FeaturedSpec[]): number[] {
  const last = lines.length - 1;
  const out: number[] = [];
  let from = 1;
  for (const s of specs) {
    const nums = numbersIn(s.value);
    const names = words(s.name).filter((w) => w.length >= 3);
    let hit = -1;
    for (let i = from; i < last; i++) {
      const text = lines[i]!;
      const lineNums = numbersIn(text);
      const lineWords = words(text);
      if (nums.some((n) => lineNums.includes(n)) || names.some((n) => lineWords.some((w) => w.startsWith(n)))) {
        hit = i;
        break;
      }
    }
    if (hit === -1 && from < last) hit = from;
    out.push(hit);
    if (hit !== -1) from = hit + 1;
  }
  return out;
}

/** The word of a line a spec's call-out starts on: its number, else a word of its name, else the line's first word. */
export function cueFor(line: string, spec: FeaturedSpec): string {
  const spoken = line.replace(/\[([^\]|]*)\|([^\]]*)\]/g, "$1");
  const tokens = spoken.split(/\s+/).map((t) => t.replace(/[^\p{L}\p{N}.,]/gu, "")).filter(Boolean);
  const n = numbersIn(spec.value)[0];
  const byNum = n ? tokens.find((t) => t.replace(",", ".").startsWith(n)) : undefined;
  if (byNum) return byNum.replace(/[.,]$/, "");
  const names = words(spec.name).filter((w) => w.length >= 3);
  const byName = tokens.find((t) => names.some((nm) => t.toLowerCase().startsWith(nm)));
  return (byName ?? tokens[0] ?? "this").replace(/[.,]$/, "");
}

/** A count-up for a spec whose value is one number with a unit ("5000 mAh", "120Hz", "1.2 kg"); else none. */
export function countUpOf(value: string): { to: number; suffix: string; decimals: number } | undefined {
  const m = /^\s*(\d{1,6}(?:\.\d{1,2})?)\s?([A-Za-z"%]{0,6})\s*$/.exec(value);
  if (!m) return undefined;
  const to = Number(m[1]);
  if (!Number.isFinite(to) || to <= 0) return undefined;
  return { to, suffix: m[2] ? (m[2].length > 1 || /^[A-Z]$/.test(m[2]) ? ` ${m[2]}` : m[2]) : "", decimals: m[1]!.includes(".") ? m[1]!.split(".")[1]!.length : 0 };
}

const ANGLES = ["hero", "orbit", "push", "side"] as const;
export type ShotAngle = (typeof ANGLES)[number];
/** The angle that shows each area of a product best. */
export const AREA_ANGLE: Record<SpecArea, ShotAngle> = { camera: "side", display: "push", battery: "orbit", chip: "orbit", body: "side", ports: "side", audio: "orbit", other: "orbit" };

/** A small seeded random (per video), so two videos of the same gadget move differently (variation). */
export function seeded(seed: string): () => number {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export interface ShowcaseInput {
  lines: readonly string[];
  featured: readonly FeaturedSpec[];
  product: string;
  kind: GadgetKind;
  /** Product image paths under video/public (front first); empty: a drawn silhouette of the kind. */
  images: readonly string[];
  /** Varies the camera path and accent per video. */
  seed: string;
}

/**
 * The scene plan of a showcase, made in code (no AI call, no cost): line 0 the hero turntable, each spec's line a
 * product shot with its call-out (cue = the word that names it), the lines between orbit or push in, the last line a
 * spec grid of every featured spec. Same shape as the AI planner's (lib/scenes.ts), so edits and re-renders work.
 */
export function showcasePlan(input: ShowcaseInput): ScenePlan & { callouts: { spec: number; line: number; cueWord: string }[] } {
  const rnd = seeded(input.seed);
  const map = specLines(input.lines, input.featured);
  const last = input.lines.length - 1;
  const spin = rnd() < 0.5 ? "left" : "right";
  const image = input.images[0] ?? null;
  const callouts: { spec: number; line: number; cueWord: string }[] = [];
  const scenes = input.lines.map((line, i) => {
    if (i === last && i > 0)
      return {
        line: i,
        scene: "SpecGrid" as const,
        cueWord: firstWord(line),
        props: { title: input.product.slice(0, 40), specs: input.featured.map((s) => ({ name: s.name, value: s.value })) },
      };
    const k = map.indexOf(i);
    const spec = k >= 0 ? input.featured[k] : undefined;
    const angle: ShotAngle = i === 0 ? "hero" : spec ? AREA_ANGLE[spec.area] : rnd() < 0.5 ? "orbit" : "push";
    const cueWord = spec ? cueFor(line, spec) : firstWord(line);
    if (spec) callouts.push({ spec: k, line: i, cueWord });
    const count = spec ? countUpOf(spec.value) : undefined;
    // The product's images rotate through the shots when there are several (front, back, side).
    const img = input.images.length > 1 ? input.images[i % input.images.length]! : image;
    return {
      line: i,
      scene: "ProductShot" as const,
      cueWord,
      props: {
        product: input.product.slice(0, 40),
        kind: input.kind,
        image: img,
        angle,
        spin,
        ...(spec ? { callout: { name: spec.name, value: spec.value, area: spec.area, ...(count ? { countTo: count.to, suffix: count.suffix, decimals: count.decimals } : {}) } } : {}),
      },
    };
  });
  return { mood: "upbeat", scenes: scenes as ScenePlan["scenes"], callouts };
}

const firstWord = (line: string) =>
  line.replace(/\[([^\]|]*)\|([^\]]*)\]/g, "$1").split(/\s+/).map((t) => t.replace(/[^\p{L}\p{N}]/gu, "")).find(Boolean) ?? "this";

/** The lines of the script prompt that hold it to the reviewed specs (prompts/script.md {{gadget}}). */
export function gadgetRules(g: RunGadget | undefined, language: "english" | "hinglish"): string {
  if (!g?.featured?.length) return "";
  const list = g.featured.map((s, i) => `${i + 1}. ${s.name}: ${s.value}`).join("\n");
  return [
    `This is a product showcase of the ${g.product || g.name}${g.focus ? `, focused on ${g.focus}` : ""}${g.audience ? `, for ${g.audience}` : ""}.`,
    "The creator reviewed these specs. Use ONLY these, exactly as written, in this order: one section per spec in the body",
    "(the line names the spec and its value, the next says what it means for the viewer). Never add, round or change a number.",
    list,
    "Open with a strong, confident claim about the product (no hype words like 'insane' or 'mind-blowing'); end with a",
    "short verdict: who should buy it and why.",
    language === "hinglish"
      ? "Hinglish: Roman-script Hindi-English, natural like Indian tech YouTubers (\"Iska camera low light mein bhi kaafi sharp hai\"). Keep spec values and units in standard form (5000 mAh, 120 Hz)."
      : "Keep spec values and units in standard form (5000 mAh, 120 Hz).",
  ].join("\n");
}
