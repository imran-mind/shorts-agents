// E28 (issue #26): monetization-safe content. Pure helpers: how similar a new video is to the creator's recent ones,
// what AI it used and whether YouTube's altered/synthetic disclosure applies, and the Monetization Safety verdict
// with its reasons and fixes. Guidance only: YouTube makes the final monetization decision.
//
// Policy basis (to be re-read by the owner on YouTube's own pages; this session could not reach them):
// - YPP "inauthentic content": mass-produced, repetitive or template-based videos with little variation aren't monetized.
// - Disclosure of altered or synthetic content: realistic content made with AI (e.g. a synthetic or cloned voice
//   presented as real, a realistic avatar) is disclosed; clearly unrealistic animation usually isn't.
// - Advice on sensitive topics (health, money, law) delivered by an AI persona is at risk.
// Official pages are linked from the dashboard's Monetization guide (GUIDE_LINKS).

/** The official pages the guide links to. */
export const GUIDE_LINKS = {
  ypp: "https://support.google.com/youtube/answer/1311392",
  disclosure: "https://support.google.com/youtube/answer/14328491",
  guidelines: "https://www.youtube.com/howyoutubeworks/policies/community-guidelines/",
} as const;

/** How many of the creator's recent videos a new one is compared with. */
export const RECENT_VIDEOS = 20;
/** At or above this similarity (0–100) the script step rewrites once, and the safety check warns. */
export const SIMILAR_AT = 60;
/** At or above this the video is High risk for repetition. */
export const VERY_SIMILAR_AT = 80;

const WORD = /[\p{L}\p{N}']+/gu;
const words = (text: string) => (text.toLowerCase().match(WORD) ?? []).filter((w) => w.length > 2);

/** The script's word 3-grams (its phrasing), ignoring short words and case. */
export function shingles(lines: readonly string[]): Set<string> {
  const w = words(lines.join(" ").replace(/\[([^|\]]*)\|([^\]]*)\]/g, "$2")); // [spoken|SHOWN] → what's shown
  const out = new Set<string>();
  for (let i = 0; i + 2 < w.length; i++) out.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`);
  return out;
}

/** 0–100: how much two scripts share their phrasing (Jaccard of word 3-grams), plus a bump for the same opening words. */
export function scriptSimilarity(a: readonly string[], b: readonly string[]): number {
  const A = shingles(a);
  const B = shingles(b);
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const s of A) if (B.has(s)) shared++;
  const jaccard = shared / (A.size + B.size - shared);
  // Two scripts that share a third of their phrasing are already near-copies; scale so that reads as ~100.
  const base = Math.min(100, Math.round(jaccard * 300));
  const open = (l: readonly string[]) => words(l[0] ?? "").slice(0, 4).join(" ");
  return Math.min(100, base + (open(a) && open(a) === open(b) ? 15 : 0));
}

/** The title's pattern: its first two words, and its shape ("How X…", "Why X…", "N things…"). */
export const titlePattern = (title: string) => words(title).slice(0, 2).join(" ").replace(/\d+/g, "N");

export interface PastVideo {
  runId: string;
  title: string;
  lines: string[];
  hookType?: string;
  music?: string | null;
  style?: string;
}

export interface Similarity {
  /** 0–100: the closest recent video's script similarity, with small bumps for the same title pattern, hook type and music. */
  score: number;
  /** The closest one. */
  closest: { runId: string; title: string; score: number } | null;
  /** How many recent videos are at or above SIMILAR_AT. */
  similarCount: number;
  repeats: string[];
}

/** How similar a video is to the creator's recent ones (newest last in `past`; only the last RECENT_VIDEOS count). */
export function similarityTo(v: Omit<PastVideo, "runId">, past: readonly PastVideo[]): Similarity {
  const recent = past.slice(-RECENT_VIDEOS);
  let closest: Similarity["closest"] = null;
  let similarCount = 0;
  for (const p of recent) {
    let s = scriptSimilarity(v.lines, p.lines);
    if (titlePattern(v.title) && titlePattern(v.title) === titlePattern(p.title)) s += 10;
    s = Math.min(100, s);
    if (s >= SIMILAR_AT) similarCount++;
    if (!closest || s > closest.score) closest = { runId: p.runId, title: p.title, score: s };
  }
  const repeats: string[] = [];
  const last3 = recent.slice(-3);
  if (v.hookType && last3.length === 3 && last3.every((p) => p.hookType === v.hookType)) repeats.push(`the same hook type (${v.hookType}) as your last 3 videos`);
  if (v.music && recent.some((p) => p.music === v.music)) repeats.push("a music track used in a recent video");
  if (v.style && last3.length === 3 && last3.every((p) => p.style === v.style)) repeats.push(`the same scene style (${v.style}) as your last 3 videos`);
  const score = Math.min(100, (closest?.score ?? 0) + repeats.length * 5);
  return { score, closest, similarCount, repeats };
}

/** The script step's rewrite note when a draft is too close to an earlier video. */
export function similarityNote(s: Similarity): string {
  return (
    `Your draft is too similar (${s.score}/100) to the creator's earlier video "${s.closest?.title ?? "?"}". ` +
    "Write it fresh: a different opening picture, different examples, different wording, and a different structure, " +
    "while keeping the same topic, hook style and rules."
  );
}

// ---------- What AI the video used, and disclosure ----------

export type VoiceKind = "cloned" | "synthetic";
export interface AiUse {
  /** The narration: the creator's cloned voice, or a synthetic (text-to-speech) voice. */
  voice: VoiceKind;
  voiceEngine: string;
  /** The visuals: animated scenes (clearly not real) today; a realistic avatar or photoreal AI later (#14, #15). */
  visuals: "animated" | "realistic";
  /** Music from the royalty-free library folder (never AI-generated today). */
  music: "library" | "none";
  script: "ai-assisted";
}

/** The disclosure decision, with the reasons shown in the checklist and the upload pack. */
export interface Disclosure {
  required: boolean;
  reasons: string[];
}

/**
 * Whether to tick YouTube's "altered or synthetic content". Conservative: any AI voice presented as a narrator is
 * disclosed (a cloned voice sounds like a real person; a synthetic one can pass as one), as is realistic AI imagery.
 * Clearly animated scenes alone, and AI help with the script, don't need it.
 */
export function disclosureFor(ai: AiUse): Disclosure {
  const reasons: string[] = [];
  if (ai.voice === "cloned") reasons.push("the narration is your AI-cloned voice");
  else reasons.push(`the narration is an AI voice (${ai.voiceEngine})`);
  if (ai.visuals === "realistic") reasons.push("it has realistic AI-generated visuals");
  return { required: reasons.length > 0, reasons };
}

// ---------- The Monetization Safety verdict ----------

export const SENSITIVE = ["none", "medical", "financial", "legal", "other"] as const;
export type Sensitive = (typeof SENSITIVE)[number];

/** The classifier's answer (prompts/safety.md). */
export interface Classification {
  sensitive: Sensitive;
  /** Delivered as personal advice ("you should buy…"), not general education. */
  givesAdvice: boolean;
  distressing: boolean;
  clickbait: boolean;
  /** Short reasons for any flag, and suggested rewrites. */
  notes: string[];
}

export type Level = "ok" | "warn" | "risk";
export interface Factor {
  id: "originality" | "angle" | "review" | "sensitive" | "distressing" | "clickbait" | "disclosure" | "music";
  level: Level;
  text: string;
  fix?: string;
}
export type Verdict = "safe" | "review" | "high";

export interface SafetyInput {
  similarity: Similarity;
  /** The creator gave their own angle. */
  angle: boolean;
  /** The creator reviewed the script (and how much they changed). */
  reviewed: boolean;
  editedPct: number;
  classification: Classification | null;
  disclosure: Disclosure;
  /** An AI voice delivers it (the case YouTube may not monetize for sensitive advice). */
  aiPersona: boolean;
}

const SENSITIVE_NAME: Record<Exclude<Sensitive, "none">, string> = { medical: "health", financial: "money", legal: "legal", other: "a sensitive" };

/** The factors, each with its level and a fix; then the verdict: any risk → high, 2+ warnings → review. */
export function safetyOf(i: SafetyInput): { verdict: Verdict; factors: Factor[] } {
  const f: Factor[] = [];
  const s = i.similarity;
  if (s.score >= VERY_SIMILAR_AT)
    f.push({ id: "originality", level: "risk", text: `Very similar to "${s.closest?.title}" (${s.score}/100)`, fix: "Add your own angle and regenerate, or skip this one." });
  else if (s.score >= SIMILAR_AT || s.repeats.length)
    f.push({ id: "originality", level: "warn", text: s.score >= SIMILAR_AT ? `Similar to ${s.similarCount} recent video${s.similarCount === 1 ? "" : "s"} (${s.score}/100)` : `Uses ${s.repeats.join(" and ")}`, fix: "Add your own angle or pick another template for this one." });
  else f.push({ id: "originality", level: "ok", text: `Original: unlike your recent videos (${s.score}/100)` });

  f.push(i.angle ? { id: "angle", level: "ok", text: "Built around your own angle" } : { id: "angle", level: "warn", text: "No angle of your own", fix: "Add “Your angle” on Create: an opinion, experience or story." });
  f.push(
    i.reviewed
      ? { id: "review", level: "ok", text: i.editedPct > 0 ? `You reviewed the script and changed ${i.editedPct}%` : "You reviewed the script" }
      : { id: "review", level: "warn", text: "The script wasn't reviewed before the video", fix: "Keep “Review the script before the video” on in Video settings." },
  );

  const c = i.classification;
  if (c && c.sensitive !== "none") {
    const area = SENSITIVE_NAME[c.sensitive];
    if (c.givesAdvice && i.aiPersona)
      f.push({ id: "sensitive", level: "risk", text: `An AI voice gives ${area} advice`, fix: "Frame it as general education, cite sources, or record it in your own voice." });
    else f.push({ id: "sensitive", level: "warn", text: `A ${area} topic: framed as general education, with a disclaimer`, fix: "Keep it educational and cite credible sources." });
  }
  if (c?.distressing) f.push({ id: "distressing", level: "risk", text: "May be distressing or shocking", fix: c.notes[0] ?? "Use suspense and atmosphere, not graphic shock." });
  if (c?.clickbait) f.push({ id: "clickbait", level: "warn", text: "The title may read as clickbait", fix: "Make sure the video delivers exactly what the title promises." });
  f.push({ id: "disclosure", level: "ok", text: i.disclosure.required ? "AI disclosure will be applied" : "No AI disclosure needed" });

  const risks = f.filter((x) => x.level === "risk").length;
  const warns = f.filter((x) => x.level === "warn").length;
  return { verdict: risks ? "high" : warns >= 2 ? "review" : "safe", factors: f };
}

/** The description line added to a sensitive video. */
export const DISCLAIMER = "For information only, not professional advice.";

/** How much of a script changed: the share of its lines that differ (0–100). */
export function editedPct(before: readonly string[], after: readonly string[]): number {
  const n = Math.max(before.length, after.length);
  if (!n) return 0;
  let changed = 0;
  for (let i = 0; i < n; i++) if ((before[i] ?? "").trim() !== (after[i] ?? "").trim()) changed++;
  return Math.round((changed / n) * 100);
}

/** A saved check (run.safety) scored again in code after the creator's review: no new AI call. */
export interface SavedSafety {
  verdict: Verdict;
  factors: Factor[];
  similarity: Similarity;
  classification: Classification | null;
  ai: AiUse;
  disclosure: Disclosure;
  at: string;
}
export function rescore(saved: SavedSafety, human: { angle: boolean; reviewed: boolean; editedPct: number }): SavedSafety {
  const { verdict, factors } = safetyOf({ similarity: saved.similarity, classification: saved.classification, disclosure: saved.disclosure, aiPersona: true, ...human });
  return { ...saved, verdict, factors, at: new Date().toISOString() };
}

/** A run's disclosure: the one its safety check decided, else (videos from before E28) disclosed, as they always were. */
export function disclosureOfRun(run: object): Disclosure {
  const d = (run as { safety?: { disclosure?: Partial<Disclosure> } }).safety?.disclosure;
  return d && typeof d.required === "boolean" && Array.isArray(d.reasons) ? { required: d.required, reasons: d.reasons } : { required: true, reasons: ["the narration is an AI voice"] };
}

/** The upload pack's disclosure line: the exact choice to make in YouTube Studio, and why. */
export const disclosureLine = (d: Disclosure) =>
  d.required ? `ALTERED OR SYNTHETIC CONTENT: select "Yes" (${d.reasons.join("; ")})` : `ALTERED OR SYNTHETIC CONTENT: "No" (nothing realistic is AI-made)`;

/** What the dashboard shows of a run's check (never the classifier's raw notes beyond the fixes). */
export interface SafetyView {
  verdict: Verdict;
  factors: Factor[];
  similarity: Similarity;
  disclosure: Disclosure;
  at: string;
}
export function safetyView(run: object): SafetyView | null {
  const s = (run as { safety?: Partial<SavedSafety> }).safety;
  if (!s || !s.verdict || !Array.isArray(s.factors) || !s.similarity || !s.disclosure) return null;
  return { verdict: s.verdict, factors: s.factors, similarity: s.similarity, disclosure: s.disclosure, at: s.at ?? "" };
}

// ---------- Channel health (the channel as a whole, as YouTube reviews it) ----------

export interface HealthRun {
  startedAt: Date;
  safety: SafetyView | null;
  angle: boolean;
  reviewed: boolean;
}
/** The last `days` days of videos: how often, how similar, how much the creator put in, how many are risky. */
export function channelHealth(runs: readonly HealthRun[], now: Date, days = 30, maxPerDay = 1) {
  const since = now.getTime() - days * 86_400_000;
  const recent = runs.filter((r) => r.startedAt.getTime() >= since);
  const checked = recent.filter((r) => r.safety);
  const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
  const avgSimilarity = checked.length ? Math.round(checked.reduce((a, r) => a + r.safety!.similarity.score, 0) / checked.length) : null;
  const human = recent.filter((r) => r.angle || r.reviewed).length;
  const high = checked.filter((r) => r.safety!.verdict === "high").length;
  const safe = checked.filter((r) => r.safety!.verdict === "safe").length;
  const perDay = Math.round((recent.length / days) * 10) / 10;
  const reasons = new Map<string, number>();
  for (const r of checked) for (const f of r.safety!.factors) if (f.level !== "ok") reasons.set(f.id, (reasons.get(f.id) ?? 0) + 1);
  const NAMES: Record<string, string> = {
    originality: "Similar to recent videos", angle: "No angle of your own", review: "Script not reviewed", sensitive: "Sensitive advice",
    distressing: "Distressing content", clickbait: "Clickbait title", music: "Music", disclosure: "Disclosure",
  };
  const warnings: string[] = [];
  if (perDay > 2 || maxPerDay >= 3) warnings.push("Posting many similar videos daily can risk monetization. Consider fewer, more varied videos.");
  if (avgSimilarity !== null && avgSimilarity >= SIMILAR_AT) warnings.push("Your recent videos are very alike: add your own angle and vary the templates.");
  if (recent.length >= 3 && pct(human, recent.length) < 50) warnings.push("Most videos had no angle or review from you: YouTube looks for your own input.");
  if (checked.length && pct(high, checked.length) >= 20) warnings.push("Several videos are High risk: open their safety checklist for fixes.");
  return {
    days,
    videos: recent.length,
    perDay,
    avgSimilarity,
    humanInputPct: pct(human, recent.length),
    highRiskPct: pct(high, checked.length),
    safePct: pct(safe, checked.length),
    warnings,
    topRisks: [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([id, count]) => ({ text: NAMES[id] ?? id, count })),
  };
}
