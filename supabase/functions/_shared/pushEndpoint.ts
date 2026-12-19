// The browser push services PulseCheck will send to. Mirrors public.pulsecheck_push_endpoint_allowed
// in supabase/migrations/20261219120000_pulsecheck_push.sql; keep the two in step.
//
// The sender POSTs to every saved endpoint, so this list is what stops a stored subscription from
// turning the notifier into a request relay to arbitrary servers.

const ALLOWED_HOSTS = [
  /^fcm\.googleapis\.com$/, // Chrome, Edge, Opera, Samsung Internet (Firebase Cloud Messaging)
  /^updates\.push\.services\.mozilla\.com$/, // Firefox (Mozilla autopush)
  /^([a-z0-9-]+\.)*push\.apple\.com$/, // Safari on macOS, iPhone and iPad (Apple Push)
  /^[a-z0-9-]+(\.[a-z0-9-]+)*\.notify\.windows\.com$/, // Legacy Edge (Windows Push Notification Services)
];

/** True only for an HTTPS URL on a known push service host, default port, no credentials or fragment. */
export function isAllowedPushEndpoint(endpoint: string): boolean {
  if (endpoint.length > 1024 || /[\s#]/.test(endpoint)) return false;
  // Same shape the database accepts: scheme, plain host, optional :443, then a path.
  const match = /^https:\/\/([A-Za-z0-9.-]+)(?::443)?\//.exec(endpoint);
  if (!match) return false;
  let url: URL;
  try { url = new URL(endpoint); } catch { return false; }
  const host = match[1].toLowerCase();
  // The parsed URL must agree, so no parser difference can smuggle in another destination.
  if (url.protocol !== "https:" || url.username || url.password || url.hostname !== host || (url.port !== "" && url.port !== "443")) return false;
  return ALLOWED_HOSTS.some((pattern) => pattern.test(host));
}
