/**
 * Loki service worker: Web Push, and one honest page when there is no network.
 *
 * Scope: root ("/") so notifications fire regardless of which app page is open
 * (or none — that's the point of background push).
 *
 * Three events:
 *  - "push"             — show the OS notification using the payload body
 *  - "notificationclick" — bring an open tab to focus, or open one at the URL
 *  - "fetch"            — a page load that cannot reach the server gets a page
 *                         that says so. Nothing is cached: no private page and
 *                         no answer of the API is ever kept on the device.
 */

const OFFLINE_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Loki · offline</title>
<style>
  :root { color-scheme: dark light; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center;
         font: 16px/1.5 system-ui, sans-serif; background: #0a0a0a; color: #ebebeb; }
  main { max-width: 22rem; padding: 2rem 1.5rem; }
  h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
  p { margin: 0 0 1.5rem; color: #a3a3a3; }
  button { min-height: 44px; padding: 0 1.25rem; border-radius: 999px; border: 1px solid #525252;
           background: transparent; color: inherit; font: inherit; }
  @media (prefers-color-scheme: light) {
    body { background: #f4f4f4; color: #0a0a0a; }
    p { color: #525252; }
    button { border-color: #a3a3a3; }
  }
</style>
</head>
<body>
<main>
  <h1>You are offline</h1>
  <p>Loki could not reach its server, so this page was not loaded. Work that is running keeps running; it does not need this screen.</p>
  <button type="button" onclick="location.reload()">Try again</button>
</main>
</body>
</html>`;

const STATIC_CACHE = "loki-static-v1";

function isImmutableStaticAsset(request) {
  if (request.method !== "GET") return false;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return false;
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/app-icons/") ||
    url.pathname === "/icon.svg"
  );
}

self.addEventListener("fetch", (event) => {
  // Never cache private HTML pages or API responses. Cache only immutable
  // static bundles and app icons so installed mobile PWA launches feel instant.
  if (isImmutableStaticAsset(event.request)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then((cache) =>
        cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request).then((res) => {
            if (res.ok) cache.put(event.request, res.clone());
            return res;
          });
        }),
      ),
    );
    return;
  }
  if (event.request.mode !== "navigate") return;
  event.respondWith(
    fetch(event.request).catch(
      () =>
        new Response(OFFLINE_PAGE, {
          status: 503,
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
        }),
    ),
  );
});

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== STATIC_CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("push", (event) => {
  let data = { title: "Loki", body: "Agent update", url: "/inbox", tag: "loki" };
  if (event.data) {
    try {
      data = { ...data, ...event.data.json() };
    } catch {
      data.body = event.data.text() || data.body;
    }
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      tag: data.tag,
      data: { url: data.url, stall: data.stall },
      actions: data.actions || [],
      // Coalesce same-tag notifications instead of stacking; the user only
      // needs to see the latest state for a given tab.
      renotify: false,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  const url = event.notification.data?.url || "/inbox";
  event.notification.close();
  const stall = event.notification.data?.stall;
  if (stall && event.action) {
    // Nudge or cancel a quiet session from the notification (R39). The server
    // looks at the session again first; what came of it is said here.
    event.waitUntil(
      (async () => {
        let said = "It was not sent. Open Loki to try again.";
        try {
          const res = await fetch("/api/control/session-stall", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tab: stall.tab, channel: stall.channel, act: event.action }),
          });
          const body = await res.json();
          said = body.message || body.error || said;
        } catch {
          /* said above */
        }
        await self.registration.showNotification(event.notification.title, {
          body: said,
          tag: event.notification.tag,
          data: { url },
        });
      })(),
    );
    return;
  }
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // Focus a Loki tab if one's already open; navigate it to the target.
      for (const client of all) {
        try {
          const u = new URL(client.url);
          if (u.origin === self.location.origin) {
            await client.focus();
            if ("navigate" in client) await client.navigate(url);
            return;
          }
        } catch {
          /* ignore */
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
