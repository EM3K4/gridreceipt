/**
 * A failed OAuth or email-link redirect returns to the app with `error`, `error_code` and
 * `error_description` in the URL. supabase-js notices them while starting up but never reports
 * them through getSession(), so the app reads them itself, early, and shows a fixed message.
 *
 * The description is deliberately discarded: it comes from the URL, so anyone can craft a link
 * whose text says anything. Only short, known tokens are kept and mapped to our own wording.
 */
export interface AuthCallbackError {
  error: string | null;
  code: string | null;
}

const CALLBACK_KEYS = ["error", "error_code", "error_description"] as const;

function paramsOf(value: string, prefix: "?" | "#") {
  return new URLSearchParams(value.startsWith(prefix) ? value.slice(1) : value);
}

function toToken(value: string | null) {
  if (!value) return null;
  const token = value.trim().toLowerCase();
  return /^[a-z0-9_]{1,64}$/.test(token) ? token : null;
}

/** Reads callback error parameters from the query string and the fragment. Returns null when there are none. */
export function parseAuthCallbackError(search: string, hash: string): AuthCallbackError | null {
  const query = paramsOf(search, "?");
  const fragment = paramsOf(hash, "#");
  const read = (key: string) => query.get(key) ?? fragment.get(key);
  if (!CALLBACK_KEYS.some((key) => read(key) !== null)) return null;
  return { error: toToken(read("error")), code: toToken(read("error_code")) };
}

export function messageForCallbackError(callbackError: AuthCallbackError) {
  const { error, code } = callbackError;
  // An expired or reused email link also reports access_denied, so the code is checked first.
  if (code === "otp_expired") return "That email link has expired or was already used. Request a new code to sign in.";
  if (code === "signup_disabled") return "New sign-ups are not available right now.";
  if (code === "provider_disabled" || code === "oauth_provider_not_supported") return "Google sign-in isn't available right now. Use an email code instead.";
  if (code === "identity_already_exists") return "That Google account is already linked to a different GridReceipt account.";
  if (code === "flow_state_expired" || code === "flow_state_not_found" || code === "bad_code_verifier" || code === "bad_oauth_state" || code === "bad_oauth_callback") {
    return "That sign-in attempt expired or was started in a different browser. Start again from this device.";
  }
  if (error === "access_denied") return "Google sign-in was cancelled. You can try again or use an email code instead.";
  return "Sign-in could not be completed. Please try again, or use an email code.";
}

/** The path, query and fragment of `href` with the callback error parameters removed. */
export function urlWithoutCallbackError(href: string) {
  const url = new URL(href);
  for (const key of CALLBACK_KEYS) url.searchParams.delete(key);
  if (url.hash) {
    const fragment = paramsOf(url.hash, "#");
    // A plain anchor such as "#section" must survive untouched, so only rewrite a fragment that carries callback keys.
    if (CALLBACK_KEYS.some((key) => fragment.has(key))) {
      for (const key of CALLBACK_KEYS) fragment.delete(key);
      const rest = fragment.toString();
      url.hash = rest ? `#${rest}` : "";
    }
  }
  return `${url.pathname}${url.search}${url.hash}`;
}
