/**
 * Validation of the public Supabase settings read from Vite env variables. Kept pure so a
 * mistake in `.env.local` produces a readable message instead of a blank page at start-up.
 */
export type SupabaseConfigResult =
  | { ok: true; url: string; key: string }
  | { ok: false; reason: string };

const PLACEHOLDER = /your-|placeholder|changeme|example/i;

function jwtRole(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
    const role = (JSON.parse(json) as { role?: unknown }).role;
    return typeof role === "string" ? role : null;
  } catch {
    return null;
  }
}

export function resolveSupabaseConfig(env: { url?: string; key?: string }): SupabaseConfigResult {
  const url = env.url?.trim() ?? "";
  const key = env.key?.trim() ?? "";
  if (!url || !key) return { ok: false, reason: "Add VITE_SUPABASE_URL and a public publishable key to .env.local, then restart Vite." };
  if (PLACEHOLDER.test(key)) return { ok: false, reason: "The Supabase key is still the placeholder from .env.example. Replace it with the project's public publishable key." };
  let parsed: URL;
  try { parsed = new URL(url); }
  catch { return { ok: false, reason: "VITE_SUPABASE_URL is not a valid URL. It should look like https://<project>.supabase.co." }; }
  const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) return { ok: false, reason: "VITE_SUPABASE_URL must use https." };
  // A secret key in a VITE_ variable would be shipped to every visitor's browser. Refuse to use it.
  if (key.startsWith("sb_secret_") || jwtRole(key) === "service_role") return { ok: false, reason: "The configured key is a secret (service-role) key. Never put it in a VITE_ variable; use the public publishable key instead." };
  return { ok: true, url: parsed.origin, key };
}
