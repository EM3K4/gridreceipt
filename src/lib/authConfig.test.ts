import assert from "node:assert/strict";
import test from "node:test";
import { isGoogleAuthEnabled, isLikelyInAppBrowser, safeRedirectOrigin } from "./authConfig.ts";

test("embedded in-app browsers are detected, ordinary browsers are not", () => {
  const facebook = "Mozilla/5.0 (Linux; Android 13; SM-A135F) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/440.0.0.0;]";
  const instagram = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21C62 Instagram 320.0.0";
  const androidWebView = "Mozilla/5.0 (Linux; Android 13; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36";
  const chrome = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
  const safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1";
  const desktop = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
  for (const ua of [facebook, instagram, androidWebView]) assert.equal(isLikelyInAppBrowser(ua), true, ua);
  for (const ua of [chrome, safari, desktop]) assert.equal(isLikelyInAppBrowser(ua), false, ua);
  assert.equal(isLikelyInAppBrowser(""), false);
  assert.equal(isLikelyInAppBrowser(null), false);
  assert.equal(isLikelyInAppBrowser(undefined), false);
});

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
