// Keeps the pages of the reading room for reading without a network (src/lib/serviceWorker.ts). The chapters
// themselves are in IndexedDB. Nothing from /api is ever kept here.
const PAGES = 'pages-v1';
const FONTS = 'fonts-v1';
const OFFLINE_PAGES = ['/app/offline', '/app/reader', '/app/library', '/app/settings'];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== PAGES && name !== FONTS) await caches.delete(name);
    await self.clients.claim();
  })());
});

// Every script and style that a page names, in its tags or in the data it carries for the router.
const filesOf = html => [...new Set([...html.matchAll(/static\/[\w\-./~%@()[\]]+?\.(?:js|css)/g)].map(([file]) => `/_next/${file}`))];

async function keepPages() {
  const pages = await Promise.all(OFFLINE_PAGES.map(async path => {
    const response = await fetch(path, { cache: 'no-store' });
    if (!response.ok || response.redirected) throw new Error(`${path} answered ${response.status}`);
    return { path, response, files: filesOf(await response.clone().text()) };
  }));
  const files = [...new Set(pages.flatMap(page => page.files))];
  const cache = await caches.open(PAGES);
  // Files first: a page is only replaced when everything it needs is here
  await Promise.all(files.map(async file => {
    if (await cache.match(file)) return; // Their names hold a hash of what is in them
    const response = await fetch(file);
    if (response.ok) await cache.put(file, response);
    else if (response.status !== 404) throw new Error(`${file} answered ${response.status}`);
  }));
  await Promise.all(pages.map(({ path, response }) => cache.put(path, response)));
  const wanted = new Set([...files, ...OFFLINE_PAGES]);
  for (const request of await cache.keys()) if (!wanted.has(new URL(request.url).pathname)) await cache.delete(request);
}

self.addEventListener('message', event => {
  if (event.data !== 'keep-pages') return;
  event.waitUntil(keepPages().then(() => true, err => {
    console.error('Failed to keep the pages:', err);
    return false;
  }).then(kept => event.ports[0]?.postMessage(kept)));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    if (url.pathname !== '/app' && !url.pathname.startsWith('/app/')) return;
    event.respondWith(fetch(request).catch(async err => {
      const cache = await caches.open(PAGES);
      const kept = await cache.match(url.pathname);
      if (kept) return kept;
      if (await cache.match('/app/offline')) return Response.redirect('/app/offline');
      throw err;
    }));
  } else if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(caches.open(PAGES).then(cache => cache.match(url.pathname)).then(kept => kept || fetch(request)));
  } else if (url.pathname.startsWith('/fonts/')) {
    event.respondWith(caches.open(FONTS).then(async cache => {
      const kept = await cache.match(url.pathname);
      if (kept) return kept;
      const response = await fetch(request);
      if (response.ok) await cache.put(url.pathname, response.clone());
      return response;
    }));
  }
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const path = event.notification.data?.path || '/app';
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' });
    if (!open) return self.clients.openWindow(path);
    await open.focus();
    return open.navigate(path);
  })());
});
