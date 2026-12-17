import assert from "node:assert/strict";
import test from "node:test";
import { normalizePathname, protectedPageForPath, protectedPagePaths } from "./routes.ts";

test("every protected path resolves to its page", () => {
  for (const [page, path] of Object.entries(protectedPagePaths)) assert.equal(protectedPageForPath(path), page);
});

test("a trailing slash resolves to the same page", () => {
  assert.equal(protectedPageForPath("/app/map/"), "map");
  assert.equal(protectedPageForPath("/app/activity//"), "activity");
  assert.equal(protectedPageForPath("/app/profile/"), "profile");
});

test("unknown paths fall back to the dashboard", () => {
  assert.equal(protectedPageForPath("/"), "home");
  assert.equal(protectedPageForPath("/app/unknown"), "home");
});

test("normalizing keeps the root path", () => {
  assert.equal(normalizePathname("/"), "/");
  assert.equal(normalizePathname("///"), "/");
  assert.equal(normalizePathname("/app/"), "/app");
});
