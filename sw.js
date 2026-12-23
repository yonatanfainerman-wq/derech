// Network first for the app's own files; the cache only covers being offline. Live data is never cached.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); if (r.ok) caches.open('derech').then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
