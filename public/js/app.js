// Rotation — routeur et coquille de l'application.
import { store } from './store.js';
import { resolve } from './engine.js';
import { html, raw, toStr, toast } from './ui.js';
import { shell, netBadge } from './views/shell.js';

const root = document.getElementById('app');
let current = null; // { view, params, query, t, cleanup }

export function parseRoute() {
  const promoPath = location.pathname.match(/\/p\/([a-z0-9_-]+)\/?$/i);
  const hash = location.hash.replace(/^#\/?/, '');
  const [path, qs] = hash.split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  if (!parts.length && promoPath) return { name: 'promo', params: [promoPath[1]], query };
  const name = parts[0] || 'home';
  return { name, params: parts.slice(1), query };
}

/**
 * Chaque écran est un module chargé à la demande : un joueur qui scanne le QR d'un terrain
 * ne télécharge que la feuille de match, pas l'administration ni la buvette.
 * [fichier, fonction exportée]
 */
const VIEWS = {
  home: ['home', 'homeView'],
  new: ['wizard', 'wizardView'],
  admin: ['admin', 'view'],
  t: ['portal', 'view'],
  live: ['live', 'view'],
  court: ['sheet', 'courtView'],
  match: ['sheet', 'matchView'],
  p: ['promo', 'view'],
  promo: ['promo', 'view'],
  inscription: ['promo', 'registerView'],
  print: ['print', 'view'],
  caisse: ['bar', 'caisseView'],
  accueil: ['bar', 'accueilView'],
  rotations: ['bar', 'rotationsView'],
  carte: ['bar', 'carteView'],
  don: ['charity', 'donView'],
  'ecran-buvette': ['barscreen', 'view'],
  photos: ['../modules/photos/share', 'view'],
  suivi: ['../modules/signup/track', 'view'],
  incrustation: ['../modules/diffusion/overlay', 'view'],
};
/**
 * Canaux suivis par chaque écran public : il ne se redessine que si l'un d'eux change.
 * « lazy » : changements regroupés (au plus un redessin toutes les 30 s), ex. la cagnotte qui compte la buvette.
 * Écrans absents de la liste (organisation, caisse) : ils suivent tout.
 */
const FOLLOW = {
  t: { channels: ['core', 'promo', 'photos', 'fun'], lazy: ['bar'] },
  live: { channels: ['core', 'promo', 'photos', 'fun'], lazy: ['bar'] },
  court: { channels: ['core'] },
  match: { channels: ['core'] },
  p: { channels: ['core'] },
  promo: { channels: ['core'] },
  inscription: { channels: ['core'] },
  accueil: { channels: ['core'] },
  rotations: { channels: ['core'] },
  don: { channels: ['core'], lazy: ['bar'] },
  carte: { channels: ['core', 'bar'] },
  photos: { channels: ['core', 'photos'] },
  suivi: { channels: ['core'] },
  incrustation: { channels: ['core'] },
};
const modules = {};
const loadModule = (file) => (modules[file] ??= import(`./views/${file}.js`).catch((e) => { delete modules[file]; throw e; }));
async function viewFor(name) {
  const [file, fn] = VIEWS[name] || VIEWS.home;
  return (await loadModule(file))[fn];
}

export function go(hash) { if (location.hash !== hash) location.hash = hash; else render(); }

/** Contexte commun à toutes les vues. */
async function loadCtx(route) {
  const id = route.params[0];
  if (!id || route.name === 'new') { store.watch(null); return { route }; }
  const t = await store.get(id);
  store.watch(t ? id : null);
  if (!t) return { route, missing: true };
  return { route, t, ...resolve(t) };
}

let renderSeq = 0;
export async function render({ soft = false } = {}) {
  const seq = ++renderSeq;
  const route = parseRoute();
  let ctx, fn;
  try { [fn, ctx] = await Promise.all([viewFor(route.name), loadCtx(route)]); }
  catch (e) { return renderFailed(e, soft); }
  if (seq !== renderSeq) return;
  if (ctx.t) announce(route, ctx.t);
  ctx.rerender = () => render({ soft: true });
  ctx.go = go;
  ctx.store = store;
  if (ctx.missing) {
    document.body.className = '';
    root.replaceChildren(); root.innerHTML = toStr(html`${shell()}<main class="wrap narrow"><div class="empty"><h2>Tournoi introuvable</h2><p>Le lien est peut-être incomplet, ou le tournoi a été supprimé.</p><a class="btn" href="#/">Retour à l’accueil</a></div></main>`);
    return;
  }
  // Ne pas écraser une saisie en cours lors d'une mise à jour en arrière-plan
  if (soft && current?.view === fn && current.keep?.()) return;
  ctx.repaint = () => paint(fn, ctx, true, renderSeq).catch((e) => renderFailed(e, true));
  try { await paint(fn, ctx, soft, seq); }
  catch (e) { renderFailed(e, soft); }
}

/**
 * Une erreur d'affichage ne doit jamais laisser un écran blanc (grand écran, feuille de match) :
 * on garde ce qui est affiché et on réessaie quelques secondes plus tard.
 */
let retryTimer = null;
function renderFailed(e, soft) {
  console.error('Affichage impossible, nouvel essai dans 5 s', e);
  if (!e?.status) reportError(`(affichage) ${e?.message || e}`, '', 0, 0, e?.stack);
  if (!soft && !root.childElementCount) root.innerHTML = '<main class="wrap narrow"><div class="empty"><h2>Chargement…</h2><p>Nouvel essai dans quelques secondes.</p></div></main>';
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => render({ soft: true }), 5000);
}

/**
 * Mises à jour en arrière-plan : pendant un match, il en arrive une à chaque point marqué.
 * On les regroupe (au plus un rafraîchissement toutes les 0,7 s, jamais deux en même temps).
 */
let busy = false, again = false, lastRun = 0, softTimer = null;
function scheduleSoft() {
  if (busy) { again = true; return; }
  if (softTimer) return;
  softTimer = setTimeout(async () => {
    softTimer = null;
    busy = true; lastRun = Date.now();
    try { await render({ soft: true }); } finally {
      busy = false;
      if (again) { again = false; scheduleSoft(); }
    }
  }, Math.max(0, 700 - (Date.now() - lastRun)));
}

/** Dessine une vue avec un contexte déjà chargé (repaint = sans relire les données). */
let paintSeq = 0;
async function paint(fn, ctx, soft, seq) {
  const mine = ++paintSeq; // deux dessins en même temps : seul le dernier s'installe (sinon minuteurs en double)
  current?.cleanup?.();
  const out = await fn(ctx);
  if (seq !== renderSeq || mine !== paintSeq) return;
  document.body.className = out.bodyClass || '';
  document.title = out.title ? `${out.title} · Rotation` : 'Rotation · Tournois de volley et multisport';
  const scrollY = soft ? scrollY0() : 0;
  const focus = soft ? focusKey(document.activeElement) : null;
  const el = document.createElement('div');
  el.innerHTML = toStr(out.html);
  root.replaceChildren(el);
  out.mount?.(el);
  const follow = FOLLOW[ctx.route?.name] || {};
  current = { view: fn, cleanup: () => out.cleanup?.(), keep: out.keep, channels: out.channels || follow.channels, lazy: out.lazy || follow.lazy };
  if (soft) window.scrollTo(0, scrollY); else window.scrollTo(0, 0);
  // La page est redessinée à chaque point marqué : le clavier (et le lecteur d'écran) reste sur le même bouton
  if (focus) { try { el.querySelector(focus)?.focus({ preventScroll: true }); } catch { /* sélecteur invalide */ } }
}

/** Sélecteur qui retrouve l'élément actif après un redessin (même action, même cible). */
function focusKey(a) {
  if (!a || a === document.body || !root.contains(a)) return null;
  if (a.id) return `#${CSS.escape(a.id)}`;
  const attrs = ['data-act', 'data-k', 'data-i', 'data-add', 'data-rm', 'data-method', 'data-f', 'data-path', 'data-mid', 'name'];
  const sel = attrs.filter((k) => a.hasAttribute(k)).map((k) => `[${k}="${CSS.escape(a.getAttribute(k))}"]`).join('');
  return sel ? `${a.tagName.toLowerCase()}${sel}` : null;
}
const scrollY0 = () => window.scrollY;

// ------------------------------------------------------------------ démarrage
await store.init();
store.subscribe((msg) => {
  const r = parseRoute();
  if (msg.type === 'net') return refreshNet();
  if (msg.type === 'announce') return;
  if (!(!msg.id || r.params[0] === msg.id || r.name === 'home')) return;
  // L'écran affiché ne suit que certains canaux (ex. le grand écran ignore les ventes de la buvette) :
  // une mise à jour qui ne le concerne pas ne le redessine pas. « lazy » : regroupé, au plus toutes les 30 s.
  const want = current?.channels, lazy = current?.lazy || [];
  if (msg.ch && want) {
    if (msg.ch.some((c) => want.includes(c))) return scheduleSoft();
    if (msg.ch.some((c) => lazy.includes(c))) return scheduleLazy();
    return;
  }
  scheduleSoft();
});
let lazyTimer = null;
function scheduleLazy() {
  if (lazyTimer) return;
  lazyTimer = setTimeout(() => { lazyTimer = null; scheduleSoft(); }, 30000);
}
addEventListener('hashchange', () => render());
loadModule('components').then((m) => m.rearmSoundOnGesture()).catch(() => {});
// Pas de code JavaScript dans les attributs HTML (interdit par la politique de sécurité de la page) :
// formulaires de réglages qui s'enregistrent champ par champ, et bouton « Imprimer ».
document.addEventListener('submit', (e) => { if (e.target.matches?.('form[data-nosubmit]')) e.preventDefault(); });
document.addEventListener('click', (e) => { if (e.target.closest?.('[data-print]')) window.print(); });

/** Met à jour les voyants de connexion sans redessiner la page (et toutes les 5 s, pour l'état « lent »). */
function refreshNet() {
  const badge = toStr(netBadge());
  document.querySelectorAll('.net').forEach((n) => { if (n.outerHTML !== badge) n.outerHTML = badge; });
}
setInterval(refreshNet, 5000);

// Erreurs JavaScript sur les appareils : remontées au serveur (sans jeton ni code), 5 au plus par chargement
const seenErr = new Set();
function reportError(msg, src = '', line = 0, col = 0, stack = '') {
  if (store.mode !== 'server' || seenErr.size >= 5 || !msg || seenErr.has(msg)) return;
  seenErr.add(msg);
  const body = JSON.stringify({ msg: String(msg).slice(0, 300), src: String(src).replace(location.origin, ''), line, col, stack: String(stack || '').slice(0, 900), view: location.hash.split('?')[0].slice(0, 80), v: document.documentElement.dataset.v || '' });
  fetch('api/client-error', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
}
addEventListener('error', (e) => { if (e.message) reportError(e.message, e.filename, e.lineno, e.colno, e.error?.stack); });
addEventListener('unhandledrejection', (e) => { const r = e.reason; if (r && !r.status && r.name !== 'AbortError' && r.name !== 'TimeoutError') reportError(`(promesse) ${r.message || r}`, '', 0, 0, r.stack); });

render();

/** Appareil de l'organisation (admin, grand écran, buvette…) : on garde tous les écrans pour tenir hors ligne. */
let warmed = false;
function warmIfOrganizer() {
  if (warmed || !['home', 'new', 'admin', 'live', 'caisse', 'accueil', 'rotations', 'print'].includes(parseRoute().name)) return;
  warmed = true;
  navigator.serviceWorker.ready.then((r) => r.active?.postMessage('warm')).catch(() => { warmed = false; });
}

// Le code est gardé sur l'appareil (service worker) et n'est retéléchargé qu'à la publication d'une nouvelle version.
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    // écrans allumés toute la soirée (grand écran, admin) : on regarde de temps en temps s'il y a une nouvelle version
    setInterval(() => reg.update().catch(() => {}), 30 * 60000);
    warmIfOrganizer();
  }).catch(() => { /* facultatif */ });
  addEventListener('hashchange', warmIfOrganizer);
  // Nouvelle version installée pendant que la page est ouverte
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return; // première visite : rien à faire
    const r = parseRoute();
    if (r.name === 'live') location.reload(); // grand écran : on passe à la nouvelle version tout de suite
    else toast('Nouvelle version de l’application installée : elle sera utilisée au prochain chargement de la page');
  });
}

// Annonces : affichées en bandeau sur toutes les pages publiques (sans requête supplémentaire)
let lastAnn = null;
function announce(route, t) {
  if (!['t', 'live', 'court', 'match'].includes(route.name)) return;
  const a = t?.announcements?.at(-1);
  if (a && a.id !== lastAnn && Date.now() - new Date(a.at).getTime() < 120000) { lastAnn = a.id; toast(a.text, 'ann'); }
}

export { raw };
