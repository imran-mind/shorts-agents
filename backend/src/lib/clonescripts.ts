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
  },
];

/** The entry for a code (every code has one; checked by a test). */
export const cloneLanguage = (code: CloneLanguageCode): CloneLanguageEntry => CLONE_LANGUAGES.find((l) => l.code === code)!;

/** The recording language a video language suggests until the user picks one: Hindi for Hinglish channels. */
export const cloneLanguageFor = (videoLanguage: "english" | "hinglish"): CloneLanguageCode => (videoLanguage === "hinglish" ? "hi-IN" : "en-IN");
