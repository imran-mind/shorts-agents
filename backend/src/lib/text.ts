// Text helpers for comparing titles and topics.

const STOP = new Set(
  ("a an and are as at be but by can do does for from how i in is it its my of on or so that the this to " +
    "was what when where which who why will with you your yours").split(" "),
);

/** Lower-case content words, with a plain plural "s" removed ("phones" → "phone"). */
export function words(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().normalize("NFKD").match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (STOP.has(raw) || raw.length < 2) continue;
    out.add(raw.length > 3 && raw.endsWith("s") && !raw.endsWith("ss") ? raw.slice(0, -1) : raw);
  }
  return out;
}

/** Text for duplicate checks: lower case, letters/digits only, single spaces. */
export const normalise = (text: string) =>
  text.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Two topics are the same if equal after normalising, or if either mostly contains the other. */
export const sameTopic = (a: string, b: string) =>
  normalise(a) === normalise(b) || matchesTopic(a, b, 0.8) || matchesTopic(b, a, 0.8);

/** True when at least `share` of the topic's content words appear in the title. */
export function matchesTopic(title: string, topic: string, share = 0.6): boolean {
  const need = words(topic);
  if (need.size === 0) return false;
  const have = words(title);
  let hits = 0;
  for (const w of need) if (have.has(w)) hits++;
  return hits / need.size >= share;
}
