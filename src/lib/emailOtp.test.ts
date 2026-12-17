import assert from "node:assert/strict";
import test from "node:test";
import {
  OTP_EXPIRY_SECONDS, OTP_LENGTH, OTP_MAX_WRONG_ATTEMPTS, OTP_RESEND_COOLDOWN_SECONDS, OTP_STORAGE_KEY,
  applyServerCooldown, attemptsExhausted, canResend, clearStoredChallenge, formatCountdown, isCompleteOtp, isExpired,
  isAccountNotFoundError, isInvalidOtpError, isValidEmail, loadStoredChallenge, normalizeEmail, parseRetryAfterSeconds, parseStoredChallenge,
  recordWrongAttempt, sanitizeOtpInput, saveChallenge, secondsUntilExpiry, secondsUntilResend, serializeChallenge,
  sessionStorageOrNull, startChallenge, submitBlockReason,
} from "./emailOtp.ts";

const T0 = 1_800_000_000_000;

test("the constants match the hosted Supabase settings", () => {
  assert.equal(OTP_LENGTH, 6);
  assert.equal(OTP_EXPIRY_SECONDS, 600);
  assert.equal(OTP_RESEND_COOLDOWN_SECONDS, 60);
});

test("emails are trimmed and lower-cased so one address never becomes two accounts", () => {
  assert.equal(normalizeEmail("  Amina.Bello@Example.COM "), "amina.bello@example.com");
  assert.equal(isValidEmail("amina@example.com"), true);
  assert.equal(isValidEmail(" amina@example.com "), true);
  assert.equal(isValidEmail("amina@example"), false);
  assert.equal(isValidEmail("amina example.com"), false);
  assert.equal(isValidEmail(""), false);
});

test("pasted codes are reduced to at most six digits", () => {
  assert.equal(sanitizeOtpInput("123 456"), "123456");
  assert.equal(sanitizeOtpInput("123-456"), "123456");
  assert.equal(sanitizeOtpInput("12a3b4"), "1234");
  assert.equal(sanitizeOtpInput("1234567890"), "123456");
  assert.equal(sanitizeOtpInput(""), "");
  assert.equal(isCompleteOtp("123456"), true);
  assert.equal(isCompleteOtp("12345"), false);
  assert.equal(isCompleteOtp("1234567"), false);
  assert.equal(isCompleteOtp("12345a"), false);
});

test("a code expires after exactly 600 seconds", () => {
  const challenge = startChallenge("a@example.com", "signin", T0);
  assert.equal(isExpired(challenge, T0 + 599_999), false);
  assert.equal(isExpired(challenge, T0 + 600_000), true);
  assert.equal(isExpired(challenge, T0 + 601_000), true);
  assert.equal(secondsUntilExpiry(challenge, T0), 600);
  assert.equal(secondsUntilExpiry(challenge, T0 + 599_001), 1);
  assert.equal(secondsUntilExpiry(challenge, T0 + 600_000), 0);
  assert.equal(secondsUntilExpiry(challenge, T0 + 900_000), 0);
});

test("the resend button unlocks after the 60 second cooldown", () => {
  const challenge = startChallenge("a@example.com", "signin", T0);
  assert.equal(canResend(challenge, T0), false);
  assert.equal(secondsUntilResend(challenge, T0), 60);
  assert.equal(canResend(challenge, T0 + 59_999), false);
  assert.equal(secondsUntilResend(challenge, T0 + 59_001), 1);
  assert.equal(canResend(challenge, T0 + 60_000), true);
  assert.equal(secondsUntilResend(challenge, T0 + 120_000), 0);
});

test("a server-supplied wait overrides the local cooldown, within bounds", () => {
  const challenge = startChallenge("a@example.com", "signin", T0);
  assert.equal(secondsUntilResend(applyServerCooldown(challenge, T0 + 10_000, 41), T0 + 10_000), 41);
  assert.equal(secondsUntilResend(applyServerCooldown(challenge, T0, 0), T0), 1);
  assert.equal(secondsUntilResend(applyServerCooldown(challenge, T0, -5), T0), 1);
  assert.equal(secondsUntilResend(applyServerCooldown(challenge, T0, 9_999_999), T0), 3600);
  assert.equal(secondsUntilResend(applyServerCooldown(challenge, T0, 12.2), T0), 13);
});

test("five wrong codes require a new code", () => {
  let challenge = startChallenge("a@example.com", "signin", T0);
  for (let attempt = 1; attempt < OTP_MAX_WRONG_ATTEMPTS; attempt += 1) {
    challenge = recordWrongAttempt(challenge);
    assert.equal(attemptsExhausted(challenge), false);
  }
  challenge = recordWrongAttempt(challenge);
  assert.equal(attemptsExhausted(challenge), true);
});

test("submit is blocked for expired, exhausted and incomplete codes, in that order", () => {
  const fresh = startChallenge("a@example.com", "signin", T0);
  assert.equal(submitBlockReason(fresh, "123456", T0 + 1000), null);
  assert.equal(submitBlockReason(fresh, "12345", T0 + 1000), "incomplete");
  assert.equal(submitBlockReason(fresh, "", T0 + 1000), "incomplete");
  assert.equal(submitBlockReason(fresh, "123456", T0 + 600_000), "expired");
  assert.equal(submitBlockReason(fresh, "12", T0 + 600_000), "expired");
  const exhausted = { ...fresh, wrongAttempts: OTP_MAX_WRONG_ATTEMPTS };
  assert.equal(submitBlockReason(exhausted, "123456", T0 + 1000), "attempts");
  assert.equal(submitBlockReason(exhausted, "123456", T0 + 600_000), "expired");
});

test("countdown text", () => {
  assert.equal(formatCountdown(600), "10:00");
  assert.equal(formatCountdown(61), "1:01");
  assert.equal(formatCountdown(59), "0:59");
  assert.equal(formatCountdown(0), "0:00");
  assert.equal(formatCountdown(-4), "0:00");
});

test("a saved challenge round-trips and keeps only the email, purpose and timestamps", () => {
  const challenge = startChallenge("A@Example.com", "signup", T0);
  const serialized = serializeChallenge(challenge);
  assert.deepEqual(Object.keys(JSON.parse(serialized)).sort(), ["email", "purpose", "requestedAt", "resendAvailableAt", "wrongAttempts"]);
  assert.deepEqual(parseStoredChallenge(serialized, T0 + 5000), challenge);
});

test("malformed, foreign or expired saved challenges are rejected", () => {
  const good = startChallenge("a@example.com", "signin", T0);
  const base = JSON.parse(serializeChallenge(good));
  const reject = (value: unknown, now = T0 + 1000) => assert.equal(parseStoredChallenge(typeof value === "string" ? value : JSON.stringify(value), now), null);
  assert.equal(parseStoredChallenge(null, T0), null);
  assert.equal(parseStoredChallenge(undefined, T0), null);
  assert.equal(parseStoredChallenge("", T0), null);
  reject("{not json");
  reject("null");
  reject("[]");
  reject("42");
  reject({ ...base, email: "not-an-email" });
  reject({ ...base, email: 7 });
  reject({ ...base, purpose: "recovery" });
  reject({ ...base, requestedAt: "now" });
  reject({ ...base, requestedAt: 0 });
  reject({ ...base, requestedAt: -1 });
  reject({ ...base, resendAvailableAt: null });
  reject({ ...base, wrongAttempts: -1 });
  reject({ ...base, wrongAttempts: 1.5 });
  reject(base, T0 + 600_000);
});

test("a clock that moved backwards cannot extend a code or freeze the resend button", () => {
  const challenge = startChallenge("a@example.com", "signin", T0 + 10 * 60_000);
  const restored = parseStoredChallenge(serializeChallenge(challenge), T0);
  assert.ok(restored);
  assert.equal(restored.requestedAt, T0);
  assert.ok(secondsUntilExpiry(restored, T0) <= OTP_EXPIRY_SECONDS);
  const stuck = { ...challenge, requestedAt: T0, resendAvailableAt: T0 + 24 * 3600 * 1000 };
  const clamped = parseStoredChallenge(JSON.stringify(stuck), T0);
  assert.ok(clamped);
  assert.ok(secondsUntilResend(clamped, T0) <= 3600);
});

function memoryStorage(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(OTP_STORAGE_KEY, initial);
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

test("stored challenges are loaded, and stale or broken entries are cleaned up", () => {
  const challenge = startChallenge("a@example.com", "signin", T0);
  const storage = memoryStorage();
  saveChallenge(storage, challenge);
  assert.deepEqual(loadStoredChallenge(storage, T0 + 1000), challenge);
  assert.equal(loadStoredChallenge(storage, T0 + 700_000), null);
  assert.equal(storage.data.has(OTP_STORAGE_KEY), false);
  const broken = memoryStorage("{oops");
  assert.equal(loadStoredChallenge(broken, T0), null);
  assert.equal(broken.data.has(OTP_STORAGE_KEY), false);
  saveChallenge(storage, challenge);
  clearStoredChallenge(storage);
  assert.equal(storage.data.has(OTP_STORAGE_KEY), false);
});

test("unavailable storage never breaks the flow", () => {
  const throwing = {
    getItem: () => { throw new Error("denied"); },
    setItem: () => { throw new Error("denied"); },
    removeItem: () => { throw new Error("denied"); },
  };
  const challenge = startChallenge("a@example.com", "signin", T0);
  assert.equal(loadStoredChallenge(throwing, T0), null);
  assert.doesNotThrow(() => saveChallenge(throwing, challenge));
  assert.doesNotThrow(() => clearStoredChallenge(throwing));
  assert.equal(loadStoredChallenge(null, T0), null);
  assert.doesNotThrow(() => saveChallenge(undefined, challenge));
});

test("sessionStorage is optional: outside a browser the helper returns null", () => {
  assert.equal(sessionStorageOrNull(), null);
});

test("the server's resend wait is read from its error text", () => {
  assert.equal(parseRetryAfterSeconds(new Error("For security purposes, you can only request this after 41 seconds.")), 41);
  assert.equal(parseRetryAfterSeconds(new Error("you can only request this after 1 second")), 1);
  assert.equal(parseRetryAfterSeconds(new Error("email rate limit exceeded")), null);
  assert.equal(parseRetryAfterSeconds(new Error("request this after 0 seconds")), null);
  assert.equal(parseRetryAfterSeconds(new Error("request this after 99999 seconds")), null);
  assert.equal(parseRetryAfterSeconds("after 5 seconds"), null);
  assert.equal(parseRetryAfterSeconds(null), null);
});

test("wrong or expired codes are told apart from network and rate-limit failures", () => {
  assert.equal(isInvalidOtpError(new Error("Token has expired or is invalid")), true);
  assert.equal(isInvalidOtpError(Object.assign(new Error("anything"), { code: "otp_expired" })), true);
  assert.equal(isInvalidOtpError(new Error("email rate limit exceeded")), false);
  assert.equal(isInvalidOtpError(new TypeError("Failed to fetch")), false);
  assert.equal(isInvalidOtpError("Token has expired or is invalid"), false);
});

test("every purpose survives a save, reload and resend-cooldown update", () => {
  for (const purpose of ["signin", "register", "signup"] as const) {
    const challenge = startChallenge("a@example.com", purpose, T0);
    assert.equal(parseStoredChallenge(serializeChallenge(challenge), T0 + 1000)?.purpose, purpose);
    const bumped = recordWrongAttempt(applyServerCooldown(challenge, T0 + 1000, 30));
    assert.equal(bumped.purpose, purpose);
    assert.equal(parseStoredChallenge(serializeChallenge(bumped), T0 + 2000)?.purpose, purpose);
  }
});

test("a stored challenge with an unknown purpose is dropped instead of defaulting to sign-in or register", () => {
  const base = JSON.parse(serializeChallenge(startChallenge("a@example.com", "register", T0)));
  for (const purpose of ["", "Register", "create", "recovery", null, 1]) {
    assert.equal(parseStoredChallenge(JSON.stringify({ ...base, purpose }), T0 + 1000), null);
  }
  assert.equal(parseStoredChallenge(JSON.stringify(base), T0 + 1000)?.purpose, "register");
});

test("isAccountNotFoundError recognises a refused sign-in for an unknown address", () => {
  assert.equal(isAccountNotFoundError(Object.assign(new Error("x"), { code: "signup_disabled" })), true);
  assert.equal(isAccountNotFoundError(Object.assign(new Error("x"), { code: "user_not_found" })), true);
  assert.equal(isAccountNotFoundError(new Error("Signups not allowed for otp")), true);
  assert.equal(isAccountNotFoundError(new Error("User not found")), true);
  assert.equal(isAccountNotFoundError(new Error("Network request failed")), false);
  assert.equal(isAccountNotFoundError(Object.assign(new Error("Token has expired or is invalid"), { code: "otp_expired" })), false);
  assert.equal(isAccountNotFoundError(Object.assign(new Error("Email rate limit exceeded"), { code: "over_email_send_rate_limit" })), false);
  assert.equal(isAccountNotFoundError(Object.assign(new Error("x"), { code: "otp_disabled" })), false);
  assert.equal(isAccountNotFoundError(null), false);
});
