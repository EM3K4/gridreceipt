import assert from "node:assert/strict";
import test from "node:test";
import { messageForAuthError } from "./authMessages.ts";
import { RequestTimeoutError } from "./fetchTimeout.ts";
import { initialsFor } from "./initials.ts";

test("known sign-in failures get specific messages", () => {
  assert.match(messageForAuthError(new Error("Invalid login credentials")), /not recognized/);
  assert.match(messageForAuthError(new Error("Email not confirmed")), /Confirm your email/);
  assert.match(messageForAuthError(new Error("User already registered")), /already exists/);
  assert.match(messageForAuthError(new Error("email rate limit exceeded")), /Too many attempts/);
});

test("connection problems and timeouts are described as such", () => {
  assert.match(messageForAuthError(new TypeError("Failed to fetch")), /reach GridReceipt/);
  assert.match(messageForAuthError(new RequestTimeoutError()), /took too long/);
});

test("only weak-password errors are described as a password problem", () => {
  assert.match(messageForAuthError(new Error("Password should be at least 8 characters")), /stronger password/);
  assert.match(messageForAuthError(new Error("Password is known to be weak and easy to guess")), /stronger password/);
  assert.doesNotMatch(messageForAuthError(new Error("New password should be different from the old password")), /stronger password/);
});

test("unknown or non-Error failures never leak raw internals", () => {
  assert.equal(messageForAuthError(new Error("relation \"x\" does not exist")), "We couldn't complete that request. Please try again.");
  assert.equal(messageForAuthError("boom"), "We couldn't complete that request. Please try again.");
});

test("avatar initials come from the display name", () => {
  assert.equal(initialsFor("Amina Bello"), "AB");
  assert.equal(initialsFor("amina"), "AM");
  assert.equal(initialsFor("  Chidi  Okafor  Eze "), "CE");
  assert.equal(initialsFor(""), "GR");
  assert.equal(initialsFor(undefined), "GR");
});
