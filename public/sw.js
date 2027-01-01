const CACHE = "midsnack-shell-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : "You have a new message." };
  }
  const title = payload.title || "MidSnack";
  const options = {
    body: payload.body || "You have a new message.",
    icon: payload.icon || "/m-192.png",
    badge: payload.badge || "/m-192.png",
    tag: payload.tag || "midsnack-social",
    renotify: true,
    data: { url: payload.url || "/account/" },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/account/", self.location.origin).href;
  if (new URL(target).origin !== self.location.origin) return;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      const existing = clients.find((client) => "focus" in client);
      if (existing) {
        existing.navigate(target);
        return existing.focus();
      }
      return self.clients.openWindow(target);
    }),
  );
});
