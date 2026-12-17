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

test("email code failures get specific messages from the error code", () => {
  const withCode = (message: string, code: string) => Object.assign(new Error(message), { code });
  assert.match(messageForAuthError(withCode("Token has expired or is invalid", "otp_expired")), /incorrect or has expired/);
  assert.match(messageForAuthError(new Error("Token has expired or is invalid")), /incorrect or has expired/);
  assert.match(messageForAuthError(withCode("email rate limit exceeded", "over_email_send_rate_limit")), /wait a few minutes/);
  assert.match(messageForAuthError(withCode("Email address \"x\" is invalid", "email_address_invalid")), /can't be used/);
  assert.match(messageForAuthError(withCode("Signups not allowed for otp", "signup_disabled")), /not available/);
  assert.match(messageForAuthError(withCode("Unsupported provider: provider is not enabled", "provider_disabled")), /Google sign-in isn't available/);
  assert.match(messageForAuthError(withCode("Email logins are disabled", "email_provider_disabled")), /Email sign-in is not available/);
  assert.match(messageForAuthError(withCode("Password should be at least 8 characters", "weak_password")), /stronger password/);
  assert.match(messageForAuthError(withCode("User already registered", "user_already_exists")), /already exists/);
});

test("the server's resend cooldown is described without its raw wording", () => {
  const message = messageForAuthError(new Error("For security purposes, you can only request this after 41 seconds."));
  assert.equal(message, "Please wait a moment before requesting another code.");
  assert.doesNotMatch(message, /security purposes|41/);
});

test("code failures never show the server's raw wording", () => {
  const raw = Object.assign(new Error("duplicate key value violates unique constraint users_email_key"), { code: "unexpected_failure" });
  assert.equal(messageForAuthError(raw), "We couldn't complete that request. Please try again.");
  assert.doesNotMatch(messageForAuthError(Object.assign(new Error("Token has expired or is invalid"), { code: "otp_expired" })), /Token/);
});

test("a sign-in code error is not mistaken for a network problem", () => {
  assert.doesNotMatch(messageForAuthError(Object.assign(new Error("Token has expired or is invalid"), { code: "otp_expired" })), /reach GridReceipt/);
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
