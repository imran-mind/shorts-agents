// S40.2 (E40): the web research brief's clean-up, done in code: which sources stay, how they rank, which facts keep a
// source, what is dated, and the brief as text for the strategy and fact-check prompts. No I/O here.
import type { ResearchBrief, ResearchBriefRaw } from "./schemas.ts";

type Source = ResearchBriefRaw["sources"][number];
type Tier = 1 | 2 | 3 | 4;

/** Social posts and video sites: never a source for a fact. */
const DROPPED = [
  "youtube.com", "youtu.be", "tiktok.com", "instagram.com", "facebook.com", "fb.com", "x.com", "twitter.com",
  "reddit.com", "linkedin.com", "quora.com", "pinterest.com", "threads.net", "vimeo.com", "dailymotion.com",
  "snapchat.com", "t.me", "telegram.me", "discord.com", "whatsapp.com",
];
/** 1: official, government, standards bodies, docs. */
const OFFICIAL = ["w3.org", "ietf.org", "rfc-editor.org", "iso.org", "who.int", "un.org", "europa.eu", "rbi.org.in", "sebi.gov.in", "isro.gov.in"];
/** 2: research papers. */
const PAPERS = [
  "arxiv.org", "doi.org", "nature.com", "science.org", "sciencedirect.com", "springer.com", "dl.acm.org",
  "ieeexplore.ieee.org", "semanticscholar.org", "researchgate.net", "plos.org", "thelancet.com", "nejm.org", "bmj.com",
];
/** 3: reputable news and encyclopaedias. */
const NEWS = [
  "reuters.com", "apnews.com", "bbc.com", "bbc.co.uk", "nytimes.com", "theguardian.com", "washingtonpost.com",
  "bloomberg.com", "ft.com", "wsj.com", "economist.com", "cnbc.com", "thehindu.com", "indianexpress.com",
  "hindustantimes.com", "livemint.com", "indiatimes.com", "ndtv.com", "business-standard.com", "techcrunch.com",
  "theverge.com", "wired.com", "arstechnica.com", "engadget.com", "zdnet.com", "wikipedia.org", "britannica.com",
];
/** 4: blogs and tutorial sites, whatever the AI said. */
const BLOGS = ["medium.com", "substack.com", "dev.to", "hashnode.dev", "hashnode.com", "blogspot.com", "wordpress.com", "tumblr.com", "geeksforgeeks.org"];

const on = (host: string, domains: string[]) => domains.some((d) => host === d || host.endsWith(`.${d}`));

/** The lower-case host of an https URL (no "www."), or null for anything else. */
export function httpsHost(url: string): string | null {
  try {
    const u = new URL(url.trim());
    return u.protocol === "https:" && u.hostname.includes(".") ? u.hostname.toLowerCase().replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}

export const isDroppedHost = (host: string) => on(host, DROPPED);

/** The source's tier: known sites by these lists; any other site keeps the AI's tier. */
export function tierOf(host: string, aiTier: number): Tier {
  if (/\.(gov|mil)(\.[a-z]{2})?$/.test(host) || /\.nic\.in$/.test(host) || host.endsWith(".int") || on(host, OFFICIAL)) return 1;
  if (/^(docs|developer|developers)\./.test(host) || host === "learn.microsoft.com") return 1;
  if (on(host, PAPERS) || /\.(edu|ac\.[a-z]{2})$/.test(host)) return 2;
  if (on(host, BLOGS)) return 4;
  if (on(host, NEWS)) return 3;
  return Math.min(4, Math.max(1, Math.round(aiTier))) as Tier;
}

/** "2025", "2025-03" or "2025-03-14" → the last day it can mean (so a year-only date is read kindly); else null. */
export function lastDayOf(date: string): Date | null {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(date.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = m[2] ? Number(m[2]) : 12;
  const d = m[3] ? Number(m[3]) : new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const out = new Date(Date.UTC(y, mo - 1, d));
  return Number.isNaN(out.getTime()) || mo < 1 || mo > 12 ? null : out;
}

const newest = (dates: string[]) =>
  dates.map((d) => ({ d, t: lastDayOf(d)?.getTime() ?? -Infinity })).reduce((a, b) => (b.t > a.t ? b : a), { d: "", t: -Infinity });

/** Sources first by tier, then newest first; an undated source after the dated ones of its tier. */
export function rankSources<T extends Pick<Source, "tier" | "date">>(sources: T[]): T[] {
  const time = (s: T) => lastDayOf(s.date)?.getTime() ?? -Infinity;
  return sources.toSorted((a, b) => a.tier - b.tier || time(b) - time(a));
}

export const MAX_FACTS = 15;
export const MAX_SOURCES = 15;
export const MAX_ANGLES = 5;
/** Fewer sourced facts than this and the brief is low confidence: the script stays general. */
export const MIN_FACTS = 3;

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, " ").trim();

export interface CleanOptions {
  mode: "topic" | "trend";
  now: Date;
  freshDays: number;
}

/**
 * The brief to save: https sources only, no social or video sites, ranked and capped; facts and myths keep only
 * sources that stayed (and go without one); a fact older than `freshDays` is `dated`; fewer than MIN_FACTS facts
 * means low confidence whatever the AI said.
 */
export function cleanBrief(raw: ResearchBriefRaw, { mode, now, freshDays }: CleanOptions): ResearchBrief {
  const seenUrl = new Set<string>();
  const seenId = new Set<string>();
  const kept: Source[] = [];
  for (const s of raw.sources) {
    const host = httpsHost(s.url);
    if (!host || isDroppedHost(host) || seenUrl.has(s.url.trim()) || seenId.has(s.id)) continue;
    seenUrl.add(s.url.trim());
    seenId.add(s.id);
    kept.push({ ...s, url: s.url.trim(), publisher: s.publisher.trim() || host, tier: tierOf(host, s.tier) });
  }
  const sources = rankSources(kept).slice(0, MAX_SOURCES);
  const byId = new Map(sources.map((s) => [s.id, s]));
  const keep = (ids: string[]) => [...new Set(ids)].filter((id) => byId.has(id));

  const cutoff = now.getTime() - freshDays * 86_400_000;
  const seenFact = new Set<string>();
  const facts: ResearchBrief["facts"] = [];
  for (const f of raw.facts) {
    const sourceIds = keep(f.sourceIds);
    const k = key(f.text);
    if (sourceIds.length === 0 || !k || seenFact.has(k)) continue;
    seenFact.add(k);
    // A fact's own date, else its newest source's.
    const date = f.date.trim() || newest(sourceIds.map((id) => byId.get(id)!.date)).d;
    const when = lastDayOf(date);
    facts.push({ ...f, text: f.text.trim(), sourceIds, date, dated: when !== null && when.getTime() < cutoff });
  }
  const capped = facts.slice(0, MAX_FACTS);

  const seenAngle = new Set<string>();
  const angles = raw.angles.filter((a) => {
    const k = key(a.title);
    return k && !seenAngle.has(k) && seenAngle.add(k);
  });

  return {
    ...raw,
    mode,
    topic: raw.topic.trim(),
    whyNow: mode === "trend" ? raw.whyNow.trim() : "",
    sources,
    facts: capped,
    myths: raw.myths.flatMap((m) => {
      const ids = keep(m.sourceIds);
      return ids.length ? [{ ...m, sourceIds: ids }] : [];
    }),
    angles: angles.slice(0, MAX_ANGLES),
    confidence: capped.length < MIN_FACTS ? "low" : raw.confidence,
    fresh: !capped.some((f) => f.dated),
    dropped: { facts: raw.facts.length - capped.length, sources: raw.sources.length - sources.length },
    at: now.toISOString(),
  };
}

/** The brief as prompt text: facts with their sources, angles, myths, and what to do at low confidence. */
export function briefText(b: ResearchBrief): string {
  const src = new Map(b.sources.map((s) => [s.id, s]));
  const cite = (ids: string[]) =>
    ids.map((id) => src.get(id)).filter((s) => s !== undefined).map((s) => `${s.publisher}${s.date ? ` ${s.date}` : ""} ${s.url}`).join("; ");
  const lines = [
    `Topic: ${b.topic}`,
    b.whyNow ? `Why now: ${b.whyNow}` : "",
    `Summary: ${b.summary}`,
    `Confidence: ${b.confidence}${b.confidence === "low" ? " (few sourced facts: keep the script general and claim nothing the facts below don't support)" : ""}`,
    "",
    "Facts (id: text [kind] — sources):",
    ...(b.facts.length ? b.facts.map((f) => `${f.id}: ${f.text} [${f.kind}${f.dated ? ", dated: may be out of date" : ""}] — ${cite(f.sourceIds)}`) : ["(none)"]),
  ];
  if (b.timeline.length) lines.push("", "Timeline:", ...b.timeline.map((t) => `- ${t.when}: ${t.what}`));
  if (b.angles.length) lines.push("", "Angles (id: title — hook — why):", ...b.angles.map((a) => `${a.id}: ${a.title} — ${a.hook} — ${a.why}`));
  if (b.myths.length) lines.push("", "Myths:", ...b.myths.map((m) => `- Myth: ${m.myth} Truth: ${m.truth} — ${cite(m.sourceIds)}`));
  if (b.openQuestions.length) lines.push("", "Not settled (never state these as fact):", ...b.openQuestions.map((q) => `- ${q}`));
  return lines.filter((l, i, all) => l !== "" || all[i - 1] !== "").join("\n").trim();
}
