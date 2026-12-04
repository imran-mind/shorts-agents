// The owner's video ideas, planned by date. Pure functions; the dashboard and `autorun` save the results.
import { randomUUID } from "node:crypto";
import type { Idea, Ideas } from "./schemas.ts";

export const MAX_IDEA = 300;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A YYYY-MM-DD date that really exists (2026-02-30 doesn't). */
export function validDate(date: string): boolean {
  if (!DAY.test(date)) return false;
  const d = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

/** The day after `date` (YYYY-MM-DD). */
export function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const norm = (t: string) => t.trim().replace(/\s+/g, " ");
const same = (a: string, b: string) => norm(a).toLowerCase() === norm(b).toLowerCase();

/** Adds one idea per non-empty line to `date`; skips lines already planned for that date. Returns the list and how many were added. */
export function addIdeas(list: Ideas, date: string, text: string, now: Date, newId: () => string = randomUUID): { list: Ideas; added: Idea[] } {
  if (!validDate(date)) throw new Error(`"${date}" isn't a date (YYYY-MM-DD)`);
  const lines = text.split(/\r?\n/).map(norm).filter(Boolean);
  if (!lines.length) throw new Error("Write at least one idea");
  const tooLong = lines.find((l) => l.length > MAX_IDEA);
  if (tooLong) throw new Error(`An idea can be at most ${MAX_IDEA} characters: "${tooLong.slice(0, 40)}…"`);
  const added: Idea[] = [];
  for (const t of lines) {
    if ([...list, ...added].some((i) => i.date === date && same(i.text, t))) continue;
    added.push({ id: newId(), date, text: t, status: "queued", added: now.toISOString() });
  }
  return { list: [...list, ...added], added };
}

function queuedOnly(list: Ideas, id: string, what: string): Idea {
  const idea = list.find((i) => i.id === id);
  if (!idea) throw new Error("That idea is gone (deleted or edited elsewhere)");
  if (idea.status !== "queued") throw new Error(`"${idea.text}" is ${idea.status}; only waiting ideas can be ${what}`);
  return idea;
}

/** New words, or a new date, for an idea that hasn't been started. */
export function editIdea(list: Ideas, id: string, change: { text?: string; date?: string }): Ideas {
  queuedOnly(list, id, "changed");
  const text = change.text === undefined ? undefined : norm(change.text);
  if (text !== undefined && !text) throw new Error("An idea can't be empty; delete it instead");
  if (text && text.length > MAX_IDEA) throw new Error(`An idea can be at most ${MAX_IDEA} characters`);
  if (change.date !== undefined && !validDate(change.date)) throw new Error(`"${change.date}" isn't a date (YYYY-MM-DD)`);
  return list.map((i) => (i.id === id ? { ...i, ...(text ? { text } : {}), ...(change.date ? { date: change.date } : {}) } : i));
}

export function deleteIdea(list: Ideas, id: string): Ideas {
  queuedOnly(list, id, "deleted");
  return list.filter((i) => i.id !== id);
}

/** Ideas for one date, in the order they were added. */
export const ideasFor = (list: Ideas, date: string) => list.filter((i) => i.date === date);

/** Ideas from `from` for `days` days, for the dashboard. */
export function ideasBetween(list: Ideas, from: string, days: number): Ideas {
  let to = from;
  for (let i = 1; i < days; i++) to = nextDay(to);
  return list.filter((i) => i.date >= from && i.date <= to);
}

/** What a scheduled day makes: up to `max` waiting ideas; the rest move on to the next day. */
export function pickForDay(list: Ideas, date: string, max: number): { today: Idea[]; moveOn: Idea[] } {
  const waiting = ideasFor(list, date).filter((i) => i.status === "queued");
  return { today: waiting.slice(0, max), moveOn: waiting.slice(max) };
}

/** Moves ideas to the next day, remembering where they came from. */
export function moveToNextDay(list: Ideas, ids: string[]): Ideas {
  return list.map((i) => (ids.includes(i.id) ? { ...i, movedFrom: i.movedFrom ?? i.date, date: nextDay(i.date) } : i));
}

/** Records how an idea went. */
export function markIdea(list: Ideas, id: string, change: Partial<Pick<Idea, "status" | "runId" | "episode" | "error">>): Ideas {
  return list.map((i) => (i.id === id ? { ...i, ...change } : i));
}
