/* global self, caches, fetch, Response, URL, AbortController, setTimeout, clearTimeout */
// Opens the app without a signal. It keeps only the start page and its files: never an answer of the
// API or a quote of a client. The captures live in IndexedDB, which this file must not touch.
const version = new URL(self.location.href).searchParams.get('v') ?? 'local';
const shell = `shell-${version}`;
const start = '/';

/** Saves the start page together with the files that it and its styles name, so both are always of the same version. */
async function keep(response) {
  const html = await response.clone().text();
  const files = [...new Set(html.match(/\/(?:_next\/static|brand)\/[^"'\\\s?)]+(?:\?[^"'\\\s)]*)?/g) ?? [])];
  const cache = await caches.open(shell);
  const save = (names) => Promise.all(names.map(async (file) => (await cache.match(file)) ?? cache.add(file)));
  await save(files);
  for (const style of files.filter((file) => /\.css(\?|$)/.test(file))) {
    const text = (await (await cache.match(style))?.text()) ?? '';
    const named = [...text.matchAll(/url\(["']?([^"')]+)/g)].map(([, name]) => new URL(name, new URL(style, self.location.origin)));
    await save([...new Set(named.filter(({ origin, pathname }) => origin === self.location.origin && /^\/(_next\/static|brand)\//.test(pathname)).map(({ pathname, search }) => pathname + search))]);
  }
  await cache.put(start, response);
}

self.addEventListener('install', (event) => {
  event.waitUntil(fetch(start, { cache: 'no-store', redirect: 'error' }).then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return keep(response);
  }));
});

// The one before goes only when no page uses it any more.
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter((name) => name.startsWith('shell-') && name !== shell);
    await Promise.all(old.map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

/** The newest page if there is a signal. For the start page, one that does not answer counts as none, and so does a server that fails. */
async function open(event) {
  const waiting = new AbortController();
  const isStart = new URL(event.request.url).pathname === start;
  const timer = isStart ? setTimeout(() => waiting.abort(), 8000) : undefined;
  try {
    const response = await fetch(event.request, { signal: waiting.signal });
    clearTimeout(timer); // it answered: a slow page can take as long as it needs
    if (isStart && response.ok && !response.redirected) event.waitUntil(keep(response.clone()).catch(() => {}));
    return (isStart && response.status >= 500 && (await caches.match(start))) || response;
  } catch {
    clearTimeout(timer);
    return (await caches.match(start)) ?? Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin || pathname.startsWith('/api/') || pathname.startsWith('/cotizacion/')) return;
  if (request.mode === 'navigate') event.respondWith(open(event));
  // These files never change under the same name.
  else if (pathname.startsWith('/_next/static/') || pathname.startsWith('/brand/')) event.respondWith(caches.match(request).then((saved) => saved ?? fetch(request)));
});

// Every notice must show something: a browser removes the permission of an app that receives in silence.
self.addEventListener('push', (event) => {
  let message = {};
  try { message = event.data?.json() ?? {}; } catch { /* it still shows that something arrived */ }
  const { id, title = 'ContruControl', body = 'Tienes un aviso nuevo.' } = message;
  event.waitUntil(self.registration.showNotification(title, { body, tag: id, icon: '/brand/app-icon-192.png' }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(([open]) => (open ? open.focus() : self.clients.openWindow(start))));
});
