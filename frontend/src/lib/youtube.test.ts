import assert from "node:assert/strict";
import { test } from "node:test";
import type { GoogleApp } from "@contract";
import { youtubeLine } from "./youtube.ts";

const app = (shared: boolean, own: boolean): GoogleApp => ({ own: { oauth: own, apiKey: false }, redirectUri: "x", shared, using: own ? "own" : shared ? "shared" : null });

test("youtubeLine: the site's app needs no keys; the user's own app is named; no app asks for keys", () => {
  assert.match(youtubeLine(app(true, false), false), /No keys needed/);
  assert.equal(youtubeLine(app(true, false), true), "YouTube connected with the site's app");
  assert.equal(youtubeLine(app(true, true), true), "YouTube connected with your own Google app");
  assert.equal(youtubeLine(app(true, true), false), "Your YouTube app is saved: press Connect YouTube");
  assert.equal(youtubeLine(app(false, false), false), "Add your YouTube app keys, then press Connect YouTube");
  assert.equal(youtubeLine(undefined, false), "Add your YouTube app keys, then press Connect YouTube");
});
