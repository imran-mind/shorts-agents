import assert from "node:assert/strict";
import { test } from "node:test";
import { planOf } from "../src/lib/plan.ts";

test("E59 S59.1: a plan shows only when it is whole", () => {
  assert.equal(planOf({}), null);
  assert.equal(planOf({ APP_PLAN: '{"name":"[PLAN NAME]"}' }), null);
  assert.equal(planOf({ APP_PLAN: '{"name":"Test","price":"$1","renews":"1 May"}' })!.price, "$1");
});
