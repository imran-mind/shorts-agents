// S52.1 (#203): only this dashboard's own screens are returned to.
import assert from "node:assert/strict";
import { test } from "node:test";
import { backCookie, backWith, readBack, safeBack } from "../src/lib/backpath.ts";

test("back path: own screens only", () => {
  assert.equal(safeBack("/dashboard/create?set=a&step=time"), "/dashboard/create?set=a&step=time");
  for (const bad of ["https://evil.example", "//evil.example", "/dashboard//x", "/api/logout", "/dashboard/x y"]) assert.equal(safeBack(bad), null, bad);
  assert.equal(readBack(backCookie("/dashboard/accounts", false).split(";")[0]), "/dashboard/accounts");
  assert.equal(backWith("/dashboard/accounts", "connected", "youtube"), "/dashboard/accounts?connected=youtube");
});
