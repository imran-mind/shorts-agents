// Publishing slots: "Mon 19:00" entries in the configured timezone → the next free slot as a UTC instant.
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The timezone's offset from UTC in minutes at a given instant (e.g. +330 for Asia/Kolkata). */
export function tzOffsetMinutes(timeZone: string, at: Date): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!, +parts.second!);
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** The UTC instant of a wall-clock time in a timezone. */
export function zonedTime(timeZone: string, y: number, m: number, d: number, hh: number, mm: number): Date {
  const guess = Date.UTC(y, m, d, hh, mm);
  const first = guess - tzOffsetMinutes(timeZone, new Date(guess)) * 60000;
  // Second pass settles DST edges.
  return new Date(guess - tzOffsetMinutes(timeZone, new Date(first)) * 60000);
}

export function parseSlot(entry: string): { day: number; hh: number; mm: number } {
  const m = /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\s+(\d{1,2}):(\d{2})$/.exec(entry.trim());
  if (!m) throw new Error(`publish.schedule entry "${entry}" must look like "Mon 19:00"`);
  return { day: DAYS.indexOf(m[1] as string), hh: Number(m[2]), mm: Number(m[3]) };
}

/**
 * The first schedule slot after `now` (plus `leadMinutes`), not before `notBefore`, and not already taken.
 * Slots are compared by their exact instant.
 */
export function nextSlot(
  schedule: string[],
  timeZone: string,
  now: Date,
  opts: { notBefore?: string | null; taken?: Date[]; leadMinutes?: number } = {},
): Date {
  if (!schedule.length) throw new Error("publish.schedule is empty");
  const slots = schedule.map(parseSlot);
  const earliest = Math.max(now.getTime() + (opts.leadMinutes ?? 60) * 60000, opts.notBefore ? new Date(opts.notBefore).getTime() : 0);
  const taken = new Set((opts.taken ?? []).map((d) => d.getTime()));
  const offset = tzOffsetMinutes(timeZone, new Date(earliest));
  const local = new Date(earliest + offset * 60000); // wall clock in the zone, read with UTC getters
  for (let add = 0; add < 7 * 60; add++) {
    const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + add));
    const candidates = slots
      .filter((s) => s.day === day.getUTCDay())
      .map((s) => zonedTime(timeZone, day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), s.hh, s.mm))
      .sort((a, b) => a.getTime() - b.getTime());
    for (const c of candidates) if (c.getTime() >= earliest && !taken.has(c.getTime())) return c;
  }
  throw new Error("No free publishing slot in the next 60 weeks");
}

/** "Wed 9 Dec, 19:00" in the zone, for messages. */
export const slotLabel = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);

/** Slots already used by posted (or packed) episodes. */
export const takenSlots = (posted: { postAt?: string }[]): Date[] =>
  posted.flatMap((p) => (p.postAt && !Number.isNaN(Date.parse(p.postAt)) ? [new Date(p.postAt)] : []));

/** The publishing slot for a new episode: at least 30 min from now, never before notBefore, not taken. */
export const publishSlot = (
  publish: { schedule: string[]; timezone: string; notBefore: string | null },
  posted: { postAt?: string }[],
  now: Date,
): Date => nextSlot(publish.schedule, publish.timezone, now, { notBefore: publish.notBefore, taken: takenSlots(posted), leadMinutes: 30 });
