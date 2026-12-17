/** Turns a Supabase auth failure into a message a person can act on. */
export function messageForAuthError(error: unknown) {
  const fallback = "We couldn't complete that request. Please try again.";
  if (!(error instanceof Error)) return fallback;
  const message = error.message.toLowerCase();
  if (error.name === "RequestTimeoutError" || message.includes("timed out")) return "The request took too long. Check your connection and try again.";
  if (message.includes("failed to fetch") || message.includes("network") || message.includes("load failed")) return "We couldn't reach GridReceipt. Check your connection and try again.";
  if (message.includes("invalid login credentials")) return "That email and password combination was not recognized.";
  if (message.includes("email not confirmed")) return "Confirm your email address first, using the link we sent you, then sign in.";
  if (message.includes("already registered")) return "An account already exists for this email. Try signing in instead.";
  if (message.includes("rate limit") || message.includes("too many requests") || message.includes("security purposes")) return "Too many attempts. Please wait a minute and try again.";
  if (message.includes("password") && (message.includes("weak") || message.includes("at least") || message.includes("characters") || message.includes("easy to guess") || message.includes("pwned"))) return "Please choose a stronger password (at least 8 characters, not a common one) and try again.";
  if (message.includes("signups not allowed") || message.includes("signup is disabled")) return "New sign-ups are not available right now.";
  return fallback;
}
