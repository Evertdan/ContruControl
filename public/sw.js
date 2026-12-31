/* global self, caches, fetch, Response, URL, AbortController, setTimeout, clearTimeout */
// Opens the app without a signal. It keeps the start page, the private screens that work without one,
// which come empty, and their files: never an answer of the API or a quote of a client. The captures live in IndexedDB, which this file must not touch.
const version = new URL(self.location.href).searchParams.get('v') ?? 'local';
const shell = `shell-${version}`;
const start = '/';
// The welcome and some private screens name them from their code, where nobody would find them.
const drawings = ['bodega', 'bomba', 'casa', 'equipo-casco', 'remodelacion'].map((name) => `/ilustraciones/${name}.svg`);

/** Saves a page together with the files that it and its styles name, so both are always of the same version. */
async function keep(response, page = start) {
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
  await cache.put(page, response);
}

self.addEventListener('install', (event) => {
  event.waitUntil(fetch(start, { cache: 'no-store', redirect: 'error' }).then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return Promise.all([keep(response), caches.open(shell).then((cache) => cache.addAll(drawings))]);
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

/** The newest page if there is a signal. For a kept page, a server that does not answer or fails counts as none. */
async function open(event) {
  const waiting = new AbortController();
  const { pathname: page, search } = new URL(event.request.url);
  const saved = await caches.match(page);
  const timer = saved ? setTimeout(() => waiting.abort(), 8000) : undefined;
  try {
    const response = await fetch(event.request, { signal: waiting.signal });
    clearTimeout(timer); // it answered: a slow page can take as long as it needs
    // With a search it may come with something chosen, and the kept one is for any.
    if (saved && !search && response.ok && !response.redirected) event.waitUntil(keep(response.clone(), page).catch(() => {}));
    return (response.status >= 500 && saved) || response;
  } catch {
    clearTimeout(timer);
    return saved ?? (await caches.match(start)) ?? Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin || pathname.startsWith('/api/') || pathname.startsWith('/cotizacion/')) return;
  if (request.mode === 'navigate') event.respondWith(open(event));
  // These files never change under the same name.
  else if (pathname.startsWith('/_next/static/') || pathname.startsWith('/brand/') || drawings.includes(pathname)) event.respondWith(caches.match(request).then((saved) => saved ?? fetch(request)));
});

// A screen says which ones must open without a signal. Each one is downloaded once for each version.
self.addEventListener('message', (event) => {
  const pages = (event.data?.keep ?? []).filter((page) => /^\/[a-z/]+$/.test(page) && !page.startsWith('/api/') && !page.startsWith('/cotizacion/'));
  event.waitUntil((async () => {
    const cache = await caches.open(shell);
    for (const page of pages) {
      if (await cache.match(page)) continue;
      const response = await fetch(page).catch(() => undefined);
      if (response?.ok && !response.redirected) await keep(response, page).catch(() => {});
    }
  })());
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
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(([open]) => (open ? open.focus() : self.clients.openWindow('/avisos'))));
});
