// PulseCheck push handling, loaded into the generated service worker through Workbox importScripts.
// A push carries only a title, a short body, an in-app path and a tag: never answers or areas.

/** An in-app path from a push, or /app. Rejects absolute and protocol-relative URLs ("//host"). */
function pulseCheckPath(value) {
  if (typeof value !== "string" || !/^\/(?![/\\])/.test(value)) return "/app";
  const url = new URL(value, self.location.origin);
  return url.origin === self.location.origin ? url.pathname + url.search : "/app";
}

/**
 * Brings GridReceipt to the check-in: navigates an existing GridReceipt tab to the path and focuses
 * it, or opens a new window if there is none. A tab this worker doesn't control can't be navigated
 * from here, so it is asked to route itself instead (see the pulsecheck-open handler in the app).
 */
async function openPulseCheck(path) {
  const target = new URL(path, self.location.origin);
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const ours = windows.filter((client) => new URL(client.url).origin === target.origin);
  const existing = ours.find((client) => client.focused) || ours.find((client) => client.visibilityState === "visible") || ours[0];
  if (!existing) return self.clients.openWindow(target.href);

  let client = existing;
  if (new URL(existing.url).pathname !== target.pathname) {
    try {
      // Resolves to the navigated client, or null if it ended up somewhere this worker can't see.
      client = (await existing.navigate(target.href)) || existing;
    } catch {
      existing.postMessage({ type: "pulsecheck-open", path: target.pathname });
    }
  } else {
    // Already on the page: reload its check-in without a full page load.
    existing.postMessage({ type: "pulsecheck-open", path: target.pathname });
  }
  return client.focus();
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  event.waitUntil(
    self.registration.showNotification(typeof data.title === "string" ? data.title : "PulseCheck", {
      body: typeof data.body === "string" ? data.body : "This hour's electricity check-in is open.",
      tag: typeof data.tag === "string" ? data.tag : "pulsecheck",
      icon: "/pwa-192.png",
      badge: "/pwa-192.png",
      data: { url: pulseCheckPath(data.url) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openPulseCheck(pulseCheckPath(event.notification.data && event.notification.data.url)));
});
