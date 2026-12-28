import { en, type Words } from "./en.ts";
import { es } from "./es.ts";
import { hi } from "./hi.ts";

export const APP_LANGUAGES: [string, string][] = [["en", "English"], ["es", "Español (preview)"], ["hi", "हिन्दी (preview)"]];
const FILES: Record<string, Partial<Words>> = { es, hi };
export const wordsFor = (lang: string | undefined): Words => ({ ...en, ...FILES[lang ?? "en"] });
export { en, es, hi, type Words };
