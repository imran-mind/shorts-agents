// E45 S45.5 (#159): the one date and time helper of the new app: "Thu 24 Dec, 7:00 PM".
export type Clock = "12" | "24";

const parts = (at: Date, timeZone: string | undefined) =>
  Object.fromEntries(new Intl.DateTimeFormat("en-US", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hourCycle: "h23", ...(timeZone ? { timeZone } : {}) }).formatToParts(at).map((p) => [p.type, p.value]));

export function timeText(hhmm: string, clock: Clock): string {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  const mm = String(m).padStart(2, "0");
  return clock === "24" ? `${String(h).padStart(2, "0")}:${mm}` : `${h % 12 || 12}:${mm} ${h < 12 ? "AM" : "PM"}`;
}

/** An instant in a time zone ("auto" = this device's). */
export function whenText(at: Date | string, clock: Clock, zone = "auto"): string {
  const p = parts(new Date(at), zone === "auto" ? undefined : zone);
  return `${p.weekday} ${p.day} ${p.month}, ${timeText(`${p.hour}:${p.minute}`, clock)}`;
}

/** "Fri 25 Dec". */
export const dayText = (day: string): string => whenText(`${day}T12:00:00Z`, "24", "UTC").split(",")[0]!;

/** A post's own day ("2026-12-24") and time ("19:00"), as written: no zone moves it. */
export const dayTimeText = (day: string, hhmm: string, clock: Clock): string => whenText(`${day}T12:00:00Z`, clock, "UTC").split(",")[0] + `, ${timeText(hhmm, clock)}`;
