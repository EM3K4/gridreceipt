import assert from "node:assert/strict";
import test from "node:test";
import { messageForCallbackError, parseAuthCallbackError, urlWithoutCallbackError } from "./oauthCallback.ts";

test("no callback parameters means no error", () => {
  assert.equal(parseAuthCallbackError("", ""), null);
  assert.equal(parseAuthCallbackError("?tab=reports", "#section"), null);
  assert.equal(parseAuthCallbackError("?code=abc", ""), null);
});

test("errors are read from the query string and from the fragment", () => {
  assert.deepEqual(parseAuthCallbackError("?error=access_denied&error_code=bad_oauth_callback", ""), { error: "access_denied", code: "bad_oauth_callback" });
  assert.deepEqual(parseAuthCallbackError("", "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid"), { error: "access_denied", code: "otp_expired" });
});

test("the query string wins when both are present", () => {
  assert.deepEqual(parseAuthCallbackError("?error=server_error", "#error=access_denied"), { error: "server_error", code: null });
});

test("a description alone still counts as an error and is never kept", () => {
  const parsed = parseAuthCallbackError("?error_description=%3Cscript%3Ealert(1)%3C%2Fscript%3E", "");
  assert.deepEqual(parsed, { error: null, code: null });
  assert.doesNotMatch(JSON.stringify(parsed), /script/);
});

test("values that are not short plain tokens are dropped", () => {
  assert.deepEqual(parseAuthCallbackError("?error=" + encodeURIComponent("<img src=x>") + "&error_code=" + "a".repeat(65), ""), { error: null, code: null });
  assert.deepEqual(parseAuthCallbackError("?error=ACCESS_DENIED", ""), { error: "access_denied", code: null });
});

test("messages are fixed wording and never echo the URL", () => {
  assert.match(messageForCallbackError({ error: "access_denied", code: null }), /cancelled/);
  assert.match(messageForCallbackError({ error: "access_denied", code: "otp_expired" }), /expired or was already used/);
  assert.match(messageForCallbackError({ error: "server_error", code: "provider_disabled" }), /isn't available/);
  assert.match(messageForCallbackError({ error: "server_error", code: "signup_disabled" }), /not available/);
  assert.match(messageForCallbackError({ error: "server_error", code: "identity_already_exists" }), /already linked/);
  assert.match(messageForCallbackError({ error: null, code: "flow_state_expired" }), /different browser/);
  assert.match(messageForCallbackError({ error: null, code: "bad_code_verifier" }), /different browser/);
  assert.match(messageForCallbackError({ error: "weird", code: "weird" }), /could not be completed/);
  assert.match(messageForCallbackError({ error: null, code: null }), /could not be completed/);
});

test("callback parameters are removed from the address bar and everything else is kept", () => {
  assert.equal(urlWithoutCallbackError("https://app.example/?error=access_denied&error_code=x&error_description=y"), "/");
  assert.equal(urlWithoutCallbackError("https://app.example/reports?tab=a&error=access_denied"), "/reports?tab=a");
  assert.equal(urlWithoutCallbackError("https://app.example/#error=access_denied&error_code=otp_expired&error_description=gone"), "/");
  assert.equal(urlWithoutCallbackError("https://app.example/path?x=1#keep=1&error=access_denied"), "/path?x=1#keep=1");
  assert.equal(urlWithoutCallbackError("https://app.example/path?x=1#section"), "/path?x=1#section");
});
