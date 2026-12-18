/**
 * Pure helpers for the six-digit email code (OTP) flow. Nothing here touches the network, the
 * DOM or the clock: callers pass `now` (milliseconds since the epoch) so every rule below can be
 * unit-tested at exact boundaries.
 *
 * The server is the source of truth. The constants describe the hosted Supabase Auth settings
 * the UI is written against; if those settings change, the server still rejects a stale code and
 * the UI recovers through the same error handling.
 */

/** Digits in the code. Matches the hosted "OTP length" setting. */
export const OTP_LENGTH = 6;
/** Lifetime of a code. Matches the hosted "Email OTP expiration" setting (10 minutes). */
export const OTP_EXPIRY_SECONDS = 600;
/** Local wait before another code can be requested. Supabase's default per-user send interval. */
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
/**
 * Wrong codes accepted before a new code is required. This is a usability guard only: the
 * server-side verification rate limit is what actually protects the account.
 */
export const OTP_MAX_WRONG_ATTEMPTS = 5;
export const OTP_STORAGE_KEY = "gridreceipt-otp-challenge";

const MAX_COOLDOWN_SECONDS = 3600;

/**
 * "signin" is a code for an existing account. It is requested with shouldCreateUser: false, so an
 * unknown address is rejected instead of silently becoming a new account.
 * "register" is a code that creates the account when it is verified (shouldCreateUser: true).
 * "signup" is a confirmation code for an account created with a password.
 */
export type OtpPurpose = "signin" | "register" | "signup";

export const OTP_PURPOSES: readonly OtpPurpose[] = ["signin", "register", "signup"];

export interface OtpChallenge {
  email: string;
  purpose: OtpPurpose;
  /** When the code was requested, in epoch milliseconds. */
  requestedAt: number;
  /** Earliest time another code may be requested, in epoch milliseconds. */
  resendAvailableAt: number;
  wrongAttempts: number;
}

export function normalizeEmail(raw: string) {
  return raw.trim().toLowerCase();
}

export function isValidEmail(raw: string) {
  return /^\S+@\S+\.\S+$/.test(raw.trim());
}

/** Keeps digits only, so a pasted "123 456" or "123-456" becomes "123456". */
export function sanitizeOtpInput(raw: string) {
  return raw.replace(/\D/g, "").slice(0, OTP_LENGTH);
}

export function isCompleteOtp(code: string) {
  return new RegExp(`^\\d{${OTP_LENGTH}}$`).test(code);
}

export function startChallenge(email: string, purpose: OtpPurpose, now: number, cooldownSeconds = OTP_RESEND_COOLDOWN_SECONDS): OtpChallenge {
  return {
    email: normalizeEmail(email),
    purpose,
    requestedAt: now,
    resendAvailableAt: now + cooldownSeconds * 1000,
    wrongAttempts: 0,
  };
}

/** The server said how long to wait before another email: that overrides the local cooldown. */
export function applyServerCooldown(challenge: OtpChallenge, now: number, seconds: number): OtpChallenge {
  const bounded = Math.min(Math.max(Math.ceil(seconds), 1), MAX_COOLDOWN_SECONDS);
  return { ...challenge, resendAvailableAt: now + bounded * 1000 };
}

export function expiresAt(challenge: OtpChallenge) {
  return challenge.requestedAt + OTP_EXPIRY_SECONDS * 1000;
}

export function isExpired(challenge: OtpChallenge, now: number) {
  return now >= expiresAt(challenge);
}

export function secondsUntilExpiry(challenge: OtpChallenge, now: number) {
  return Math.max(0, Math.ceil((expiresAt(challenge) - now) / 1000));
}

export function secondsUntilResend(challenge: OtpChallenge, now: number) {
  return Math.max(0, Math.ceil((challenge.resendAvailableAt - now) / 1000));
}

export function canResend(challenge: OtpChallenge, now: number) {
  return secondsUntilResend(challenge, now) === 0;
}

export function recordWrongAttempt(challenge: OtpChallenge): OtpChallenge {
  return { ...challenge, wrongAttempts: challenge.wrongAttempts + 1 };
}

export function attemptsExhausted(challenge: OtpChallenge) {
  return challenge.wrongAttempts >= OTP_MAX_WRONG_ATTEMPTS;
}

export type SubmitBlock = "expired" | "attempts" | "incomplete";

/** Why a code cannot be submitted yet, or null when it can. An expired or exhausted code outranks a half-typed one. */
export function submitBlockReason(challenge: OtpChallenge, code: string, now: number): SubmitBlock | null {
  if (isExpired(challenge, now)) return "expired";
  if (attemptsExhausted(challenge)) return "attempts";
  if (!isCompleteOtp(code)) return "incomplete";
  return null;
}

/** 600 -> "10:00", 61 -> "1:01". */
export function formatCountdown(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function serializeChallenge(challenge: OtpChallenge) {
  return JSON.stringify(challenge);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Restores a challenge saved before a reload. Anything malformed or already expired yields null.
 * Timestamps are clamped so a clock that moved backwards cannot extend a code's life, or lock
 * the resend button, for longer than the rules allow.
 */
export function parseStoredChallenge(raw: string | null | undefined, now: number): OtpChallenge | null {
  if (!raw) return null;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (typeof value !== "object" || value === null) return null;
  const { email, purpose, requestedAt, resendAvailableAt, wrongAttempts } = value as Record<string, unknown>;
  if (typeof email !== "string" || !isValidEmail(email)) return null;
  if (typeof purpose !== "string" || !(OTP_PURPOSES as readonly string[]).includes(purpose)) return null;
  if (!isFiniteNumber(requestedAt) || !isFiniteNumber(resendAvailableAt) || !isFiniteNumber(wrongAttempts)) return null;
  if (requestedAt <= 0 || !Number.isInteger(wrongAttempts) || wrongAttempts < 0) return null;
  const clampedRequestedAt = Math.min(requestedAt, now);
  const challenge: OtpChallenge = {
    email: normalizeEmail(email),
    purpose: purpose as OtpPurpose,
    requestedAt: clampedRequestedAt,
    resendAvailableAt: Math.min(Math.max(resendAvailableAt, clampedRequestedAt), now + MAX_COOLDOWN_SECONDS * 1000),
    wrongAttempts,
  };
  return isExpired(challenge, now) ? null : challenge;
}

type ChallengeStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** The tab's sessionStorage, or null when the browser blocks it (reading the property itself can throw). */
export function sessionStorageOrNull(): ChallengeStorage | null {
  try { return globalThis.sessionStorage ?? null; } catch { return null; }
}

/** Reads the saved challenge. Stale or malformed entries are removed. Storage failures return null. */
export function loadStoredChallenge(storage: ChallengeStorage | null | undefined, now: number): OtpChallenge | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(OTP_STORAGE_KEY);
    const challenge = parseStoredChallenge(raw, now);
    if (!challenge && raw != null) storage.removeItem(OTP_STORAGE_KEY);
    return challenge;
  } catch {
    return null;
  }
}

/** Only the email, purpose and timestamps are stored. The code itself is never persisted. */
export function saveChallenge(storage: ChallengeStorage | null | undefined, challenge: OtpChallenge) {
  try { storage?.setItem(OTP_STORAGE_KEY, serializeChallenge(challenge)); } catch { /* storage may be unavailable */ }
}

export function clearStoredChallenge(storage: ChallengeStorage | null | undefined) {
  try { storage?.removeItem(OTP_STORAGE_KEY); } catch { /* storage may be unavailable */ }
}

/**
 * Supabase answers an early resend with "For security purposes, you can only request this
 * after N seconds." Returns N, or null when the error is not that kind of cooldown.
 */
export function parseRetryAfterSeconds(error: unknown): number | null {
  if (!(error instanceof Error)) return null;
  const match = /after\s+(\d{1,5})\s+seconds?/i.exec(error.message);
  if (!match) return null;
  const seconds = Number(match[1]);
  return seconds >= 1 && seconds <= MAX_COOLDOWN_SECONDS ? seconds : null;
}

/**
 * True when a sign-in code was refused because no account exists for the address. With
 * shouldCreateUser: false Supabase answers an unknown email with a "signups not allowed" error.
 * Only meaningful for a "signin" request: for "register" the same error means sign-ups are off.
 */
export function isAccountNotFoundError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as { code?: unknown }).code;
  if (code === "signup_disabled" || code === "user_not_found") return true;
  const message = error.message.toLowerCase();
  return message.includes("signups not allowed") || message.includes("signup is disabled") || message.includes("user not found");
}

/** True when the server rejected the code itself (wrong, expired or already replaced), not a network or rate-limit failure. */
export function isInvalidOtpError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if ((error as { code?: unknown }).code === "otp_expired") return true;
  const message = error.message.toLowerCase();
  return message.includes("expired or is invalid") || message.includes("invalid or has expired");
}
