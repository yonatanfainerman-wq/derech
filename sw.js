// The app's own files: network first, the cache only covers being offline.
// Map tiles: cache first, so places seen before appear at once. Timetables and live data are never cached.
const TILES = 'https://tiles.openfreemap.org', MAX = 900;
const trim = async c => { const k = await c.keys(); if (k.length > MAX) await Promise.all(k.slice(0, k.length - MAX + 100).map(x => c.delete(x))); };
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  if (u.origin === TILES) return e.respondWith(caches.open('tiles').then(async c => {
    const hit = await c.match(e.request), get = () => fetch(e.request).then(r => { if (r.ok) { c.put(e.request, r.clone()); if (Math.random() < .03) e.waitUntil?.(trim(c)); } return r; });
    // Tiles carry their version in the address. The style and the tile list do not, so they are refreshed behind the scenes.
    if (!hit) return get(); if (!/\.(pbf|png)$/.test(u.pathname)) get().catch(() => {}); return hit;
  }));
  if (u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); if (r.ok) caches.open('derech').then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
