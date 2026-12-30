const scope = new URL(self.registration.scope);
const prefix = `spottr-s01-shell:${scope.pathname}:`;
const cacheName = `${prefix}26`;
const shell = new URL('index.html', scope).href;
const assets = [shell, ...['app.mjs','workout.mjs','save.mjs','summary.mjs','closeout.mjs','closeout.css','queue.mjs','template.mjs','template-view.mjs','gym-view.mjs','gym.css','exercise.mjs','exercise-view.mjs','local-media-viewer.mjs','exercise-setup-frames.mjs','exercise-editor.mjs','exercise-media-editor.mjs','photo-preparation.mjs','video-preparation.mjs','vp8-webm.mjs','primary-rail.mjs','exercise.css','copy.css','kit.css','states.css','queue.css','press.svg','spot.svg']
  .concat('workouts-view.mjs','workouts.css').map(path => new URL(path,scope).href)];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets.map(url => new Request(url,{cache:'reload'})))));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await Promise.all((await caches.keys()).filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('message', event => {
  if (event.data === 'spottr:database-version') event.ports[0]?.postMessage(4);
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== scope.origin) return;
  const asset = event.request.mode === 'navigate' && url.pathname === scope.pathname ? shell : url.href;
  if (!assets.includes(asset)) return;
  event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(asset)) ?? fetch(event.request)));
});