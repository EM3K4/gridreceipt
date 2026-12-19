// PulseCheck push handling, loaded into the generated service worker through Workbox importScripts.
// A push carries only a title, a short body, an in-app path and a tag: never answers or areas.

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const url = typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/app";
  event.waitUntil(
    self.registration.showNotification(typeof data.title === "string" ? data.title : "PulseCheck", {
      body: typeof data.body === "string" ? data.body : "This hour's electricity check-in is open.",
      tag: typeof data.tag === "string" ? data.tag : "pulsecheck",
      icon: "/pwa-192.png",
      badge: "/pwa-192.png",
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/app", self.location.origin);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((client) => new URL(client.url).origin === target.origin);
      if (open) {
        // An open dashboard reloads its check-in instead of opening a second window.
        open.postMessage({ type: "pulsecheck-open" });
        return open.focus();
      }
      return self.clients.openWindow(target.href);
    })(),
  );
});
