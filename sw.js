// Only cache static app files. Never intercept relay traffic, pairing data or commands.
const root = self.registration.scope;
const prefix = "wonnee-parent-shell:" + root + ":";
const cacheName = prefix + "27.1";
const url = path => new URL(path, root).href;
const entry = url("index.html");
const assets = new Set(["manifest.webmanifest", "icons/apple-touch-icon.png",
  "icons/icon-192.png", "icons/icon-512.png"].map(url));

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll([entry, ...assets].map(path => new Request(path, {cache:"reload"})));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const target = new URL(req.url);
  target.search = "";
  target.hash = "";
  const page = req.mode === "navigate" && (target.href === root || target.href === entry);
  if (!page && !assets.has(req.url)) return;
  const key = page ? entry : req.url;
  // A first visit after an update gets the new HTML without reloading an open form.
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    // The icon is part of the release. Don't wait on another network request
    // before opening the dialog or loading the page during a server outage.
    if (!page && target.pathname.endsWith(".png")) {
      const icon = await cache.match(key);
      if (icon) return icon;
    }
    let response;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      try {
        response = await fetch(key, {cache:"no-cache", signal:ctrl.signal});
      } finally { clearTimeout(timer); }
    } catch {
      const saved = await cache.match(key);
      if (!saved || !page) return saved || Response.error();
      // Some browsers report navigator.onLine=true on a cold offline launch.
      const html = (await saved.text()).replace("<html ", "<html data-offline ");
      return new Response(html, {headers:{"Content-Type":"text/html;charset=utf-8"}});
    }
    if (response.ok && !response.redirected &&
        (!page || response.headers.get("content-type")?.includes("text/html"))) {
      try { await cache.put(key, response.clone()); } catch { /* storage full */ }
      return response;
    }
    return (await cache.match(key)) || response;
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type:"window"});
    const existing = windows.find(w => w.url.startsWith(root));
    if (existing) {
      await existing.focus();
      existing.postMessage("open-messages");
    } else {
      await self.clients.openWindow(url("#messages"));
    }
  })());
});
