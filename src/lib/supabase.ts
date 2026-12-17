import { createClient } from "@supabase/supabase-js";
import { withTimeout } from "./fetchTimeout";
import { resolveSupabaseConfig } from "./supabaseConfig";

const REQUEST_TIMEOUT_MS = 20_000;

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
      },
      global: { fetch: withTimeout((input, init) => fetch(input, init), REQUEST_TIMEOUT_MS) },
    })
  : null;

export const isSupabaseConfigured = Boolean(supabase);
export const supabaseConfigProblem = config.ok ? null : config.reason;
