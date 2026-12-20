// Service worker : l'application est gardée sur le téléphone (et sur le Mac) et fonctionne hors ligne.
// Chaque fichier a son empreinte (FILES) : à la publication d'une nouvelle version, seuls les fichiers
// modifiés sont retéléchargés ; les autres sont repris de la version précédente gardée sur l'appareil.
// FILES et VERSION sont recalculés par « npm run version » (et vérifiés par « npm test »).
const VERSION = 'bee6f44121b6';
const FILES = {
  'index.html': 'd1d062abc28e',
  'css/app.css': '18cb8c9a90ce',
  'fonts/barlow-condensed-latin-600-normal.woff2': '215a93c696f4',
  'fonts/barlow-condensed-latin-700-normal.woff2': '3787a5a41917',
  'fonts/barlow-condensed-latin-800-normal.woff2': '2515494e8cc2',
  'fonts/barlow-latin-400-normal.woff2': 'b0a8ad37ac45',
  'fonts/barlow-latin-500-normal.woff2': 'cd759df8ef9e',
  'fonts/barlow-latin-600-normal.woff2': '4b52ddd4836b',
  'icons/icon-192.png': '754c32c719a8',
  'icons/icon.svg': '6c1046e37ff0',
  'js/app.js': 'b69cee038a07',
  'js/charts.js': '81ced371f8bc',
  'js/club.js': '1229f9c16f41',
  'js/demo.js': '82ff1e68b7cf',
  'js/engine.js': '3d192772744f',
  'js/formats/melee.js': '7a20268ae051',
  'js/icons.js': '7964f8845f4d',
  'js/modules/diffusion/admin.js': '455995ab5175',
  'js/modules/diffusion/common.js': '758df57e8b9c',
  'js/modules/diffusion/overlay.js': 'd952f3f213f8',
  'js/modules/diffusion/tv.js': '49ffa14fc5c1',
  'js/modules/fun/admin.js': '72dc3444faf4',
  'js/modules/fun/logic.js': '13d043085511',
  'js/modules/fun/portal.js': 'dad4e0b5c5dc',
  'js/modules/fun/tv.js': '775a4be14a80',
  'js/modules/index.js': 'b43629541c36',
  'js/modules/mail/admin.js': 'b1a5e5c335ff',
  'js/modules/mail/kinds.js': 'a6f4a7047bc6',
  'js/modules/notif/client.js': '28f85f0c8ff4',
  'js/modules/photos/admin.js': '268ee82d63f2',
  'js/modules/photos/common.js': '46c22eb25872',
  'js/modules/photos/share.js': '3a1680da36a1',
  'js/modules/photos/tv.js': 'ac449a2413a1',
  'js/modules/photos/zip.js': '0c4759194719',
  'js/modules/raffle/admin.js': 'af460329e70b',
  'js/modules/raffle/logic.js': 'e946a2af3171',
  'js/modules/raffle/portal.js': 'dfa86823f07e',
  'js/modules/raffle/tv.js': 'baa0038de48c',
  'js/modules/scenes.js': 'a4197a58f37a',
  'js/modules/signup/logic.js': '2110320f421f',
  'js/modules/signup/track.js': '1d3381355c49',
  'js/modules/soiree/logic.js': '46fe5fd05230',
  'js/modules/soiree/portal.js': 'a787669921f7',
  'js/money.js': '5a4d4de3f9d1',
  'js/qr.js': 'd4f1ad2c4acd',
  'js/rules.js': '2e44df72361f',
  'js/sound.js': '22d383b418b8',
  'js/store.js': '4613489c5c50',
  'js/time.js': '429429d4c429',
  'js/ui.js': '3212ef70ccb0',
  'js/views/admin.js': '8984804eeb95',
  'js/views/bar.js': 'f231ec01d23f',
  'js/views/barscreen.js': '9662c5f968a0',
  'js/views/charity.js': '5f3e6cea464d',
  'js/views/components.js': '2d1852a0a37e',
  'js/views/home.js': '63895feeda5e',
  'js/views/live.js': '5cd51bde2deb',
  'js/views/overlays.js': '9b54756a09ef',
  'js/views/portal.js': '9bbcbe3a8892',
  'js/views/print.js': '8c65dae41ae6',
  'js/views/promo.js': 'a2cf0e178b31',
  'js/views/settings.js': 'cc6ccac790cd',
  'js/views/sheet.js': 'b04bc2cdb219',
  'js/views/shell.js': '1f14506f7e44',
  'js/views/wizard.js': '772d2de1625e',
  'manifest.webmanifest': 'b615cca4ce3e',
  'sounds/trompe.mp3': '99090544c988',
  'vendor/qrcode.mjs': 'ea91d7118a53',
};
const CACHE = `rotation-${VERSION}`;
const key = (f) => `${f}?v=${FILES[f]}`;
// Écrans d'organisation (admin, buvette, réglages, affiches…) : pas téléchargés d'office sur le téléphone
// d'un joueur. Ils sont gardés dès leur premier usage, et l'appareil de l'organisateur les prend tous (« warm »).
const ON_DEMAND = /^(js\/views\/(admin|bar|settings|wizard|print|promo|home)\.js|js\/(club|demo|charts)\.js|vendor\/|sounds\/)/;

async function store(c, f) {
  const k = key(f);
  const kept = await caches.match(k); // déjà présent (version précédente) : rien à télécharger
  if (kept) return c.put(k, kept);
  const res = await fetch(f, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${f} : ${res.status}`);
  await c.put(k, res.clone());
  return res;
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all(Object.keys(FILES).map(async (f) => {
      if (!ON_DEMAND.test(f)) return store(c, f);
      const kept = await caches.match(key(f)); // un écran déjà utilisé reste disponible hors ligne
      if (kept) await c.put(key(f), kept);
    }));
    await self.skipWaiting();
  })());
});

// L'appareil de l'organisateur (admin, grand écran) garde tout, pour tenir sans réseau toute la soirée
self.addEventListener('message', (e) => {
  if (e.data !== 'warm') return;
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(Object.keys(FILES).map((f) => store(c, f).catch(() => {})))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k.startsWith('rotation-')).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const scope = new URL(self.registration.scope);
const fileOf = (url) => { const f = url.pathname.slice(scope.pathname.length); return f in FILES ? f : null; };

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;

  // Logos et sons du tournoi : contenu fixe pour une adresse donnée → cache d'abord
  if (url.pathname.includes('/api/media/')) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    })));
    return;
  }
  // Données du tournoi : toujours le serveur (c'est store.js qui gère les coupures)
  if (url.pathname.includes('/api/')) return;

  // Page de l'application (#/…) : la copie gardée sur le téléphone, instantanément
  if (e.request.mode === 'navigate' && (url.pathname === scope.pathname || url.pathname === `${scope.pathname}index.html`)) {
    e.respondWith(caches.match(key('index.html')).then((hit) => hit || fetch(e.request)));
    return;
  }
  // Code, styles, polices, son : la copie de cette version, sans requête réseau
  const f = fileOf(url);
  if (f) {
    e.respondWith(caches.match(key(f)).then((hit) => hit || caches.open(CACHE).then((c) => store(c, f)).catch(() => fetch(e.request))));
    return;
  }
  // Le reste (page de promotion /p/…, images de l'affiche…) : réseau d'abord, copie locale si la 4G ne répond pas
  e.respondWith((async () => {
    const net = fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    });
    net.catch(() => {});
    const slow = new Promise((ok) => setTimeout(ok, 4000)).then(() => caches.match(e.request));
    try { return (await Promise.race([net, slow])) || (await net); }
    catch { return (await caches.match(e.request)) || (e.request.mode === 'navigate' ? caches.match(key('index.html')) : Response.error()); }
  })());
});

// Notifications envoyées par le serveur (« Préparez-vous, vous jouez juste après sur le terrain 2 »)
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data?.text?.() || '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Tournoi', {
    body: d.body || '', tag: d.tag, renotify: true, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', vibrate: [200, 100, 200], data: { url: d.url || '' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL(scope.pathname + (e.notification.data?.url || ''), scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const w = list.find((c) => c.url.startsWith(scope.href));
    if (w) { w.navigate?.(target).catch(() => {}); return w.focus(); }
    return self.clients.openWindow(target);
  }));
});
