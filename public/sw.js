// KidSpin service worker: shows phone notifications and opens the app when one is tapped.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "KidSpin", body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "KidSpin", {
      body: data.body || "",
      icon: "/icon-192.png?v=2",
      badge: "/icon-192.png?v=2",
      tag: data.tag,
      renotify: !!data.tag,
      data: { url: data.url || "/" },
    }),
  );
});

// Tapping a notification opens the screen it is about (its url, e.g. "/#needs-ok" or "/spin?type=bad").
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(openOrFocus(url));
});

async function openOrFocus(url) {
  const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const win = wins.find((w) => w.url.startsWith(self.location.origin));
  if (!win) return self.clients.openWindow(url);
  // Focus first: browsers only allow it right after the tap.
  const focused = await win.focus().catch(() => win);
  // Ask the open app to switch screens itself (fast, keeps its state).
  if (await askToOpen(focused || win, url)) return;
  // An older page that doesn't answer: load the screen instead.
  try {
    if (await (focused || win).navigate(url)) return;
  } catch {}
  return self.clients.openWindow(url);
}

function askToOpen(client, url) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(false), 1500);
    channel.port1.onmessage = () => {
      clearTimeout(timer);
      resolve(true);
    };
    try {
      client.postMessage({ type: "kidspin-open", url }, [channel.port2]);
    } catch {
      clearTimeout(timer);
      resolve(false);
    }
  });
}
