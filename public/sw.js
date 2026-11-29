/*
 * Service worker mínimo del tablero J Agro: existe para que el navegador permita instalar la app.
 * NO guarda datos (ventas, cartera, clientes): sólo la página /offline.html y el ícono. Las páginas
 * y las APIs siempre van a la red con la sesión; si no hay conexión se muestra /offline.html.
 */
const CACHE = 'jagro-shell-v1';
const SHELL = ['/offline.html', '/icons/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return; // el resto lo maneja el navegador, sin caché propia
  event.respondWith(fetch(event.request).catch(() => caches.match('/offline.html')));
});
