// BodyGuard service worker: shows push notifications (data-only messages sent by the Cloud Functions).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { /* not JSON */ }
  const data = d.data || d; // FCM wraps custom data in "data"
  event.waitUntil(
    self.registration.showNotification(data.title || "BodyGuard", {
      body: data.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      tag: data.tag || "bodyguard",
      renotify: true,
      data: { link: data.link || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) { if (c.url.includes(link) && "focus" in c) return c.focus(); }
      return self.clients.openWindow(link);
    }),
  );
});
