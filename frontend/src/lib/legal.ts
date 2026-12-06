// The public pages (E17): privacy and terms open from any hash, signed in or not.
export type LegalPageId = "privacy" | "terms";

/** "#/privacy" → "privacy", "#/terms?x" → "terms", anything else → null. */
export function legalPageOf(hash: string): LegalPageId | null {
  const m = /^#\/(privacy|terms)(?:[?/]|$)/.exec(hash);
  return (m?.[1] as LegalPageId | undefined) ?? null;
}
