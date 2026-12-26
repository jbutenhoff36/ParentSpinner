// KidSpin service worker: shows phone notifications and opens the app when one is tapped.
// When there is no connection it shows a short offline page. It never stores family data.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const OFFLINE_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KidSpin is offline</title>
<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font:17px/1.5 system-ui,sans-serif;background:#f4f2fb;color:#1d1733}main{padding:24px;text-align:center;max-width:22rem}h1{margin:0 0 8px;font-size:1.6rem}a{display:inline-block;margin-top:20px;padding:14px 28px;border-radius:999px;background:#5b3df0;color:#fff;font-weight:700;text-decoration:none}@media(prefers-color-scheme:dark){body{background:#14102a;color:#f3f0ff}}</style></head>
<body><main><h1>You're offline</h1><p>KidSpin needs a connection. Your family's days and spins are safe.</p><a href="">Try again</a></main></body></html>`;

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate" || event.request.method !== "GET") return;
  event.respondWith(fetch(event.request).catch(() => new Response(OFFLINE_PAGE, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } })));
});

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
      icon: "/icon-192.png?v=3",
      badge: "/icon-192.png?v=3",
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
