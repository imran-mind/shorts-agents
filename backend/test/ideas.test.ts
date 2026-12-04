import assert from "node:assert/strict";
import { test } from "node:test";
import { addIdeas, deleteIdea, editIdea, ideasBetween, markIdea, moveToNextDay, nextDay, pickForDay, validDate } from "../src/lib/ideas.ts";
import type { Ideas } from "../src/lib/schemas.ts";

const NOW = new Date("2026-12-04T10:00:00Z");
const ids = () => {
  let n = 0;
  return () => `i${++n}`;
};

test("dates: real days only; the next day rolls months and years", () => {
  assert.ok(validDate("2026-12-05"));
  for (const bad of ["2026-02-30", "2026-13-01", "05-12-2026", "tomorrow", ""]) assert.equal(validDate(bad), false, bad);
  assert.equal(nextDay("2026-12-31"), "2027-01-01");
  assert.equal(nextDay("2028-02-28"), "2028-02-29");
});

test("addIdeas: one per line, trimmed, blanks and repeats skipped", () => {
  const { list, added } = addIdeas([], "2026-12-05", "  What is a REST API \n\nwhat is a rest api\nWhy Docker images get big\r\n", NOW, ids());
  assert.deepEqual(added.map((i) => i.text), ["What is a REST API", "Why Docker images get big"]);
  assert.ok(list.every((i) => i.status === "queued" && i.date === "2026-12-05" && i.added === NOW.toISOString()));
  // The same idea on another day is fine.
  assert.equal(addIdeas(list, "2026-12-06", "What is a REST API", NOW, ids()).added.length, 1);
  assert.equal(addIdeas(list, "2026-12-05", "WHAT IS A REST API", NOW, ids()).added.length, 0);
  assert.throws(() => addIdeas([], "2026-12-05", " \n ", NOW), /at least one idea/);
  assert.throws(() => addIdeas([], "12/05", "x", NOW), /isn't a date/);
  assert.throws(() => addIdeas([], "2026-12-05", "x".repeat(301), NOW), /at most 300/);
});

test("edit and delete: only ideas that haven't started", () => {
  let list: Ideas = addIdeas([], "2026-12-05", "one\ntwo", NOW, ids()).list;
  list = editIdea(list, "i1", { text: "  one, better  " });
  assert.equal(list[0]?.text, "one, better");
  list = editIdea(list, "i2", { date: "2026-12-07" });
  assert.equal(list[1]?.date, "2026-12-07");
  assert.throws(() => editIdea(list, "i1", { text: " " }), /can't be empty/);
  assert.throws(() => editIdea(list, "nope", { text: "x" }), /gone/);

  list = markIdea(list, "i1", { status: "making", runId: "2026-12-05" });
  assert.throws(() => editIdea(list, "i1", { text: "x" }), /making; only waiting ideas can be changed/);
  assert.throws(() => deleteIdea(list, "i1"), /only waiting ideas can be deleted/);
  assert.deepEqual(deleteIdea(list, "i2").map((i) => i.id), ["i1"]);
});

test("pickForDay: up to the cap, in order; the rest move to the next day once", () => {
  let list: Ideas = addIdeas([], "2026-12-05", "a\nb\nc\nd\ne", NOW, ids()).list;
  list = markIdea(list, "i2", { status: "made" }); // already made: not picked again
  const { today, moveOn } = pickForDay(list, "2026-12-05", 3);
  assert.deepEqual(today.map((i) => i.text), ["a", "c", "d"]);
  assert.deepEqual(moveOn.map((i) => i.text), ["e"]);
  list = moveToNextDay(list, moveOn.map((i) => i.id));
  assert.deepEqual(list.find((i) => i.text === "e"), { ...list.find((i) => i.text === "e")!, date: "2026-12-06", movedFrom: "2026-12-05" });
  // Moving again keeps where it first came from.
  list = moveToNextDay(list, ["i5"]);
  assert.deepEqual([list[4]?.date, list[4]?.movedFrom], ["2026-12-07", "2026-12-05"]);
  assert.deepEqual(pickForDay(list, "2026-12-09", 3), { today: [], moveOn: [] });
});

test("ideasBetween: a window of days", () => {
  const list = addIdeas(addIdeas([], "2026-12-01", "old", NOW, ids()).list, "2026-12-10", "later", NOW, () => "x").list;
  assert.deepEqual(ideasBetween(list, "2026-12-04", 7).map((i) => i.text), ["later"]);
  assert.deepEqual(ideasBetween(list, "2026-11-30", 3).map((i) => i.text), ["old"]);
});
