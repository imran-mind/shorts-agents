import assert from "node:assert/strict";
import { test } from "node:test";
import { areaOf, dashboardPageOf, dashboardPath, legacyHashTarget, loginFor, safeNext } from "./paths.ts";

test("paths: each pathname belongs to one area; unknown paths are null", () => {
  assert.equal(areaOf("/"), "landing");
  assert.equal(areaOf(""), "landing");
  assert.equal(areaOf("/login"), "login");
  assert.equal(areaOf("/login/"), "login");
  assert.equal(areaOf("/signup"), "signup");
  assert.equal(areaOf("/privacy"), "privacy");
  assert.equal(areaOf("/terms"), "terms");
  assert.equal(areaOf("/dashboard"), "dashboard");
  assert.equal(areaOf("/dashboard/"), "dashboard");
  assert.equal(areaOf("/dashboard/profile"), "dashboard");
  for (const p of ["/x", "/dashboard/a/b", "/loginx", "/api/state", "/dashboardx"]) assert.equal(areaOf(p), null, p);
});

test("paths: the dashboard page and its address", () => {
  assert.equal(dashboardPageOf("/dashboard/drafts"), "drafts");
  assert.equal(dashboardPageOf("/dashboard"), "");
  assert.equal(dashboardPath("drafts", { ep: "e04" }), "/dashboard/drafts?ep=e04");
  assert.equal(dashboardPath("runs"), "/dashboard/runs");
});

test("paths: old hash addresses move to their new paths", () => {
  assert.equal(legacyHashTarget("#/profile?youtube=connected"), "/dashboard/profile?youtube=connected");
  assert.equal(legacyHashTarget("#/runs"), "/dashboard/runs");
  assert.equal(legacyHashTarget("#/"), "/dashboard");
  assert.equal(legacyHashTarget("#/privacy"), "/privacy");
  assert.equal(legacyHashTarget("#/terms"), "/terms");
  for (const h of ["", "#features", "#how-it-works", "#"]) assert.equal(legacyHashTarget(h), null, h);
});

test("paths: after sign-in, only a dashboard path is followed", () => {
  assert.equal(safeNext("/dashboard/drafts?ep=e04"), "/dashboard/drafts?ep=e04");
  assert.equal(safeNext("/dashboard"), "/dashboard");
  for (const n of [null, "", "https://evil.example", "//evil.example", "/login", "/dashboardx", "/dashboard\\..", "javascript:alert(1)"]) assert.equal(safeNext(n), "/dashboard", String(n));
  assert.equal(loginFor("/dashboard/profile", "?youtube=connected"), "/login?next=%2Fdashboard%2Fprofile%3Fyoutube%3Dconnected");
  assert.equal(loginFor("/dashboard", ""), "/login");
});

test("S36.9: the approval email's link survives sign-in", () => {
  const login = loginFor("/dashboard/li-review", "?post=0123456789abcdef&refine=1");
  assert.equal(login, "/login?next=%2Fdashboard%2Fli-review%3Fpost%3D0123456789abcdef%26refine%3D1");
  assert.equal(safeNext(new URLSearchParams(login.split("?")[1]).get("next")), "/dashboard/li-review?post=0123456789abcdef&refine=1");
});
