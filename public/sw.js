// Service worker : l'application est gardée sur le téléphone (et sur le Mac) et fonctionne hors ligne.
// Chaque fichier a son empreinte (FILES) : à la publication d'une nouvelle version, seuls les fichiers
// modifiés sont retéléchargés ; les autres sont repris de la version précédente gardée sur l'appareil.
// FILES et VERSION sont recalculés par « npm run version » (et vérifiés par « npm test »).
const VERSION = '80c1f1067871';
const FILES = {
  'index.html': 'd5e92ce1f64d',
  'css/app.css': 'fa509dbf8406',
  'fonts/barlow-condensed-latin-600-normal.woff2': '215a93c696f4',
  'fonts/barlow-condensed-latin-700-normal.woff2': '3787a5a41917',
  'fonts/barlow-condensed-latin-800-normal.woff2': '2515494e8cc2',
  'fonts/barlow-latin-400-normal.woff2': 'b0a8ad37ac45',
  'fonts/barlow-latin-500-normal.woff2': 'cd759df8ef9e',
  'fonts/barlow-latin-600-normal.woff2': '4b52ddd4836b',
  'icons/icon-192.png': '754c32c719a8',
  'icons/icon.svg': '6c1046e37ff0',
  'js/app.js': '5266aeb88b00',
  'js/club.js': '6600b2907b35',
  'js/demo.js': '82ff1e68b7cf',
  'js/engine.js': '42440ff20693',
  'js/money.js': '2bfaad7cf0be',
  'js/rules.js': '009476ccb298',
  'js/sound.js': '22d383b418b8',
  'js/store.js': '4442924dc9a8',
  'js/time.js': '429429d4c429',
  'js/ui.js': '5d276ec77091',
  'js/views/admin.js': '456eabcbf4b1',
  'js/views/bar.js': '2f171f4c224f',
  'js/views/components.js': 'a82adb09ecd7',
  'js/views/home.js': '95e80a58e79c',
  'js/views/live.js': '7611e8249f16',
  'js/views/portal.js': 'a7e4b7a99eff',
  'js/views/print.js': 'f6849883b64c',
  'js/views/promo.js': '896a28ca27cd',
  'js/views/settings.js': '0cdfb6040872',
  'js/views/sheet.js': 'a7a80449b684',
  'js/views/shell.js': '1f14506f7e44',
  'js/views/wizard.js': '92eb0b530836',
  'manifest.webmanifest': 'b615cca4ce3e',
  'sounds/trompe.mp3': '99090544c988',
  'vendor/qrcode.mjs': 'ea91d7118a53',
};
const CACHE = `rotation-${VERSION}`;
const key = (f) => `${f}?v=${FILES[f]}`;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all(Object.keys(FILES).map(async (f) => {
      const k = key(f);
      const kept = await caches.match(k); // déjà présent (version précédente) : rien à télécharger
      if (kept) return c.put(k, kept);
      const res = await fetch(f, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`${f} : ${res.status}`);
      await c.put(k, res);
    }));
    await self.skipWaiting();
  })());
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
    e.respondWith(caches.match(key(f)).then((hit) => hit || fetch(e.request)));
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
