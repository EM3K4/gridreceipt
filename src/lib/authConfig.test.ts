import assert from "node:assert/strict";
import test from "node:test";
import { isGoogleAuthEnabled, safeRedirectOrigin } from "./authConfig.ts";

test("Google sign-in is off unless the flag is exactly true", () => {
  assert.equal(isGoogleAuthEnabled(undefined), false);
  assert.equal(isGoogleAuthEnabled(null), false);
  assert.equal(isGoogleAuthEnabled(""), false);
  assert.equal(isGoogleAuthEnabled("false"), false);
  assert.equal(isGoogleAuthEnabled("1"), false);
  assert.equal(isGoogleAuthEnabled("yes"), false);
  assert.equal(isGoogleAuthEnabled("truthy"), false);
  assert.equal(isGoogleAuthEnabled("true"), true);
  assert.equal(isGoogleAuthEnabled(" TRUE "), true);
});

test("the OAuth return address is an https origin, or http on localhost", () => {
  assert.equal(safeRedirectOrigin("https://gridreceipt.example"), "https://gridreceipt.example");
  assert.equal(safeRedirectOrigin("https://gridreceipt.example/some/path?x=1#y"), "https://gridreceipt.example");
  assert.equal(safeRedirectOrigin("http://localhost:5173"), "http://localhost:5173");
  assert.equal(safeRedirectOrigin("http://127.0.0.1:5173"), "http://127.0.0.1:5173");
  assert.equal(safeRedirectOrigin("http://gridreceipt.example"), null);
  assert.equal(safeRedirectOrigin("javascript:alert(1)"), null);
  assert.equal(safeRedirectOrigin("data:text/html,x"), null);
  assert.equal(safeRedirectOrigin("//evil.example"), null);
  assert.equal(safeRedirectOrigin("not a url"), null);
  assert.equal(safeRedirectOrigin(""), null);
});
