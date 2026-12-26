// S48.1 (#175): every point has a source or is the user's own words, and no link is invented.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { IdeaSet } from "../src/api/types.ts";
import { sourcedPoints } from "../src/lib/planjob.ts";

const set = (sources: IdeaSet["sources"] = []) => ({ idea: "scales", sources }) as unknown as IdeaSet;
const point = (links: string[], own = false) => ({ text: "p", links, own });

test("plan: web links must open; a web point without one is left out", async () => {
  const get = async (u: URL) => ({ status: u.hostname === "example.com" ? 200 : 404, type: "text/html", body: "" });
  const got = await sourcedPoints(set(), [point(["https://example.com/a", "https://made-up.example.org/b", "http://example.com/x"]), point(["https://made-up.example.org/b"]), point([], true)], get);
  assert.deepEqual(got.map((p) => [p.links, p.own]), [[["https://example.com/a"], false], [[], true]]);
});

test("plan: with the user's sources only their links are kept", async () => {
  const got = await sourcedPoints(set([{ kind: "article", name: "a", url: "https://example.com/a", text: "t" }]), [point(["https://example.com/a", "https://other.example.com/"])]);
  assert.deepEqual(got[0]!.links, ["https://example.com/a"]);
});
