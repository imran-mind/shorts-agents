// E23 (issue #23): the Video templates gallery's pure logic: searching categories, a category's templates, labels.
import type { TemplateCategory, TemplatesList, VideoTemplate } from "@contract";

/** "🎓 Education & Explainers · शिक्षा और व्याख्या": both languages in one label. */
export const categoryText = (c: Pick<TemplateCategory, "icon" | "label" | "hi">) => `${c.icon} ${c.label} · ${c.hi}`;

/** Categories matching the search (English, Hindi or the description, any case); the chosen one always stays. */
export function searchCategories(cats: TemplateCategory[], query: string, keep: string | null = null): TemplateCategory[] {
  const q = query.trim().toLowerCase();
  if (!q) return cats;
  return cats.filter((c) => c.id === keep || [c.label, c.hi, c.description].some((t) => t.toLowerCase().includes(q)));
}

/** A category's templates, its own first, then the universal ones (the server's order is kept within each). */
export function galleryOf(list: Pick<TemplatesList, "templates">, category: string | null): VideoTemplate[] {
  const own = category ? list.templates.filter((t) => !t.universal && t.categories.includes(category)) : [];
  return [...own, ...list.templates.filter((t) => t.universal)];
}

/** "8 styles for Horror & Mystery". */
export function countLine(n: number, category: TemplateCategory | undefined): string {
  const what = `${n} ${n === 1 ? "style" : "styles"}`;
  return category ? `${what} for ${category.label}` : `${what} for every channel`;
}

/** What the template doesn't support of the user's own settings (a badge on the card; the video still renders). */
export function fitWarnings(t: Pick<VideoTemplate, "layouts" | "languages">, layout: string, language: string): string[] {
  const out: string[] = [];
  if (!(t.layouts as string[]).includes(layout)) out.push(layout === "desktop" ? "Made for 9:16" : "Made for 16:9");
  if (!(t.languages as string[]).includes(language)) out.push(`Not tuned for ${language === "hinglish" ? "Hinglish" : "English"}`);
  return out;
}

/** The name of a template id, or the default's when none is chosen. */
export function templateName(list: Pick<TemplatesList, "templates" | "defaultTemplate">, id: string | null): string {
  const t = list.templates.find((x) => x.id === (id ?? list.defaultTemplate));
  return t?.name ?? "Classic Explainer";
}

export const ratios = (t: Pick<VideoTemplate, "layouts">) => t.layouts.map((l) => (l === "desktop" ? "16:9" : "9:16"));
