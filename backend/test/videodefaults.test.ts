import assert from "node:assert/strict";
import { test } from "node:test";
import { videoDefaults } from "../src/lib/videodefaults.ts";

test("E58 S58.4: none ticked stays none; unknown values get the usual ones", () => {
  const d = videoDefaults({ seconds: 55, aspect: "16:9", editStyle: "x", captions: "pop", theme: "warm", platforms: [] });
  assert.deepEqual(d, { seconds: 60, theme: "bright", captions: "pop", editing: "clean", layout: "desktop", platforms: [] });
});
