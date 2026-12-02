/* eslint-disable no-restricted-globals */
// Service worker for the SaaS logo pack. It answers requests for
// icon-packs/saas/<name>.svg by fetching the logo from the CDN, setting it on
// an isometric slab and caching the result, so only the logos you actually use
// are ever downloaded. It is imported by the app's service worker in
// production and registered on its own in development. The slab drawing matches scripts/build-saas-pack.mjs.
const SLAB_CACHE = 'fossflow-saas-slabs-v1';
const SLAB_CONFIG = 'fossflow-saas-config';

// Config: { cdn, selfhst } base URLs of the two logo catalogs.
const readConfig = async () => {
  const hit = await (await caches.open(SLAB_CONFIG)).match('/__cdn');
  if (!hit) return null;
  try {
    return JSON.parse(await hit.text());
  } catch {
    return null;
  }
};

const toBase64 = (text) => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
};

const slab = (logoSvg) =>
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">' +
  '<polygon points="26.8,140 200,240 200,268 26.8,168" fill="#c9ced6"/>' +
  '<polygon points="200,240 373.2,140 373.2,168 200,268" fill="#aab1bc"/>' +
  '<polygon points="200,40 373.2,140 200,240 26.8,140" fill="#f4f6f9" stroke="#d5dae1" stroke-width="2"/>' +
  '<g transform="matrix(1.247 0.72 -1.247 0.72 200 68)">' +
  `<image href="data:image/svg+xml;base64,${toBase64(logoSvg)}" width="100" height="100" preserveAspectRatio="xMidYMid meet"/>` +
  '</g></svg>';

// The page tells the worker which CDN to use, then waits for the answer.
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'saas-cdn') return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SLAB_CONFIG);
      await cache.put('/__cdn', new Response(JSON.stringify({ cdn: event.data.cdn, selfhst: event.data.selfhst })));
      event.ports[0]?.postMessage('ok');
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const match = new URL(event.request.url).pathname.match(/\/icon-packs\/saas\/(selfhst\/)?([^/]+)\.svg$/);
  if (!match) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(SLAB_CACHE);
      const hit = await cache.match(event.request.url);
      if (hit) return hit;
      const config = await readConfig();
      const cdn = ((match[1] ? config?.selfhst : config?.cdn) || '').replace(/\/$/, '');
      if (!cdn) return new Response('Logo CDN not configured', { status: 503 });
      const logo = await fetch(`${cdn}/svg/${decodeURIComponent(match[2])}.svg`);
      if (!logo.ok) return new Response('Logo not found', { status: 404 });
      const res = new Response(slab(await logo.text()), {
        headers: { 'Content-Type': 'image/svg+xml' }
      });
      await cache.put(event.request.url, res.clone());
      return res;
    })()
  );
});
