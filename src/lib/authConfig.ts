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
 * Google refuses to sign people in from the embedded browsers that social and messaging apps open
 * links in. Detecting the common ones lets the page steer to an email code instead of a dead end.
 * This is a best-effort hint from the user agent, never a security check.
 */
export function isLikelyInAppBrowser(userAgent: string | null | undefined) {
  if (!userAgent) return false;
  return /FBAN|FBAV|FB_IAB|Instagram|MicroMessenger|WhatsApp|Snapchat|TikTok|musical_ly|Twitter|LinkedInApp|Line\/|; wv\)/i.test(userAgent);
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
