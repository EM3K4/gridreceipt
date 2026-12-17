/** Turns a Supabase auth failure into a message a person can act on. */
export function messageForAuthError(error: unknown) {
  const fallback = "We couldn't complete that request. Please try again.";
  if (!(error instanceof Error)) return fallback;
  const message = error.message.toLowerCase();
  if (error.name === "RequestTimeoutError" || message.includes("timed out")) return "The request took too long. Check your connection and try again.";
  if (message.includes("failed to fetch") || message.includes("network") || message.includes("load failed")) return "We couldn't reach GridReceipt. Check your connection and try again.";
  // Supabase errors carry a stable `code`. Prefer it, and keep the text matches below as a fallback.
  const rawCode = (error as { code?: unknown }).code;
  const code = typeof rawCode === "string" ? rawCode : "";
  if (code === "otp_expired" || message.includes("expired or is invalid") || message.includes("invalid or has expired")) return "That code is incorrect or has expired. Check the latest email, or request a new code.";
  if (message.includes("security purposes") && message.includes("seconds")) return "Please wait a moment before requesting another code.";
  if (code === "over_email_send_rate_limit") return "We've sent several emails recently. Please wait a few minutes before requesting another code.";
  if (code === "email_address_invalid" || (message.includes("email address") && message.includes("invalid"))) return "That email address can't be used. Check it for typos and try again.";
  if (code === "otp_disabled" || code === "email_provider_disabled") return "Email sign-in is not available right now.";
  if (code === "provider_disabled" || code === "oauth_provider_not_supported") return "Google sign-in isn't available right now. Use an email code instead.";
  if (code === "signup_disabled") return "New sign-ups are not available right now.";
  if (code === "weak_password") return "Please choose a stronger password (at least 8 characters, not a common one) and try again.";
  if (code === "user_already_exists" || code === "email_exists") return "An account already exists for this email. Try signing in instead.";
  if (message.includes("invalid login credentials")) return "That email and password combination was not recognized.";
  if (message.includes("email not confirmed")) return "Confirm your email address first, using the code or link we sent you, then sign in.";
  if (message.includes("already registered")) return "An account already exists for this email. Try signing in instead.";
  if (message.includes("rate limit") || message.includes("too many requests") || message.includes("security purposes")) return "Too many attempts. Please wait a minute and try again.";
  if (message.includes("password") && (message.includes("weak") || message.includes("at least") || message.includes("characters") || message.includes("easy to guess") || message.includes("pwned"))) return "Please choose a stronger password (at least 8 characters, not a common one) and try again.";
  if (message.includes("signups not allowed") || message.includes("signup is disabled")) return "New sign-ups are not available right now.";
  return fallback;
}
