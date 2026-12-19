// What the user reads aloud to clone their voice (E18, S18.7), one entry per recording language. No imports: the config
// schema, the API and its tests share it. Adding a language is one more entry here (and its code in CLONE_LANGUAGE_CODES).
// Each paragraph takes about 40 s at a calm pace, has varied sounds, a question and an exclamation, so the clone hears
// how the user really talks. It is also sent to Fish Audio as the transcript, so Fish never has to guess the words.

/** The recording languages, as the providers name them (Sarvam's `language`). */
export const CLONE_LANGUAGE_CODES = ["en-IN", "hi-IN"] as const;
export type CloneLanguageCode = (typeof CLONE_LANGUAGE_CODES)[number];
export const isCloneLanguage = (v: unknown): v is CloneLanguageCode => (CLONE_LANGUAGE_CODES as readonly unknown[]).includes(v);

export interface CloneLanguageEntry {
  code: CloneLanguageCode;
  /** What the dropdown shows. */
  label: string;
  /** The writing system the paragraph is in. */
  script: "Latin" | "Devanagari";
  /** The HTML `lang` of the paragraph, so the browser picks the right font and line breaks. */
  htmlLang: string;
  paragraph: string;
  /** Issue #87: about how long the paragraph takes to read at a calm pace, in seconds (shown as the reading time). */
  seconds: number;
  /** Issue #87: short recording tips, in the language itself. */
  tips: string[];
}

export const CLONE_LANGUAGES: readonly CloneLanguageEntry[] = [
  {
    code: "en-IN",
    label: "English",
    script: "Latin",
    htmlLang: "en",
    paragraph:
      "Hi, this is my own voice, and I'm recording it so my videos can sound like me. " +
      "Every morning I make a cup of coffee, open my laptop, and look at what broke overnight. " +
      "Sometimes it's a quick fix; sometimes it takes the whole afternoon. " +
      "Have you ever wondered why a simple request can take three seconds instead of thirty milliseconds? " +
      "The answer is usually hiding in plain sight: a slow query, a missing cache, or a server far away. " +
      "Today I'll explain it step by step, with real numbers and clear examples. " +
      "Let's keep it simple, honest, and useful. Thanks for listening!",
    seconds: 40,
    tips: ["Find a quiet room, away from fans and traffic.", "Read at your normal pace, like you're talking to a friend.", "Keep the phone or microphone about a hand's width away."],
  },
  {
    // Devanagari, not Roman Hinglish, so the clone hears real Hindi sounds: the aspirated ख घ छ झ ठ ढ थ ध फ भ, the
    // retroflex ट ड ण ड़, the nasals ं ँ, the nukta ज़ and every vowel sign. Gender-neutral (no रहा/रही हूँ), so anyone can read it.
    code: "hi-IN",
    label: "हिन्दी (Hindi)",
    script: "Devanagari",
    htmlLang: "hi",
    paragraph:
      "नमस्ते! यह मेरी अपनी आवाज़ है, ताकि मेरे वीडियो बिल्कुल मेरे जैसे सुनाई दें। " +
      "हर सुबह की शुरुआत अदरक वाली चाय से होती है: खिड़की खुलती है, ठंडी हवा आती है, और थोड़ी देर सब शांत रहता है। " +
      "फिर लैपटॉप खुलता है और पता चलता है कि रात में क्या टूट गया। " +
      "कभी झटपट ठीक हो जाता है, तो कभी पूरी दोपहर गड़बड़ ढूँढने में निकल जाती है। " +
      "क्या आपने कभी सोचा है कि एक छोटा-सा बटन दबाने पर जवाब आने में तीन सेकंड क्यों लगते हैं? " +
      "अक्सर इसका कारण सामने ही छिपा होता है: धीमा डेटाबेस, भूला हुआ कैश, या बहुत दूर बैठा सर्वर। " +
      "आज इसे धीरे-धीरे, सच्चे आँकड़ों और आसान उदाहरणों के साथ समझते हैं। " +
      "घबराइए मत, यह जितना कठिन लगता है, उतना है नहीं! तो चलिए, शुरू करते हैं। सुनने के लिए धन्यवाद!",
    seconds: 45,
    tips: ["शांत कमरे में रिकॉर्ड करें, पंखे और शोर से दूर।", "अपनी आम रफ़्तार से पढ़ें, जैसे किसी दोस्त से बात कर रहे हों।", "फ़ोन या माइक को मुँह से लगभग एक हथेली की दूरी पर रखें।"],
  },
];

/** The entry for a code (every code has one; checked by a test). */
export const cloneLanguage = (code: CloneLanguageCode): CloneLanguageEntry => CLONE_LANGUAGES.find((l) => l.code === code)!;

/** The recording language a video language suggests until the user picks one: Hindi for Hinglish channels. */
export const cloneLanguageFor = (videoLanguage: "english" | "hinglish"): CloneLanguageCode => (videoLanguage === "hinglish" ? "hi-IN" : "en-IN");

// ---------- one cloned voice per recording language (issue #87) ----------

/** A saved clone: the provider's id and when it was made. */
export interface SavedClone {
  id: string;
  at: string;
  consentAt: string;
}
/** A provider's clones by recording language. */
export type ClonesByLanguage = Partial<Record<CloneLanguageCode, SavedClone>>;

/**
 * Issue #87: a provider's saved clones in the per-language shape. Before, a provider held one clone
 * `{ id, at, consentAt, language? }` (no language = English, S18.7); it becomes `{ [language]: { id, at, consentAt } }`.
 * Anything else passes through for the schema to judge.
 */
export function clonesByLanguage(v: unknown): unknown {
  if (!v || typeof v !== "object" || Array.isArray(v)) return v;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== "string") return v;
  const language = o.language === undefined ? "en-IN" : String(o.language); // a wrong language stays wrong, for the schema to refuse
  const { language: _, ...clone } = o;
  return { [language]: clone };
}

/** Every provider's clones in the per-language shape (the settings' `video.clones`). */
export function migrateClones(v: unknown): unknown {
  if (!v || typeof v !== "object" || Array.isArray(v)) return v;
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([p, c]) => [p, clonesByLanguage(c)]));
}

/**
 * Issue #87: the clone that speaks a video: the one read in the video's language (Hindi for Hinglish videos), else the
 * other one with `fallback` set, else none.
 */
export function cloneFor<T extends { id: string }>(
  clones: Partial<Record<CloneLanguageCode, T>> | undefined,
  videoLanguage: "english" | "hinglish",
): (T & { language: CloneLanguageCode; fallback: boolean }) | undefined {
  const want = cloneLanguageFor(videoLanguage);
  const own = clones?.[want];
  if (own) return { ...own, language: want, fallback: false };
  for (const code of CLONE_LANGUAGE_CODES) {
    const c = clones?.[code];
    if (c) return { ...c, language: code, fallback: true };
  }
  return undefined;
}

/** Whether a provider has any clone. */
export const hasClone = (clones: Partial<Record<CloneLanguageCode, unknown>> | undefined): boolean => !!clones && Object.values(clones).some(Boolean);
