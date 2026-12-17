/**
 * Public, build-time authentication switches. Kept pure so the rules are testable without Vite.
 */

/**
 * Google sign-in stays hidden unless VITE_AUTH_GOOGLE_ENABLED is exactly "true". Enabling it before
 * the Google provider, credentials and redirect URLs are configured in Supabase would send people
 * to a raw error page, so the default is off.
 */
export function isGoogleAuthEnabled(value: string | null | undefined) {
  return typeof value === "string" && value.trim().toLowerCase() === "true";
}

/**
 * The origin an OAuth round trip returns to. Only https (or http on localhost for development) is
 * accepted, and only the origin is used: never a path, query or caller-supplied destination.
 */
export function safeRedirectOrigin(origin: string): string | null {
  let parsed: URL;
  try { parsed = new URL(origin); } catch { return null; }
  const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol === "https:" || (parsed.protocol === "http:" && local)) return parsed.origin;
  return null;
}
