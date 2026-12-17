import { createClient } from "@supabase/supabase-js";
import { withTimeout } from "./fetchTimeout";
import { parseAuthCallbackError, urlWithoutCallbackError, type AuthCallbackError } from "./oauthCallback";
import { resolveSupabaseConfig } from "./supabaseConfig";

const REQUEST_TIMEOUT_MS = 20_000;

// A failed sign-in redirect (a cancelled Google consent, an expired email link) returns with error
// parameters in the address. The client never reports them through getSession(), so they are read
// here, once, before the client starts, and removed from the address bar so a refresh does not
// replay them. The provider turns this into a message on the sign-in page.
function takeCallbackError(): AuthCallbackError | null {
  if (typeof window === "undefined") return null;
  const found = parseAuthCallbackError(window.location.search, window.location.hash);
  if (!found) return null;
  try { window.history.replaceState(window.history.state, "", urlWithoutCallbackError(window.location.href)); } catch { /* the address bar is cosmetic */ }
  return found;
}

export const initialCallbackError = takeCallbackError();

const config = resolveSupabaseConfig({
  url: import.meta.env.VITE_SUPABASE_URL,
  key: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY,
});

// The browser receives only the project's public publishable/legacy anon key. An invalid or
// secret key leaves the client unconfigured instead of crashing the page or leaking a secret.
export const supabase = config.ok
  ? createClient(config.url, config.key, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
        // PKCE keeps tokens out of the address bar and browser history. A link must be opened in the
        // browser that requested it, which suits a flow where people type a code instead.
        flowType: "pkce",
      },
      global: { fetch: withTimeout((input, init) => fetch(input, init), REQUEST_TIMEOUT_MS) },
    })
  : null;

export const isSupabaseConfigured = Boolean(supabase);
export const supabaseConfigProblem = config.ok ? null : config.reason;
