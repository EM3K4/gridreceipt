import type { Session, User } from "@supabase/supabase-js";
import { safeRedirectOrigin } from "./authConfig.ts";
import { isCompleteOtp, isValidEmail, normalizeEmail, type OtpPurpose } from "./emailOtp.ts";

/**
 * Thin, testable wrappers around the Supabase auth calls used by the code and Google flows. They
 * take the auth API as an argument so tests can pass a stub, validate input before any network
 * call, and never throw: failures come back as a result the caller can turn into a message.
 */
export interface OtpAuthApi {
  signInWithOtp(credentials: { email: string; options?: { shouldCreateUser?: boolean } }): Promise<{ error: Error | null }>;
  verifyOtp(params: { email: string; token: string; type: "email" | "signup" }): Promise<{ data: { session: Session | null; user: User | null }; error: Error | null }>;
  resend(params: { type: "signup"; email: string }): Promise<{ error: Error | null }>;
  signInWithOAuth(credentials: { provider: "google"; options: { redirectTo: string } }): Promise<{ error: Error | null }>;
}

export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; kind: "validation"; message: string }
  | { ok: false; kind: "server"; error: unknown };

const ok = <T,>(data: T): ActionResult<T> => ({ ok: true, data });
const invalid = (message: string): ActionResult<never> => ({ ok: false, kind: "validation", message });

async function guarded<T>(run: () => Promise<{ error: Error | null }>, data: T): Promise<ActionResult<T>> {
  try {
    const { error } = await run();
    return error ? { ok: false, kind: "server", error } : ok(data);
  } catch (error) {
    return { ok: false, kind: "server", error };
  }
}

/**
 * Sends a six-digit code. With `shouldCreateUser` an unknown address becomes a new account, and an
 * existing address signs into the same account (and profile) it already has. No redirect URL is
 * sent: the person types the code, so no link is needed.
 */
export function requestSignInCode(api: OtpAuthApi, rawEmail: string, shouldCreateUser = true) {
  if (!isValidEmail(rawEmail)) return Promise.resolve(invalid("Enter a valid email address."));
  const email = normalizeEmail(rawEmail);
  return guarded(() => api.signInWithOtp({ email, options: { shouldCreateUser } }), { email });
}

/** Sends a new confirmation code for a password account that has not confirmed its email yet. */
export function resendSignupCode(api: OtpAuthApi, rawEmail: string) {
  if (!isValidEmail(rawEmail)) return Promise.resolve(invalid("Enter a valid email address."));
  const email = normalizeEmail(rawEmail);
  return guarded(() => api.resend({ type: "signup", email }), { email });
}

/** Resends the right kind of code for the challenge that is in progress. */
export function resendCode(api: OtpAuthApi, rawEmail: string, purpose: OtpPurpose) {
  return purpose === "signup" ? resendSignupCode(api, rawEmail) : requestSignInCode(api, rawEmail, true);
}

export async function verifyCode(api: OtpAuthApi, rawEmail: string, rawCode: string, purpose: OtpPurpose): Promise<ActionResult<{ session: Session; user: User | null }>> {
  if (!isValidEmail(rawEmail)) return invalid("Enter a valid email address.");
  const token = rawCode.replace(/\s+/g, "");
  if (!isCompleteOtp(token)) return invalid("Enter the 6-digit code from your email.");
  try {
    const { data, error } = await api.verifyOtp({ email: normalizeEmail(rawEmail), token, type: purpose === "signup" ? "signup" : "email" });
    if (error) return { ok: false, kind: "server", error };
    // A verified code always carries a session. Anything else would leave the person on the code screen with no feedback.
    if (!data.session) return { ok: false, kind: "server", error: new Error("The code was accepted but no session was returned.") };
    return ok({ session: data.session, user: data.user });
  } catch (error) {
    return { ok: false, kind: "server", error };
  }
}

/** Starts Google sign-in. Refuses unless the feature is enabled, and always returns to this app's own origin. */
export function startGoogleSignIn(api: OtpAuthApi, enabled: boolean, origin: string) {
  if (!enabled) return Promise.resolve(invalid("Google sign-in isn't available yet."));
  const redirectTo = safeRedirectOrigin(origin);
  if (!redirectTo) return Promise.resolve(invalid("Google sign-in needs a secure (https) address."));
  return guarded(() => api.signInWithOAuth({ provider: "google", options: { redirectTo } }), undefined);
}
