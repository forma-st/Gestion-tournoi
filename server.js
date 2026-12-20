#!/usr/bin/env node
// Serveur Tournoi — zéro dépendance. Sert la PWA, stocke les tournois en JSON,
// diffuse les mises à jour en direct (SSE). Fonctionne sans Internet sur un réseau local.
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { pickStorage } from './storage.js';
import { charityTotals, issueCard, cardSale, findCard, blankCards, cancelSale, changeSaleMethod, barLog, saleLine, consumed, offerSold } from './public/js/money.js';
import { moduleOn } from './public/js/modules/index.js';
import { resolve as resolveMatches, freshPin, dedupePins, fixSwiss } from './public/js/engine.js';
import { syncDraft } from './public/js/club.js';
import { publicFun } from './public/js/modules/raffle/logic.js';
import { funSettings, pollPossible, cleanText, hasLink, WALL_MAX, WALL_WAIT_MAX, TEXT_MAX, NAME_MAX } from './public/js/modules/fun/logic.js';
import { entryStatus, sweep as signupSweep, teamStatus, signupOn } from './public/js/modules/signup/logic.js';
import { mailer, mailOn, mailsForEvents, dueReminders, sendMails, renderMail, okEmail, MAIL_KINDS } from './server/mail.js';
import { vapidKeys, sendPush, dueNotifications, okSubscription, subId, PUSH_MAX } from './server/push.js';
import { photoBackend, putPhoto, dropPhotos, readImage, photoSettings, publicPhotos, mergeAdminPhotos, okPhotoUrl, PHOTO_MAX, PHOTO_WAIT_MAX } from './server/photos.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const PORT = +process.env.PORT || 8080;
const HOST = process.env.HOST || '0.0.0.0';
// Hébergement Vercel : fonctions sans état, pas de connexion permanente (les pages se rafraîchissent toutes seules)
const IS_VERCEL = !!process.env.VERCEL;
// Mode en ligne : adresse publique fixe (hébergement) ou tunnel depuis l'ordinateur du gymnase
const TAILSCALE = process.argv.includes('--tailscale') || process.env.TUNNEL === 'tailscale';
const TUNNEL = TAILSCALE || process.argv.includes('--tunnel') || process.env.TUNNEL === '1';
let publicUrl = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
const ONLINE = () => IS_VERCEL || TUNNEL || !!publicUrl;
// Clé organisateur : protège la création de tournois quand l'application est accessible depuis Internet
const ADMIN_KEY = (process.env.ADMIN_KEY || '').trim() || (TUNNEL || process.env.PUBLIC_URL ? crypto.randomBytes(3).toString('hex').toUpperCase() : '');
// Derrière un tunnel ou un hébergeur, l'adresse réelle du visiteur est dans les en-têtes
const TRUST_PROXY = IS_VERCEL || TUNNEL || process.env.TRUST_PROXY === '1';

const storage = pickStorage(DATA);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.txt': 'text/plain; charset=utf-8' };

// ------------------------------------------------------------------ stockage
const load = (id) => storage.get(id);

// Médias (logo du club, logos des partenaires, son de fin de temps) : stockés à part et servis avec un cache long.
// Le tournoi ne garde que leur adresse : il reste léger (≈ 25 Ko) et se recharge vite à chaque point marqué.
const DATA_URL = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i;
// Seuls des images et des sons sont acceptés : un fichier HTML ou JavaScript servi depuis l'adresse de
// l'application pourrait lire les codes gardés dans le navigateur des organisateurs.
const MEDIA_TYPES = /^(image\/(png|jpeg|gif|webp|avif|svg\+xml)|audio\/(mpeg|mp3|mp4|aac|ogg|wav|x-wav|wave|webm|x-m4a))$/i;
/** Adresse de média acceptable dans un tournoi : un média rangé par le serveur, ou une image/un son intégré. */
const okMediaRef = (v) => v == null || v === '' || (typeof v === 'string' && (/^api\/media\/[0-9a-f]{32}$/.test(v) || v.startsWith('data:')));
async function stashMedia(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return dataUrl;
  const m = dataUrl.length <= 1_500_000 && DATA_URL.exec(dataUrl);
  if (!m) throw Object.assign(new Error('Fichier trop lourd ou illisible'), { code: 413 });
  if (!MEDIA_TYPES.test(m[1])) throw Object.assign(new Error('Type de fichier non accepté : image ou son seulement'), { code: 415 });
  const hash = crypto.createHash('sha256').update(dataUrl).digest('hex').slice(0, 32);
  await storage.putMedia(hash, dataUrl);
  return `api/media/${hash}`;
}
/** Remplace les médias intégrés (data URL) par leur adresse. Renvoie true si le tournoi a changé. */
async function extractMedia(t) {
  let changed = false;
  for (const sp of Array.isArray(t.sponsors) ? t.sponsors : []) {
    if (sp && !okMediaRef(sp.logo)) { sp.logo = ''; changed = true; }
    if (typeof sp?.logo === 'string' && sp.logo.startsWith('data:')) { sp.logo = await stashMedia(sp.logo); changed = true; }
  }
  if (t.clubLogo != null && !okMediaRef(t.clubLogo)) { t.clubLogo = ''; changed = true; }
  if (typeof t.clubLogo === 'string' && t.clubLogo.startsWith('data:')) { t.clubLogo = await stashMedia(t.clubLogo); changed = true; }
  if (t.sound && typeof t.sound === 'object' && !okMediaRef(t.sound.data)) { t.sound.data = null; changed = true; }
  if (typeof t.sound?.data === 'string' && t.sound.data.startsWith('data:')) { t.sound.data = await stashMedia(t.sound.data); changed = true; }
  return changed;
}

// Un score peut être négatif : malus de départ (ex. −3 par set pour une équipe sans fille)
const cleanSets = (a) => (Array.isArray(a) ? a : []).slice(0, 7).map((x) => [Math.max(-99, Math.min(999, Math.round(+x?.[0] || 0))), Math.max(-99, Math.min(999, Math.round(+x?.[1] || 0)))]);
/**
 * Deux téléphones comptent le même match : chacun envoie ses sets et la version de départ (base).
 * Si quelqu'un a marqué entre-temps, on additionne les écarts au lieu d'écraser : aucun point perdu.
 */
export function mergeSets(cur, base, mine) {
  if (!base) return mine;
  if (JSON.stringify(cur) === JSON.stringify(base)) return mine;
  const n = Math.max(cur.length, mine.length);
  const out = [];
  for (let i = 0; i < n; i++) {
    // un set encore absent côté serveur part du même départ que l'envoyeur (malus éventuel compris)
    const b = base[i] || [0, 0], c = cur[i] || b, m = mine[i] || b;
    out.push([Math.max(-99, Math.min(999, c[0] + m[0] - b[0])), Math.max(-99, Math.min(999, c[1] + m[1] - b[1]))]);
  }
  return out;
}

/**
 * Modification par l'organisateur : quels canaux ont vraiment changé ? Ce que voient les joueurs et les
 * grands écrans (core), la buvette (bar), les animations (promo) ; sinon seulement l'organisation (admin).
 */
export function changedChannels(a, b) {
  const pub = (x) => { const v = publicView(x); for (const k of ['version', 'rev', 'updatedAt', 'buvette', 'promo', 'photos', 'fun']) delete v[k]; if (v._charity && !a.charity?.includeBuvette && !b.charity?.includeBuvette) delete v._charity.bar; return JSON.stringify(v); };
  const pick = (x, keys) => JSON.stringify(keys.map((k) => x[k] ?? null));
  const out = [];
  if (pub(a) !== pub(b)) out.push('core');
  if (pick(a, ['buvette', 'sales', 'cards', 'barCard']) !== pick(b, ['buvette', 'sales', 'cards', 'barCard'])) out.push('bar');
  for (const k of ['promo', 'photos', 'fun']) if (JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null)) out.push(k);
  return out.length ? out : ['admin'];
}

/** Conflit d'écriture (deux appareils en même temps) : la requête est rejouée sur la version à jour. */
class Conflict extends Error {}

/**
 * Canaux : chaque enregistrement dit CE QUI a changé. Les écrans ne se rechargent que pour ce qu'ils montrent :
 * une vente à la buvette (bar) ou un message à l'organisation (admin) ne fait pas recharger les grands écrans
 * ni les feuilles de match, qui suivent le tournoi lui-même (core).
 */
export const CHANNELS = ['core', 'bar', 'promo', 'admin', 'photos', 'fun'];
async function save(t, ch = 'core') {
  const chs = [].concat(ch).filter((c) => CHANNELS.includes(c));
  if (!chs.length) chs.push('core');
  const prev = t.version || 0, prevRev = t.rev;
  t.version = prev + 1;
  t.rev = { ...(t.rev || {}) };
  for (const c of chs) t.rev[c] = (t.rev[c] || 0) + 1;
  t.updatedAt = new Date().toISOString();
  if (!(await storage.put(t, prev))) { t.version = prev; t.rev = prevRev; throw new Conflict('Conflit d’écriture'); }
  broadcast({ type: 'update', id: t.id, version: t.version, ch: chs });
  return t;
}

/**
 * Notifications sur les téléphones après un changement de match (début ou fin) : envoyées tout de suite,
 * puis notées dans les abonnements pour ne jamais partir deux fois. Une erreur n'empêche jamais le score.
 */
async function notifyAfter(prev, t) {
  try {
    if (!moduleOn(t, 'notif')) return;
    const due = dueNotifications(prev, t).slice(0, 300);
    if (!due.length) return;
    const v = await vapidKeys(storage);
    const res = await Promise.all(due.map((d) => sendPush(d.sub, d.msg, v, publicUrl || 'https://gestion-tournoi.vercel.app')));
    const sent = new Map(), gone = new Set();
    due.forEach((d, i) => { if (res[i] === 'gone') gone.add(d.sub.id); else (sent.get(d.sub.id) || sent.set(d.sub.id, []).get(d.sub.id)).push(d.key); });
    logEvent('push', { tid: t.id, sent: res.filter((x) => x === 'ok').length, gone: gone.size, errors: res.filter((x) => x === 'error').length });
    for (let i = 0; i < 5; i++) {
      const cur = await load(t.id);
      if (!cur) return;
      cur.push = (cur.push || []).filter((s) => !gone.has(s.id)).map((s) => (sent.has(s.id) ? { ...s, sent: [...(s.sent || []), ...sent.get(s.id)].slice(-60) } : s));
      try { await save(cur, 'admin'); return; } catch (e) { if (!(e instanceof Conflict)) throw e; await new Promise((r) => setTimeout(r, 20 + Math.random() * 60)); }
    }
  } catch (e) { logEvent('push_error', { tid: t.id, error: String(e.message || e).slice(0, 200) }); }
}

/** Adresse publique de l'application, pour les liens des mails (jamais une adresse locale). */
function appBase(req, t) {
  if (publicUrl) return publicUrl;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '');
  if (host && !/^(localhost|127\.|\[::1\]|192\.168\.|10\.)/.test(host)) return `https://${host}`;
  return t?.publicBase || '';
}

/** Envoie des mails puis les note dans le journal du tournoi (rejoué en cas d'écriture simultanée). */
async function mailAndLog(t, list, req) {
  if (!list.length || !mailOn(t)) return [];
  const lines = await sendMails(t, list, appBase(req, t));
  if (!lines.length) return lines;
  for (let i = 0; i < 6; i++) {
    const cur = await load(t.id);
    if (!cur) return lines;
    cur.mailLog = [...(Array.isArray(cur.mailLog) ? cur.mailLog : []), ...lines].slice(-500);
    try { await save(cur, 'admin'); return lines; } catch (e) { if (!(e instanceof Conflict)) throw e; await new Promise((r) => setTimeout(r, 30 + Math.random() * 80)); }
  }
  console.error('  ⚠️  Journal des mails non enregistré (trop d’écritures simultanées)');
  return lines;
}

/**
 * Tâche quotidienne (Vercel Cron) ou toutes les 30 min (ordinateur du gymnase) : fait avancer les places
 * bloquées même si personne n'ouvre le site, et envoie les rappels J-15, J-7, J-2 et le merci du lendemain.
 */
async function dailyRun(onlyId, req) {
  const report = [];
  for (const t0 of onlyId ? [await load(onlyId)].filter(Boolean) : await storage.list()) {
    let t = t0;
    if (!t?.id || !(signupOn(t) || mailOn(t))) continue;
    const r = { id: t.id, events: 0, mails: 0 };
    if (signupOn(t)) {
      const copy = structuredClone(t);
      const ev = signupSweep(copy);
      if (ev.length) { try { t = await save(copy, 'core'); r.events = ev.length; await mailAndLog(t, mailsForEvents(t, ev), req); } catch (e) { if (!(e instanceof Conflict)) throw e; } }
    }
    const due = dueReminders(t);
    if (due.length) r.mails = (await mailAndLog(t, due, req)).filter((l) => l.ok).length;
    report.push(r);
  }
  return report;
}

async function listAll() {
  return (await storage.list()).filter((t) => t && t.id).map(summary).sort((x, y) => (x.date || '').localeCompare(y.date || ''));
}

/**
 * Forme minimale d'un tournoi : sans elle, une seule fiche abîmée ferait planter la liste pour tout le monde.
 * Renvoie un message d'erreur, ou '' si le document est utilisable.
 */
export function checkDoc(t) {
  if (!t || typeof t !== 'object' || Array.isArray(t)) return 'Tournoi illisible';
  for (const k of ['teams', 'matches', 'courts']) if (!Array.isArray(t[k])) return `Tournoi incomplet (${k})`;
  if (t.teams.length > 2000 || t.matches.length > 20000 || t.courts.length > 200) return 'Tournoi trop volumineux';
  if (t.teams.some((x) => !x || typeof x !== 'object' || typeof x.id !== 'string')) return 'Équipe illisible';
  if (t.matches.some((x) => !x || typeof x !== 'object' || typeof x.id !== 'string')) return 'Match illisible';
  if (t.courts.some((x) => !x || typeof x !== 'object' || typeof x.id !== 'string')) return 'Terrain illisible';
  if (t.players != null && !Array.isArray(t.players)) return 'Liste de joueurs illisible';
  if (t.draft != null && (typeof t.draft !== 'object' || (t.draft.teams != null && !Array.isArray(t.draft.teams)))) return 'Équipes provisoires illisibles';
  if (t.adminPin != null && !/^[A-Za-z0-9]{4,32}$/.test(String(t.adminPin))) return 'Code organisateur invalide (4 à 32 lettres ou chiffres)';
  return '';
}

const summary = (t) => ({ id: t.id, name: t.name, date: t.date, venue: t.venue, theme: t.theme, teams: (t.teams || []).filter((x) => x?.status === 'confirmed').length, maxTeams: t.registration?.maxTeams, courts: (t.courts || []).length, format: t.format?.type, version: t.version, fee: t.registration?.fee || 0, open: !!t.registration?.open && !t.archived, archived: !!t.archived, archivedAt: t.archivedAt || null });

/** Vue publique : sans code admin, jetons ni coordonnées. */
function publicView(t) {
  return {
    ...t,
    adminPin: undefined,
    volunteerPin: undefined,
    courts: t.courts.map((c) => ({ ...c, token: undefined })),
    matches: t.matches.map((m) => ({ ...m, token: undefined, ops: undefined })),
    messages: undefined,
    draft: undefined,
    players: (t.players || []).filter(Boolean).map((p) => ({ id: p.id, name: String(p.name || '').split(' ')[0] })),
    buvettePin: undefined,
    sales: undefined,
    cards: undefined,
    cashFund: undefined,
    buvette: (t.buvette || []).map((p) => ({ id: p.id, name: p.name, price: p.price, points: p.points, category: p.category, active: p.active, soldOut: p.stock != null && p.stock !== '' && (+p.stock - (t.sales || []).filter((x) => !x.cancelled).reduce((a, x) => a + consumed(x.items).filter((i) => i.pid === p.id).reduce((b, i) => b + i.qty, 0), 0)) <= 0 })),
    charity: t.charity ? { ...t.charity, donations: (t.charity.donations || []).filter((d) => d.validated).map((d) => ({ id: d.id, name: d.anonymous ? 'Anonyme' : d.name, amount: d.amount, message: d.message, at: d.at, validated: true })) } : t.charity,
    _charity: t.charity?.enabled ? charityTotals(t) : null,
    // mur photo : seulement les photos validées, et les plus récentes (l'album complet a sa propre adresse)
    photos: publicPhotos(t),
    mailLog: undefined,
    signupLog: undefined,
    push: undefined,
    // tombola : lots et gagnants (prénom), jamais la liste des acheteurs ni leurs téléphones
    fun: publicFun(t),
    // offres de la buvette animée, avec le nombre déjà vendu (les ventes ne sont pas publiques)
    promo: t.promo ? { ...t.promo, offers: (t.promo.offers || []).map((o) => ({ ...o, by: undefined, sold: o.qty ? offerSold(t, o) : undefined })) } : t.promo,
    teams: t.teams.map((x) => ({ id: x.id, name: x.name, status: x.status, color: x.color, players: x.players, captain: x.captain ? x.captain.split(' ')[0] : '', checkedIn: x.checkedIn, seed: x.seed, ...(x.handicap ? { handicap: x.handicap, handicapReason: x.handicapReason || '' } : {}), ...(x.setMalus ? { setMalus: x.setMalus } : {}) })),
  };
}

/** Organisateur du tournoi : son code à 4 chiffres, ou la clé organisateur générale (ADMIN_KEY) qui ouvre tous les tournois. */
const isMasterKey = (v) => !!ADMIN_KEY && !!v && String(v).length <= 80 && safeEq(String(v).trim().toUpperCase(), ADMIN_KEY.toUpperCase());
/** Compare un code saisi à un code attendu ; un code attendu absent ne correspond jamais à rien. */
const pinIs = (given, expected) => !!given && expected != null && expected !== '' && String(given).length <= 64 && safeEq(String(given), String(expected));

/**
 * Anti force brute : les codes sont courts (4 chiffres). Chaque code faux, sur n'importe quelle route,
 * est noté pour l'adresse du visiteur. Au-delà de AUTH_MAX codes faux DIFFÉRENTS en 10 minutes, ses codes
 * ne sont plus vérifiés du tout (il ne voit plus que la vue publique) jusqu'à la fin du délai.
 * Un ancien code resté dans un navigateur (renvoyé à chaque rafraîchissement) ne compte qu'une fois.
 */
const AUTH_MAX = 25, AUTH_WINDOW = 10 * 60000;
const authFails = new Map();
setInterval(() => { const now = Date.now(); for (const [k, b] of authFails) if (now - b.t > AUTH_WINDOW) authFails.delete(k); }, 60000).unref();
function authBlocked(req) {
  const ip = clientIp(req) || '?';
  const b = authFails.get(ip);
  return !!b && Date.now() - b.t <= AUTH_WINDOW && b.seen.size >= (isLoopback(ip) ? AUTH_MAX * 20 : AUTH_MAX);
}
function authFailed(req, ...values) {
  const ip = clientIp(req) || '?';
  const now = Date.now();
  let b = authFails.get(ip);
  if (!b || now - b.t > AUTH_WINDOW) { b = { seen: new Set(), t: now }; authFails.set(ip, b); }
  const before = b.seen.size;
  for (const v of values) if (v) b.seen.add(String(v).slice(0, 64));
  if (before < AUTH_MAX && b.seen.size >= AUTH_MAX && !isLoopback(ip)) logEvent('auth_blocked', { ip });
}

/**
 * Deuxième barrière, par tournoi et non par visiteur : la mémoire d'un serveur ne voit pas les essais reçus par
 * les autres (Vercel en fait tourner plusieurs, et changer d'adresse IP est facile). Les codes organisateur faux
 * sont donc comptés dans le stockage ; au-delà de ADMIN_LOCK codes différents en une heure, le code organisateur
 * de ce tournoi n'ouvre plus rien pendant l'heure. La clé organisateur générale et l'ordinateur du serveur
 * restent utilisables, pour que l'organisation garde la main.
 */
const ADMIN_LOCK = +process.env.ADMIN_LOCK || 200;

/** À appeler une fois par requête, avant toute décision : prépare la vérification du code organisateur. */
async function prepareAdmin(req, t) {
  const pin = req.headers['x-admin-pin'];
  req._lock = false;
  if (!pin || isLocalRequest(req) || isMasterKey(pin)) return;
  try { req._lock = (await storage.adminFailCount(t.id)) >= ADMIN_LOCK; } catch { req._lock = false; }
  if (!req._lock && !authBlocked(req) && !pinIs(pin, t.adminPin)) {
    try {
      const n = await storage.adminFail(t.id, pin);
      if (n === ADMIN_LOCK) logEvent('admin_lock', { tid: t.id, ip: clientIp(req) });
    } catch { /* stockage indisponible : la barrière par visiteur reste */ }
  }
}

const isAdmin = (req, t) => {
  if (req._admin && req._admin.t === t) return req._admin.ok;
  const pin = req.headers['x-admin-pin'], key = req.headers['x-admin-key'];
  let ok = false;
  if ((pin || key) && !authBlocked(req)) {
    ok = (!req._lock && pinIs(pin, t.adminPin)) || isMasterKey(key) || isMasterKey(pin);
    if (!ok) authFailed(req, pin && `p:${pin}`, key && `k:${key}`);
  }
  req._admin = { t, ok };
  return ok;
};
function safeEq(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ------------------------------------------------------------------ journal
/**
 * Une ligne JSON par événement, lisible par les journaux de Vercel comme par un humain dans le terminal.
 * Requêtes : toutes sur Vercel (ou avec LOG_REQUESTS=1) ; sur l'ordinateur du gymnase, seulement les erreurs,
 * les refus pour trop d'essais et les requêtes lentes, pour ne pas noyer la fenêtre pendant le tournoi.
 */
const LOG_ALL = IS_VERCEL || process.env.LOG_REQUESTS === '1';
function logEvent(event, data = {}) {
  console.log(JSON.stringify({ at: new Date().toISOString(), event, ...data }));
}

// ------------------------------------------------------------------ temps réel (SSE)
const clients = new Set();
const MAX_SSE = +process.env.MAX_SSE || 3000;
function broadcast(msg) {
  const data = `data: ${JSON.stringify(msg)}\n\n`;
  for (const res of clients) {
    // Téléphone qui ne lit plus (4G figée) : on le déconnecte plutôt que d'accumuler en mémoire ; il se reconnectera
    if (res.writableLength > 256 * 1024) { clients.delete(res); res.destroy(); continue; }
    try { res.write(data); } catch { clients.delete(res); }
  }
}
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25000).unref();

// ------------------------------------------------------------------ utilitaires HTTP
/**
 * En-têtes de sécurité envoyés avec chaque réponse. La page n'exécute que ses propres fichiers JavaScript
 * (aucun script en ligne ni venu d'ailleurs) : même un nom d'équipe piégé ne pourrait pas lancer de code.
 */
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob: https://*.public.blob.vercel-storage.com",
  "media-src 'self' data: blob:", "font-src 'self'", "connect-src 'self' https://*.public.blob.vercel-storage.com", "worker-src 'self'", "manifest-src 'self'",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');
const SECURITY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(self), microphone=(), geolocation=(), payment=()',
  'cross-origin-opener-policy': 'same-origin',
};
function secure(res, extra = {}) {
  const h = { ...SECURITY, ...extra };
  if (res.https) h['strict-transport-security'] = 'max-age=15552000';
  return h;
}

function send(res, code, body, headers = {}) {
  const json = typeof body !== 'string';
  let out = json ? JSON.stringify(body) : body;
  const h = secure(res, { 'content-type': json ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...headers });
  // Compression : le tournoi (JSON) passe de ≈ 25 Ko à ≈ 4 Ko, sur la 4G des joueurs ça compte
  if (res.gzipOk && out.length > 1024) { out = zlib.gzipSync(out, { level: 5 }); h['content-encoding'] = 'gzip'; h.vary = 'accept-encoding'; }
  res.writeHead(code, h);
  res.end(out);
}

/** Heure d'une opération faite hors ligne : date ISO valide (pas plus de 2 jours d'écart), sinon maintenant. */
function isoAt(v) {
  const d = typeof v === 'string' ? Date.parse(v) : NaN;
  return !isNaN(d) && Math.abs(Date.now() - d) < 2 * 86400000 ? new Date(d).toISOString() : new Date().toISOString();
}

async function readBody(req, limit = 2_000_000) {
  if (req._body !== undefined) return structuredClone(req._body); // requête rejouée après un conflit
  if (IS_VERCEL && req.body !== undefined) { // Vercel a déjà lu le corps de la requête
    const b = req.body;
    try { req._body = typeof b === 'string' ? JSON.parse(b || '{}') : Buffer.isBuffer(b) ? JSON.parse(b.toString('utf8') || '{}') : (b ?? {}); } catch { throw Object.assign(new Error('JSON invalide'), { code: 400 }); }
    if (!req._body || typeof req._body !== 'object' || Array.isArray(req._body)) req._body = {};
    return structuredClone(req._body);
  }
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw Object.assign(new Error('Corps trop volumineux'), { code: 413 }); chunks.push(c); }
  try { req._body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw Object.assign(new Error('JSON invalide'), { code: 400 }); }
  if (!req._body || typeof req._body !== 'object' || Array.isArray(req._body)) req._body = {}; // null, nombre, liste : corps vide
  return structuredClone(req._body);
}

const lanIps = () => Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);

const isLoopback = (a) => /^(::1|127\.|::ffff:127\.)/.test(a || '');
function clientIp(req) {
  if (req._ip !== undefined) return req._ip;
  const remote = req.socket?.remoteAddress;
  let ip = remote;
  if (TRUST_PROXY || isLoopback(remote)) {
    const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
    // Vercel remplace lui-même ces en-têtes ; Cloudflare impose cf-connecting-ip. Ailleurs (Tailscale, autre relais),
    // seule la dernière adresse a été ajoutée par le relais : les précédentes viennent du visiteur et peuvent être inventées.
    if (IS_VERCEL) ip = String(req.headers['x-real-ip'] || '') || xff[0] || remote;
    else if (TUNNEL && !TAILSCALE && req.headers['cf-connecting-ip']) ip = String(req.headers['cf-connecting-ip']);
    else if (xff.length) ip = xff.at(-1);
  }
  req._ip = ip;
  return ip;
}
/** Requête faite depuis l'ordinateur qui fait tourner le serveur (et pas relayée par le tunnel). */
const isLocalRequest = (req) => !IS_VERCEL && isLoopback(req.socket?.remoteAddress)
  && !req.headers['cf-connecting-ip'] && !req.headers['x-forwarded-for'] && !req.headers['tailscale-funnel-request']
  && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host || ''); // relayé par un tunnel : l'adresse est publique

const rateBucket = new Map();
setInterval(() => { const now = Date.now(); for (const [k, b] of rateBucket) if (now - b.t > 120000) rateBucket.delete(k); }, 60000).unref();
function rateLimited(req, key, max = 30, windowMs = 60000) {
  const ip = clientIp(req);
  // Adresse inconnue (relais sans en-tête) : tous les téléphones auraient la même → limite très large
  if (!ip || isLoopback(ip)) max *= 20;
  const k = `${key}|${ip}`;
  const now = Date.now();
  const b = rateBucket.get(k) || { n: 0, t: now };
  if (now - b.t > windowMs) { b.n = 0; b.t = now; }
  b.n++; rateBucket.set(k, b);
  return b.n > max;
}

/** Clé organisateur (création de tournois) : null si elle est bonne ou inutile, sinon l'erreur à renvoyer. */
function checkKey(req) {
  if (!ADMIN_KEY || isLocalRequest(req)) return null;
  const given = String(req.headers['x-admin-key'] || '').trim().toUpperCase();
  if (authBlocked(req) || rateLimited(req, 'key', 10)) return { status: 429, body: { error: 'Trop d’essais, patientez quelques minutes' } };
  if (given && isMasterKey(given)) return null;
  if (given) authFailed(req, `k:${given}`);
  return given
    ? { status: 401, body: { error: 'Clé organisateur incorrecte', code: 'admin_key_wrong' } }
    : { status: 401, body: { error: 'Clé organisateur requise pour créer un tournoi', code: 'admin_key' } };
}

const str = (v, max = 120) => String(v ?? '').trim().slice(0, max);

/** Vrai si deux rôles du tournoi (bénévole, buvette, équipes) partagent un code. Rapide : appelé à chaque requête. */
function pinsClash(t) {
  const seen = new Set([t.volunteerPin, t.buvettePin].filter((p) => p != null && p !== '').map(String));
  for (const x of t.teams) {
    if (!x || x.pin == null || x.pin === '') continue;
    const p = String(x.pin);
    if (seen.has(p)) return true;
    seen.add(p);
  }
  return false;
}

// ------------------------------------------------------------------ API
async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1); // sans "api"
  const method = req.method;

  // Écritures : uniquement en JSON. Un autre site ne peut pas envoyer ce type de requête sans l'accord du serveur
  // (contrôle CORS du navigateur), ce qui empêche de faire agir à son insu un navigateur déjà connecté.
  if (method !== 'GET' && method !== 'HEAD' && !/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) {
    return send(res, 415, { error: 'Requête refusée (format attendu : JSON)' });
  }

  if (parts[0] === 'push-key' && req.method === 'GET') {
    try { return send(res, 200, { key: (await vapidKeys(storage)).publicKey }); } catch { return send(res, 503, { error: 'Notifications indisponibles sur ce serveur' }); }
  }
  if (parts[0] === 'ping') return send(res, 200, { ok: true, server: true, lan: lanIps(), port: PORT, time: Date.now(), publicUrl, online: ONLINE(), realtime: !IS_VERCEL, hosted: IS_VERCEL, photos: photoBackend(IS_VERCEL, req), mail: mailer()?.name || null, keyRequired: IS_VERCEL || (!!ADMIN_KEY && !isLocalRequest(req)) });

  // Erreur JavaScript survenue sur un appareil : une ligne dans les journaux du serveur (Vercel : onglet Logs)
  if (parts[0] === 'client-error' && method === 'POST') {
    if (rateLimited(req, 'cerr', 10)) return send(res, 200, { ok: true });
    let b = {};
    try { b = await readBody(req, 8000); } catch { return send(res, 200, { ok: true }); }
    const cut = (v, n) => String(v ?? '').replace(/[\r\n]+/g, ' ').replace(/[?&](k|key|pin|token)=[^&\s#]*/gi, '').slice(0, n);
    console.warn('[client-error]', JSON.stringify({ msg: cut(b.msg, 300), at: cut(b.src, 160), line: +b.line || 0, col: +b.col || 0, view: cut(b.view, 80), v: cut(b.v, 20), ua: cut(req.headers['user-agent'], 120), stack: cut(b.stack, 900) }));
    return send(res, 200, { ok: true });
  }

  // État réel du serveur pour une surveillance externe : le stockage répond-il ?
  if (parts[0] === 'health' && method === 'GET') {
    try { await storage.ping(); return send(res, 200, { ok: true, storage: storage.kind }); }
    catch (e) { logEvent('health_ko', { storage: storage.kind, error: e.message }); return send(res, 503, { ok: false, storage: storage.kind, error: 'Stockage injoignable' }); }
  }

  if (parts[0] === 'events' && IS_VERCEL) return send(res, 204, '');
  if (parts[0] === 'events') {
    // Plafond de connexions permanentes : au-delà, les pages se rafraîchissent toutes seules (toutes les 10 s)
    if (clients.size >= MAX_SSE) return send(res, 503, { error: 'Trop de connexions en direct' });
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    res.write('retry: 3000\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  // Vérifier la clé organisateur sans rien créer (l'application la contrôle dès la saisie)
  if (parts[0] === 'key' && method === 'POST') {
    if (IS_VERCEL && !ADMIN_KEY) return send(res, 503, { error: 'Ajoutez la variable ADMIN_KEY dans les réglages du projet Vercel, puis redéployez.' });
    const keyErr = checkKey(req);
    return keyErr ? send(res, keyErr.status, keyErr.body) : send(res, 200, { ok: true });
  }

  if (parts[0] === 'tournaments' && method === 'GET') return send(res, 200, await listAll());

  // Tâche programmée (Vercel Cron, chaque matin) : places bloquées échues et rappels par mail
  if (parts[0] === 'cron' && method === 'GET') {
    const secret = process.env.CRON_SECRET;
    const ok = secret ? safeEq(String(req.headers.authorization || ''), `Bearer ${secret}`) : isLocalRequest(req) || isMasterKey(req.headers['x-admin-key']);
    if (!ok) return send(res, 401, { error: 'Non autorisé' });
    return send(res, 200, { ok: true, run: await dailyRun(null, req) });
  }

  // Médias (logos, sons) : contenu fixe pour une adresse donnée → cache d'un an dans les navigateurs
  if (parts[0] === 'media' && parts[1] && method === 'GET') {
    const d = await storage.getMedia(parts[1]);
    const m = d && DATA_URL.exec(d);
    if (!m || !MEDIA_TYPES.test(m[1])) return send(res, 404, { error: 'Média introuvable' });
    const buf = Buffer.from(m[2], 'base64');
    // sandbox : une image SVG ouverte seule ne peut exécuter aucun script
    res.writeHead(200, secure(res, { 'content-type': m[1].toLowerCase(), 'content-length': buf.length, 'cache-control': 'public, max-age=31536000, immutable', 'content-security-policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox", 'cross-origin-resource-policy': 'same-origin' }));
    return res.end(buf);
  }

  if (parts[0] === 'tournaments' && method === 'POST') {
    if (IS_VERCEL && !ADMIN_KEY) return send(res, 503, { error: 'Ajoutez la variable ADMIN_KEY dans les réglages du projet Vercel pour pouvoir créer des tournois.' });
    const keyErr = checkKey(req);
    if (keyErr) return send(res, keyErr.status, keyErr.body);
    const t = await readBody(req);
    if (!t || typeof t !== 'object' || !t.id || !/^[a-z0-9_-]{3,40}$/i.test(t.id)) return send(res, 400, { error: 'Identifiant invalide' });
    const bad = checkDoc(t);
    if (bad) return send(res, 400, { error: bad });
    if (await load(t.id)) return send(res, 409, { error: 'Ce tournoi existe déjà' });
    dedupePins(t);
    await extractMedia(t);
    if (t.photos) t.photos = (Array.isArray(t.photos) ? t.photos : []).filter((p) => okPhotoUrl(p?.url));
    t.version = 0;
    await save(t);
    return send(res, 201, t);
  }

  if (parts[0] !== 't' || !parts[1] || !/^[a-z0-9_-]{1,64}$/i.test(parts[1])) return send(res, 404, { error: 'Introuvable' });
  // Version seule : les pages hébergées sur Vercel la consultent toutes les quelques secondes
  // Sur Vercel, le CDN sert la même réponse à tous les téléphones pendant 2 s : une requête réelle au lieu d'une par téléphone
  if (parts[2] === 'v' && method === 'GET') return send(res, 200, storage.stamp ? await storage.stamp(parts[1]) : { version: await storage.version(parts[1]) }, IS_VERCEL ? { 'vercel-cdn-cache-control': 'max-age=2' } : {});
  let t = await load(parts[1]);
  if (!t) return send(res, 404, { error: 'Tournoi introuvable' });
  // Ancien tournoi avec logos ou son intégrés : on les range à part une fois pour toutes
  if (method === 'GET' && (t.sound?.data?.startsWith?.('data:') || t.clubLogo?.startsWith?.('data:') || (t.sponsors || []).some((x) => x?.logo?.startsWith?.('data:')))) {
    const copy = structuredClone(t);
    if (await extractMedia(copy)) { try { t = await save(copy); } catch { /* conflit : ce sera fait à la prochaine lecture */ } }
  }
  // Tournoi où deux rôles partagent un code (créé avant la vérification) : on redonne un code aux équipes en double
  if (pinsClash(t)) {
    const copy = structuredClone(t);
    const changed = dedupePins(copy);
    try { t = await save(copy); logEvent('pins_fixed', { tid: t.id, teams: changed.map((c) => c.id) }); } catch (e) { if (e instanceof Conflict) throw e; }
  }
  // Inscriptions avancées : il n'y a pas de tâche de fond, chaque passage fait avancer les places bloquées
  // (payée → confirmée, échue → libérée et proposée à la liste d'attente)
  if (signupOn(t)) {
    const copy = structuredClone(t);
    const ev = signupSweep(copy);
    if (ev.length) { try { t = await save(copy, 'core'); await mailAndLog(t, mailsForEvents(t, ev), req); } catch (e) { if (e instanceof Conflict) throw e; } }
  }
  req._admin = null;
  await prepareAdmin(req, t);
  const action = parts[2];

  if (!action && method === 'GET') return send(res, 200, isAdmin(req, t) ? t : publicView(t));

  // Vue publique d'une version précise (joueurs, grand écran) : contenu fixe pour une adresse donnée,
  // donc mise en cache par le CDN de Vercel → chaque version n'est lue qu'une fois, quel que soit le nombre de téléphones.
  // Jamais de données d'organisation ici : c'est toujours la vue publique, même avec un code.
  if (action === 'pub' && method === 'GET') {
    const same = String(t.version) === String(parts[3] || '');
    return send(res, 200, publicView(t), same && IS_VERCEL ? { 'vercel-cdn-cache-control': 'max-age=3600' } : {});
  }

  if (!action && method === 'PUT') {
    if (!isAdmin(req, t)) return send(res, 401, { error: 'Code organisateur incorrect' });
    const body = await readBody(req, 5_000_000);
    if (body.baseVersion !== t.version) return send(res, 409, { error: 'Version périmée', current: t });
    if (!body.doc || typeof body.doc !== 'object' || Array.isArray(body.doc)) return send(res, 400, { error: 'Tournoi illisible' });
    const next = { ...body.doc, id: t.id, version: t.version };
    if (!next.adminPin) next.adminPin = t.adminPin;
    const bad = checkDoc(next);
    if (bad) return send(res, 400, { error: bad });
    dedupePins(next);
    await extractMedia(next);
    // photos : l'organisation trie et retire, mais n'ajoute jamais d'adresse (elles viennent de l'envoi)
    fixSwiss(next); // ronde suisse commencée : ses affiches sont figées
    const ev = signupSweep(next); // « payé » coché sur une place bloquée : l'équipe est confirmée tout de suite
    next.mailLog = t.mailLog; // le journal des mails n'est écrit que par le serveur
    next.push = t.push; // les abonnements aux notifications aussi
    const ph = mergeAdminPhotos(t.photos, next.photos);
    if (t.photos || next.photos) next.photos = ph.photos;
    const saved = await save(next, changedChannels(t, next));
    if (ph.dropped.length) await dropPhotos({ storage, req }, ph.dropped);
    await notifyAfter(t, saved);
    if (ev.length) await mailAndLog(saved, mailsForEvents(saved, ev), req);
    return send(res, 200, ev.length ? (await load(t.id)) || saved : saved);
  }

  if (!action && method === 'DELETE') {
    if (!isAdmin(req, t)) return send(res, 401, { error: 'Code organisateur incorrect' });
    await storage.remove(t.id);
    broadcast({ type: 'deleted', id: t.id });
    return send(res, 200, { ok: true });
  }

  if (action === 'auth' && method === 'POST') {
    if (authBlocked(req) || rateLimited(req, 'auth', 10)) return send(res, 429, { error: 'Trop d’essais, patientez quelques minutes' });
    return isAdmin(req, t) ? send(res, 200, t) : send(res, 401, { error: 'Code organisateur incorrect' });
  }

  // Portail : connexion d'une équipe ou d'un bénévole par code PIN
  if (action === 'pin' && method === 'POST') {
    if (authBlocked(req) || rateLimited(req, 'pin', 20)) return send(res, 429, { error: 'Trop d’essais, patientez quelques minutes' });
    const b = await readBody(req, 2000);
    const pin = String(b.pin ?? '').trim();
    if (pinIs(pin, t.volunteerPin)) return send(res, 200, { role: 'volunteer' });
    const team = pin && t.teams.find((x) => pinIs(pin, x.pin));
    if (team) return send(res, 200, { role: 'team', teamId: team.id, name: team.name });
    authFailed(req, `b:${pin}`);
    return send(res, 401, { error: 'Code inconnu' });
  }

  // Message d'une équipe à l'organisation
  if (action === 'message' && method === 'POST') {
    if (rateLimited(req, 'message', 10)) return send(res, 429, { error: 'Trop de messages, patientez une minute' });
    const b = await readBody(req, 5000);
    const text = str(b.text, 500);
    if (!text) return send(res, 400, { error: 'Message vide' });
    t.messages ??= [];
    t.messages.push({ id: crypto.randomBytes(4).toString('hex'), from: str(b.from, 60) || 'Anonyme', text, at: new Date().toISOString(), read: false });
    t.messages = t.messages.slice(-200);
    if (!Array.isArray(t.messages)) t.messages = [];
    await save(t, 'admin');
    return send(res, 201, { ok: true });
  }

  // Animations : un spectateur écrit sur le mur des supporters, ou donne son pronostic
  if (action === 'fun' && method === 'POST') {
    if (!moduleOn(t, 'fun')) return send(res, 403, { error: 'Les animations ne sont pas activées pour ce tournoi' });
    const b = await readBody(req, 4000);
    const set = funSettings(t);
    t.fun ??= {};
    if (b.kind === 'cheer') {
      if (set.wall === false) return send(res, 403, { error: 'Le mur des supporters est fermé' });
      if (rateLimited(req, 'cheer', 6)) return send(res, 429, { error: 'Doucement ! Attendez une minute avant le prochain message' });
      const text = cleanText(b.text, TEXT_MAX), name = cleanText(b.name, NAME_MAX);
      if (!text) return send(res, 400, { error: 'Message vide' });
      if (hasLink(text) || hasLink(name)) return send(res, 400, { error: 'Pas de lien sur le mur, merci !' });
      const wall = (t.fun.wall = Array.isArray(t.fun.wall) ? t.fun.wall : []);
      const auto = isAdmin(req, t) || set.moderation === 'auto';
      if (!auto && wall.filter((m) => m.status === 'wait').length >= WALL_WAIT_MAX) return send(res, 429, { error: 'Beaucoup de messages attendent d’être lus : réessayez dans quelques minutes' });
      const team = t.teams.find((x) => x.id === b.team && x.status === 'confirmed');
      wall.push({ id: crypto.randomBytes(4).toString('hex'), name: name || 'Supporter', text, ...(team ? { team: team.id } : {}), at: new Date().toISOString(), status: auto ? 'ok' : 'wait' });
      t.fun.wall = wall.slice(-WALL_MAX);
      // en attente : seule l'organisation le voit, les grands écrans n'ont rien à recharger
      await save(t, auto ? 'fun' : 'admin');
      return send(res, 201, { ok: true, status: auto ? 'ok' : 'wait' });
    }
    if (b.kind === 'vote') {
      if (set.poll === false || !pollPossible(t)) return send(res, 403, { error: 'Pas de pronostic pour ce tournoi' });
      if (t.fun.poll?.closed) return send(res, 409, { error: 'Les pronostics sont fermés' });
      if (rateLimited(req, 'vote', 12)) return send(res, 429, { error: 'Trop de votes, patientez une minute' });
      const dev = str(b.device, 64);
      if (!/^[a-f0-9]{16,64}$/.test(dev)) return send(res, 400, { error: 'Téléphone non reconnu' });
      const team = t.teams.find((x) => x.id === b.team && x.status === 'confirmed');
      if (!team) return send(res, 400, { error: 'Équipe inconnue' });
      t.fun.poll ??= {};
      const votes = (t.fun.poll.votes = t.fun.poll.votes && typeof t.fun.poll.votes === 'object' ? t.fun.poll.votes : {});
      // l'empreinte seule est gardée : on ne peut pas retrouver le téléphone, mais il ne vote qu'une fois (il peut changer d'avis)
      const key = crypto.createHash('sha256').update(`${t.id}:${dev}`).digest('hex').slice(0, 20);
      if (!(key in votes) && Object.keys(votes).length >= 5000) return send(res, 429, { error: 'Trop de votes' });
      votes[key] = team.id;
      await save(t, 'fun');
      return send(res, 200, { ok: true });
    }
    return send(res, 400, { error: 'Action inconnue' });
  }

  // Notifications : un téléphone s'abonne (ou se désabonne) pour être prévenu avant les matchs de son équipe
  if (action === 'push' && method === 'POST') {
    if (rateLimited(req, 'push', 20)) return send(res, 429, { error: 'Trop de requêtes' });
    const b = await readBody(req, 4000);
    const sub = b.sub || {};
    if (!okSubscription(sub)) return send(res, 400, { error: 'Abonnement non reconnu par ce navigateur' });
    const id = subId(sub.endpoint);
    t.push = Array.isArray(t.push) ? t.push.filter((s) => s.id !== id) : [];
    if (b.op !== 'unsub') {
      if (!moduleOn(t, 'notif')) return send(res, 403, { error: 'Les notifications ne sont pas activées pour ce tournoi' });
      const team = t.teams.find((x) => x.id === b.teamId && x.status === 'confirmed');
      const player = (t.players || []).find((p) => p?.id === b.playerId);
      if (!team && !player) return send(res, 400, { error: 'Choisissez d’abord votre équipe' });
      if (t.push.length >= PUSH_MAX) return send(res, 429, { error: 'Trop de téléphones abonnés' });
      t.push.push({ id, endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, ...(team ? { teamId: team.id } : { playerId: player.id }), at: new Date().toISOString(), sent: [] });
    }
    await save(t, 'admin');
    return send(res, 200, { ok: true, on: b.op !== 'unsub' });
  }

  // Cagnotte : un participant déclare un don (validé ensuite par l'organisation)
  if (action === 'donation' && method === 'POST') {
    if (rateLimited(req, 'donation', 10)) return send(res, 429, { error: 'Trop de demandes, patientez une minute' });
    if (!t.charity?.enabled) return send(res, 403, { error: 'Pas de cagnotte pour ce tournoi' });
    const b = await readBody(req, 5000);
    const amount = Math.round((+b.amount || 0) * 100) / 100;
    if (!(amount > 0 && amount <= 10000)) return send(res, 400, { error: 'Montant invalide' });
    t.charity.donations ??= [];
    if (t.charity.donations.filter((d) => !d.validated).length >= 500) return send(res, 429, { error: 'Trop de dons en attente de validation : signalez-le à l’organisation' });
    t.charity.donations.push({ id: crypto.randomBytes(4).toString('hex'), name: str(b.name, 60) || 'Anonyme', anonymous: !!b.anonymous, amount, message: str(b.message, 140), method: ['online', 'cash', 'card', 'lydia'].includes(b.method) ? b.method : 'online', at: new Date().toISOString(), validated: false });
    await save(t, 'admin');
    return send(res, 201, { ok: true });
  }

  // Carte à points : consultation par son détenteur (lien secret de la carte virtuelle)
  if (action === 'card' && method === 'GET' && parts[3]) {
    if (rateLimited(req, 'cardview', 120)) return send(res, 429, { error: 'Trop de requêtes' });
    const c = findCard(t, parts[3]);
    if (authBlocked(req)) return send(res, 429, { error: 'Trop d’essais, patientez quelques minutes' });
    if (!c || !pinIs(url.searchParams.get('k'), c.key)) { authFailed(req, `c:${parts[3]}:${url.searchParams.get('k')}`); return send(res, 404, { error: 'Carte introuvable' }); }
    return send(res, 200, { code: c.code, name: c.name, balance: c.balance, ops: (c.ops || []).slice(-15).reverse() });
  }

  const barOk = (req2, b) => {
    if (isAdmin(req2, t)) return true;
    const pin = String(b.pin ?? '').trim();
    if (!pin || authBlocked(req2)) return false;
    if (pinIs(pin, t.volunteerPin) || pinIs(pin, t.buvettePin)) return true;
    authFailed(req2, `b:${pin}`);
    return false;
  };

  // Accueil sur tablette : pointage des arrivées (code organisateur, bénévole ou buvette).
  // Sans équipe : vérifie seulement le code (écran de connexion).
  if (action === 'checkin' && method === 'POST') {
    const b = await readBody(req, 2000);
    if (!barOk(req, b)) return send(res, 403, { error: 'Code incorrect' });
    if (b.teamId == null) return send(res, 200, { ok: true });
    const team = t.teams.find((x) => x.id === b.teamId && x.status === 'confirmed');
    if (!team) return send(res, 404, { error: 'Équipe introuvable' });
    const on = !!b.checkedIn;
    if (team.checkedIn !== on) {
      team.forceIn = on;
      team.checkedIn = on;
      if (on) { team.late = false; team.arrivedAt = new Date().toISOString(); } else team.present = [];
      t = await save(t);
    }
    return send(res, 200, { ok: true, checkedIn: on, version: t.version });
  }

  // Buvette : total encaissé et historique des opérations (code buvette, bénévole ou organisateur)
  if (action === 'barlog' && method === 'POST') {
    const b = await readBody(req, 2000);
    if (!barOk(req, b)) return send(res, 403, { error: 'Code buvette incorrect' });
    return send(res, 200, { ...barLog(t), version: t.version });
  }

  // Carte à points côté buvette : vendre / recharger, consulter, créer des cartes à imprimer
  if (action === 'card' && method === 'POST') {
    const b = await readBody(req, 10000);
    if (!barOk(req, b)) return send(res, 403, { error: 'Code buvette incorrect' });
    try {
      if (b.op === 'issue') { const c = issueCard(t, { code: b.code, price: b.price, points: b.points, method: b.method, name: str(b.name, 40), sid: str(b.sid, 40), at: isoAt(b.at), by: str(b.by, 40) }); await save(t, 'bar'); return send(res, 201, { code: c.code, key: c.key, name: c.name, balance: c.balance }); }
      if (b.op === 'lookup') { const c = findCard(t, b.code); return c ? send(res, 200, { code: c.code, key: c.key, name: c.name, balance: c.balance }) : send(res, 404, { error: 'Carte inconnue : vérifiez le code' }); }
      if (b.op === 'blank') { if (!isAdmin(req, t)) return send(res, 403, { error: 'Réservé à l’organisation' }); blankCards(t, Math.min(200, +b.n || 30)); await save(t, 'bar'); return send(res, 201, { ok: true }); }
    } catch (e) { return send(res, e.code || 400, { error: e.message }); }
    return send(res, 400, { error: 'Opération inconnue' });
  }

  // Buvette : enregistrement d'une vente (code organisateur, bénévole ou buvette). Idempotent via sid.
  if (action === 'sale' && method === 'POST') {
    const b = await readBody(req, 20000);
    if (!barOk(req, b)) return send(res, 403, { error: 'Code buvette incorrect' });
    if (b.fix) {
      try { changeSaleMethod(t, str(b.fix, 40), str(b.method, 12), str(b.by, 40)); } catch (e) { return send(res, e.code || 400, { error: e.message }); }
      await save(t, 'bar'); return send(res, 200, { ok: true });
    }
    if (b.method === 'points') {
      try {
        const r = cardSale(t, { code: b.card, items: b.items, sid: str(b.sid, 40), at: isoAt(b.at), by: str(b.by, 40) });
        if (!r.duplicate) await save(t, 'bar');
        return send(res, 201, { ok: true, pts: r.pts, balance: r.card.balance, name: r.card.name, code: r.card.code });
      } catch (e) { return send(res, e.code || 400, { error: e.message, balance: e.balance }); }
    }
    t.sales ??= [];
    if (b.cancel) { cancelSale(t, b.cancel); await save(t, 'bar'); return send(res, 200, { ok: true }); }
    const sid = str(b.sid, 40) || crypto.randomBytes(6).toString('hex');
    if (t.sales.some((x) => x.id === sid)) return send(res, 200, { ok: true, duplicate: true });
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 50).map((it) => {
      // montant libre (article hors carte, encaissement à l'accueil) : prix saisi à la main
      if (it?.pid === 'libre') { const price = Math.round((+it.price || 0) * 100) / 100; return price > 0 && price <= 2000 ? { pid: 'libre', name: str(it.name, 60) || 'Montant libre', qty: 1, price } : null; }
      const l = saleLine(t, it, isoAt(b.at));
      if (l) delete l.pts;
      return l;
    }).filter(Boolean);
    if (!items.length) return send(res, 400, { error: 'Panier vide' });
    // un article n'est plus à la carte (supprimé, formule modifiée pendant une coupure) : on refuse plutôt
    // que d'enregistrer un total plus faible que ce qui a été encaissé
    if (items.length !== Math.min(50, b.items.length)) return send(res, 422, { error: 'Un article de cette vente n’est plus à la carte : vente non enregistrée' });
    const total = Math.round(items.reduce((a, i) => a + i.qty * i.price, 0) * 100) / 100;
    t.sales.push({ id: sid, at: isoAt(b.at), items, total, method: ['cash', 'card', 'lydia', 'check', 'free'].includes(b.method) ? b.method : 'cash', by: str(b.by, 40) });
    await save(t, 'bar');
    return send(res, 201, { ok: true, total });
  }

  // Feuille de match : saisie des scores par les joueurs (jeton de match ou de terrain)
  // Mails : aperçu, envoi d'essai, envoi des rappels dus (organisation)
  if (action === 'mail' && method === 'POST') {
    if (!isAdmin(req, t)) return send(res, 401, { error: 'Code organisateur incorrect' });
    if (rateLimited(req, 'mail', 20)) return send(res, 429, { error: 'Trop de requêtes' });
    const b = await readBody(req, 4000);
    const kind = MAIL_KINDS[b.kind] ? b.kind : 'registered';
    const sample = t.teams.find((x) => x.id === b.team) || t.teams.find((x) => x.status === 'hold') || t.teams.find((x) => x.status === 'confirmed')
      || { id: 'exemple', name: 'Les Exemples', captain: 'Camille', ref: 'EXE-0000', key: 'exemple', pin: '1234', status: 'confirmed', payment: 'unpaid', players: ['Camille', 'Léo', 'Inès', 'Tom'] };
    const sx = { ...sample, status: b.status || sample.status, ...(b.status === 'hold' ? { holdUntil: new Date(Date.now() + 48 * 3600000).toISOString() } : {}) };
    if (b.op === 'preview') return send(res, 200, renderMail(t, sx, kind, appBase(req, t)) || {});
    if (b.op === 'test') {
      if (!okEmail(b.to)) return send(res, 400, { error: 'Adresse mail invalide' });
      const m = mailer();
      if (!m) return send(res, 400, { error: 'Aucun service d’envoi configuré (voir ci-dessous)' });
      const msg = renderMail(t, { ...sx, email: b.to }, kind, appBase(req, t));
      try { await m.send({ to: String(b.to).trim(), ...msg, subject: `[Essai] ${msg.subject}` }); } catch (e) { return send(res, 502, { error: `Envoi refusé : ${e.message}` }); }
      return send(res, 200, { ok: true });
    }
    if (b.op === 'run') return send(res, 200, { ok: true, run: await dailyRun(t.id, req) });
    return send(res, 400, { error: 'Action inconnue' });
  }

  // Inscriptions avancées : page de suivi d'une équipe (lien secret envoyé à l'inscription)
  if (action === 'signup' && parts[3] && (method === 'GET' || method === 'POST')) {
    if (authBlocked(req) || rateLimited(req, 'signup', 60)) return send(res, 429, { error: 'Trop de requêtes, patientez quelques minutes' });
    const b = method === 'POST' ? await readBody(req, 2000) : {};
    const k = method === 'POST' ? b.k : url.searchParams.get('k');
    const x = t.teams.find((y) => y.ref === parts[3]);
    if (!x || !x.key || !pinIs(k, x.key)) { authFailed(req, `s:${parts[3]}:${k}`); return send(res, 404, { error: 'Inscription introuvable' }); }
    if (method === 'POST') {
      if (b.op !== 'withdraw') return send(res, 400, { error: 'Action inconnue' });
      if (['withdrawn', 'expired'].includes(x.status)) return send(res, 409, { error: 'Cette inscription est déjà annulée' });
      if ((t.matches || []).some((m) => m.status === 'live' || m.status === 'done')) return send(res, 409, { error: 'Le tournoi a commencé : prévenez l’organisation' });
      x.status = 'withdrawn'; x.withdrawnAt = new Date().toISOString(); delete x.holdUntil;
      const ev = signupSweep(t); // la place libérée part tout de suite à la liste d'attente
      await save(t, 'core');
      await mailAndLog(t, mailsForEvents(t, ev), req);
    }
    return send(res, 200, teamStatus(t, x));
  }

  // Mur photo : l'album complet (photos validées), pour la page « Partage ta photo » et l'export
  if (action === 'photos' && method === 'GET') {
    if (!moduleOn(t, 'photos')) return send(res, 404, { error: 'Pas de mur photo pour ce tournoi' });
    return send(res, 200, { photos: publicPhotos(t, PHOTO_MAX), albumUrl: photoSettings(t).albumUrl || '' });
  }

  // Mur photo : envoi par n'importe quel spectateur (QR), ou modération (organisateur ou bénévole)
  if (action === 'photo' && method === 'POST') {
    if (!moduleOn(t, 'photos')) return send(res, 403, { error: 'Le mur photo n’est pas activé pour ce tournoi' });
    const b = await readBody(req, 2_200_000);
    const pin = String(b.pin ?? '').trim();
    const staff = isAdmin(req, t) || (!!pin && !authBlocked(req) && pinIs(pin, t.volunteerPin));
    t.photos = Array.isArray(t.photos) ? t.photos : [];
    if (b.op) {
      if (!staff) { if (pin) authFailed(req, `b:${pin}`); return send(res, 403, { error: 'Code incorrect' }); }
      if (rateLimited(req, 'photomod', 240)) return send(res, 429, { error: 'Trop de requêtes' });
      const ids = new Set([].concat(b.id).map((x) => str(x, 20)));
      const hit = t.photos.filter((p) => ids.has(p.id));
      if (!hit.length) return send(res, 404, { error: 'Photo introuvable' });
      // une photo en attente qui est refusée ne change rien pour le public : les grands écrans ne rechargent pas
      const public_ = b.op === 'ok' || hit.some((p) => p.status === 'ok');
      let dropped = [];
      if (b.op === 'ok' || b.op === 'wait') { for (const p of hit) p.status = b.op; }
      else if (b.op === 'del') { dropped = hit.map((p) => p.url); t.photos = t.photos.filter((p) => !ids.has(p.id)); }
      else return send(res, 400, { error: 'Action inconnue' });
      await save(t, public_ ? 'photos' : 'admin');
      if (dropped.length) await dropPhotos({ storage, req }, dropped);
      return send(res, 200, { ok: true });
    }
    if (rateLimited(req, 'photo', staff ? 60 : 8)) return send(res, 429, { error: 'Doucement ! Attendez une minute avant d’envoyer d’autres photos' });
    if (t.photos.length >= PHOTO_MAX) return send(res, 409, { error: 'L’album est plein' });
    const auto = staff || photoSettings(t).moderation === 'auto';
    if (!auto && t.photos.filter((p) => p.status === 'wait').length >= PHOTO_WAIT_MAX) return send(res, 429, { error: 'Beaucoup de photos attendent d’être validées : réessayez dans quelques minutes' });
    const img = readImage(b.image);
    // requête rejouée après un conflit d'écriture : la photo est déjà rangée, on ne la renvoie pas
    req._photoUrl ??= await putPhoto({ storage, hosted: IS_VERCEL, req }, t.id, img);
    const team = t.teams.find((x) => x.id === b.team);
    const photo = {
      id: crypto.randomBytes(5).toString('hex'), url: req._photoUrl,
      w: Math.max(1, Math.min(4000, Math.round(+b.w || 0))) || undefined, h: Math.max(1, Math.min(4000, Math.round(+b.h || 0))) || undefined,
      by: str(b.by, 40), caption: str(b.caption, 80), ...(team ? { team: team.id } : {}), at: new Date().toISOString(), status: auto ? 'ok' : 'wait',
    };
    t.photos.push(photo);
    // en attente : seule l'organisation la voit, les grands écrans n'ont rien à recharger
    await save(t, auto ? 'photos' : 'admin');
    return send(res, 201, { ok: true, id: photo.id, status: photo.status });
  }

  // Buvette animée : lancer ou arrêter une happy hour / une vente flash (code buvette, bénévole ou organisateur)
  if (action === 'promo' && method === 'POST') {
    if (rateLimited(req, 'promo', 30)) return send(res, 429, { error: 'Trop de requêtes' });
    const b = await readBody(req, 4000);
    if (!barOk(req, b)) return send(res, 403, { error: 'Code buvette incorrect' });
    if (!moduleOn(t, 'animbar')) return send(res, 403, { error: 'La buvette animée n’est pas activée pour ce tournoi' });
    t.promo ??= {};
    const now = Date.now();
    // les offres terminées depuis plus d'une heure sont oubliées (le détail des ventes, lui, garde leur trace)
    t.promo.offers = (t.promo.offers || []).filter((o) => new Date(o.until).getTime() > now - 3600000).slice(-20);
    if (b.op === 'stop') {
      const o = t.promo.offers.find((x) => x.id === str(b.id, 20));
      if (!o) return send(res, 404, { error: 'Offre introuvable' });
      o.until = new Date(Math.min(new Date(o.until).getTime(), now)).toISOString();
      await save(t, 'promo'); return send(res, 200, { ok: true });
    }
    const o = b.offer || {};
    const kind = o.kind === 'flash' ? 'flash' : 'happy';
    const minutes = Math.max(1, Math.min(180, Math.round(+o.minutes || 0)));
    const offer = { id: crypto.randomBytes(4).toString('hex'), kind, label: str(o.label, 40), from: new Date(now).toISOString(), until: new Date(now + minutes * 60000).toISOString(), by: str(b.by, 40) };
    if (kind === 'flash') {
      const p = (t.buvette || []).find((x) => x.id === o.pid && x.active !== false);
      if (!p) return send(res, 400, { error: 'Produit introuvable' });
      const price = Math.round((+o.price || 0) * 100) / 100;
      if (!(price >= 0 && price < (+p.price || 0))) return send(res, 400, { error: 'Le prix flash doit être plus bas que le prix normal' });
      Object.assign(offer, { pid: p.id, price, ...(+o.qty > 0 ? { qty: Math.min(500, Math.round(+o.qty)) } : {}), detail: `${p.name} à ${String(price).replace('.', ',')} €${+o.qty > 0 ? ` · ${Math.min(500, Math.round(+o.qty))} seulement` : ''}` });
    } else {
      const pct = Math.max(0, Math.min(90, Math.round(+o.pct || 0))), off = Math.max(0, Math.min(20, Math.round((+o.off || 0) * 100) / 100));
      if (!pct && !off) return send(res, 400, { error: 'Indiquez une remise' });
      const known = new Set((t.buvette || []).map((x) => x.category || 'Autre'));
      const cats = (Array.isArray(o.cats) ? o.cats : []).map((c) => str(c, 30)).filter((c) => known.has(c)).slice(0, 10);
      Object.assign(offer, { pct, off, cats, detail: `${pct ? `−${pct} %` : `−${String(off).replace('.', ',')} €`} ${cats.length ? `sur ${cats.join(', ').toLowerCase()}` : 'sur toute la carte'}` });
    }
    t.promo.offers.push(offer);
    await save(t, 'promo');
    return send(res, 201, { ok: true, offer });
  }

  if (action === 'score' && method === 'POST') {
    if (rateLimited(req, 'score', 240)) return send(res, 429, { error: 'Trop de requêtes' });
    const b = await readBody(req, 50_000);
    const m = t.matches.find((x) => x.id === b.matchId);
    if (!m) return send(res, 404, { error: 'Match introuvable' });
    const court = t.courts.find((c) => c.id === m.courtId);
    const blocked = authBlocked(req);
    const pin = b.pin != null && !blocked ? String(b.pin).trim() : '';
    const token = b.token != null && !blocked ? String(b.token) : '';
    const team = pin && t.teams.find((x) => pinIs(pin, x.pin));
    // Équipes du match calculées ici (phase finale : vainqueurs des matchs précédents), jamais prises de la requête
    const inMatch = (id) => {
      if ([m.referee, m.teamA, m.teamB].includes(id)) return true;
      if (m.phase === 'pool') return false;
      try { const r = resolveMatches(t).resolved[m.id] || {}; return [r.a, r.b, r.referee].includes(id); } catch { return false; }
    };
    const tokenOk = token && (pinIs(token, m.token) || pinIs(token, court?.token));
    const volunteer = pinIs(pin, t.volunteerPin);
    const ok = isAdmin(req, t) || tokenOk || volunteer || t.openScoring === true || (team && inMatch(team.id));
    if (token && !tokenOk) authFailed(req, `k:${token}`);
    if (pin && !team && !volunteer) authFailed(req, `b:${pin}`);
    if (!ok) return send(res, blocked ? 429 : 403, { error: blocked ? 'Trop d’essais, patientez quelques minutes' : 'Lien de feuille de match invalide' });
    if (m.status === 'cancelled') return send(res, 409, { error: 'Le tournoi a été arrêté : ce match est annulé.' });
    if (m.phase === 'swiss' && !(m.teamA && m.teamB)) {
      const r = resolveMatches(t).resolved[m.id] || {};
      if (!r.a || !r.b) return send(res, 409, { error: 'Les affiches de cette ronde ne sont pas encore connues : la ronde précédente n’est pas terminée.' });
    }
    if (m.status === 'done' && m.validated && !isAdmin(req, t)) return send(res, 409, { error: 'Score déjà validé par l’organisation' });
    // Envoi rejoué (réseau coupé pendant la réponse) : déjà pris en compte, on ne compte pas deux fois
    const op = str(b.op, 40);
    if (op && (m.ops || []).includes(op)) return send(res, 200, { ok: true, duplicate: true, match: { ...m, token: undefined, ops: undefined }, version: t.version });
    if (Array.isArray(b.sets)) m.sets = Array.isArray(b.base) ? mergeSets(cleanSets(m.sets), cleanSets(b.base), cleanSets(b.sets)) : cleanSets(b.sets);
    if (op) m.ops = [...(m.ops || []), op].slice(-20);
    const before = { matches: [{ id: m.id, status: m.status }] };
    if (['live', 'done', 'scheduled'].includes(b.status)) m.status = b.status;
    if (b.status === 'live' && !m.startedAt) m.startedAt = new Date().toISOString();
    if (b.status === 'done') { m.finishedAt = new Date().toISOString(); m.validated = !t.scoreValidation || isAdmin(req, t); }
    if ('tieWinner' in b) m.tieWinner = ['A', 'B'].includes(b.tieWinner) ? b.tieWinner : null;
    if ('timer' in b && (isAdmin(req, t) || t.timerControl === 'players')) m.timer = b.timer && typeof b.timer === 'object' ? { running: !!b.timer.running, elapsed: Math.max(0, Math.min(864e5, +b.timer.elapsed || 0)), since: Math.max(0, Math.min(Date.now() + 864e5, +b.timer.since || 0)) } : null;
    if (b.submittedBy) m.submittedBy = str(b.submittedBy, 80);
    if (b.signatures) m.signatures = { A: str(b.signatures.A, 60), B: str(b.signatures.B, 60) };
    if (b.comment != null) m.comment = str(b.comment, 300);
    fixSwiss(t);
    await save(t);
    if (before.matches[0].status !== m.status) await notifyAfter(before, t);
    return send(res, 200, { ok: true, match: { ...m, token: undefined, ops: undefined }, version: t.version });
  }

  // Inscription en ligne
  if (action === 'register' && method === 'POST') {
    if (rateLimited(req, 'register', 10)) return send(res, 429, { error: 'Trop d’inscriptions depuis cet appareil, réessayez plus tard' });
    const r = t.registration || {};
    if (!r.open || t.archived) return send(res, 403, { error: 'Les inscriptions sont fermées' });
    if (r.deadline && new Date(r.deadline + 'T23:59:59') < new Date()) return send(res, 403, { error: 'La date limite d’inscription est passée' });
    const b = await readBody(req, 20_000);
    if (b.kind === 'player') {
      const pname = str(b.name, 60);
      if (!pname) return send(res, 400, { error: 'Indiquez votre nom' });
      t.players ??= [];
      if (t.players.length >= 1500) return send(res, 403, { error: 'Le nombre maximal d’inscrits est atteint' });
      if (t.players.some((p) => String(p?.name || '').toLowerCase() === pname.toLowerCase())) return send(res, 409, { error: 'Vous êtes déjà inscrit(e)' });
      t.players.push({ id: crypto.randomBytes(4).toString('hex'), name: pname, level: Math.min(4, Math.max(1, +b.level || 2)), gender: ['F', 'H'].includes(b.gender) ? b.gender : '', contact: str(b.contact, 120), present: false, paid: false, source: 'online', createdAt: new Date().toISOString() });
      // équipes provisoires : la nouvelle inscription rejoint l'équipe qui en a besoin, les autres ne bougent pas
      if (t.entry === 'players' && !t.matches.some((m) => m.status === 'done' || m.status === 'live')) {
        try { t.draft = syncDraft(t).stored; } catch (e) { console.error('[draft]', e.message); }
      }
      await save(t);
      return send(res, 201, { ok: true });
    }
    const name = str(b.name, 40);
    if (!name) return send(res, 400, { error: 'Indiquez un nom d’équipe' });
    if (t.teams.some((x) => String(x.name || '').toLowerCase() === name.toLowerCase())) return send(res, 409, { error: 'Ce nom d’équipe est déjà pris' });
    if (t.teams.length >= 1000) return send(res, 403, { error: 'Le nombre maximal d’équipes est atteint' });
    const team = {
      id: crypto.randomBytes(4).toString('hex'), name,
      captain: str(b.captain, 60), email: str(b.email, 120), phone: str(b.phone, 30),
      players: (Array.isArray(b.players) ? b.players : []).map((p) => str(p, 60)).filter(Boolean).slice(0, 20),
      comment: str(b.comment, 300),
      payment: (r.fee || 0) > 0 || (r.barCard?.enabled && b.barOption) ? 'unpaid' : 'free',
      barOption: !!(t.registration?.barCard?.enabled && b.barOption),
      checkedIn: false, source: 'online', level: Math.min(3, Math.max(1, +b.level || 2)), pin: freshPin(t), createdAt: new Date().toISOString(),
      ref: `${t.id.slice(0, 3).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      key: crypto.randomBytes(6).toString('hex'), // lien secret de la page de suivi de l'inscription
    };
    const ev = signupSweep(t);
    Object.assign(team, entryStatus(t, team));
    t.teams.push(team);
    if (/^https:\/\//.test(appBase(req, t))) t.publicBase = appBase(req, t); // liens des rappels envoyés plus tard
    await save(t);
    await mailAndLog(t, mailsForEvents(t, [...ev, { team: team.id, kind: 'registered' }]), req);
    return send(res, 201, { ok: true, team: { id: team.id, name: team.name, status: team.status, ref: team.ref, key: team.key, payment: team.payment, pin: team.status === 'waitlist' ? undefined : team.pin, players: team.players, barOption: team.barOption, holdUntil: team.holdUntil, ...(team.status === 'waitlist' ? teamStatus(t, team) : {}) } });
  }

  return send(res, 404, { error: 'Introuvable' });
}

// ------------------------------------------------------------------ fichiers statiques
const origin = (req) => publicUrl || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}`;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function serveStatic(req, res, url) {
  let p;
  try { p = decodeURIComponent(url.pathname); } catch { return send(res, 400, 'Adresse invalide'); }
  if (p.includes('\0')) return send(res, 400, 'Adresse invalide');
  // Page promo partageable : /p/<id> → index.html avec balises Open Graph
  const promo = p.match(/^\/p\/([a-z0-9_-]+)\/?$/i);
  if (promo || p === '/' || !path.extname(p)) {
    let html;
    try { html = await fsp.readFile(path.join(PUBLIC, 'index.html'), 'utf8'); }
    catch (e) {
      // Sur Vercel, la page est servie par le CDN : la fonction la récupère à la même adresse
      if (!IS_VERCEL) throw e;
      // l'adresse vient de Vercel lui-même (jamais d'un en-tête choisi par le visiteur)
      const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || req.headers.host;
      const r = await fetch(`https://${host}/index.html`, { signal: AbortSignal.timeout(5000) });
      if (!r.ok) throw new Error(`Page introuvable (${r.status})`);
      html = await r.text();
    }
    if (promo) {
      const t = await load(promo[1]);
      if (t) {
        const date = t.date ? new Date(t.date + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
        const desc = `${date}${t.venue ? ' · ' + t.venue : ''} — ${t.tagline || t.description || 'Inscrivez votre équipe !'}`;
        const og = `<title>${esc(t.name)}</title>
<meta property="og:title" content="${esc(t.name)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="website"><meta property="og:url" content="${esc(`${origin(req)}${p}`)}">
<meta property="og:image" content="${esc(`${origin(req)}/icons/og.png`)}">
<meta name="twitter:card" content="summary_large_image"><meta name="description" content="${esc(desc)}">`;
        html = html.replace(/<title>.*?<\/title>/, () => og); // fonction : un « $ » dans le nom ne doit rien remplacer
      }
      html = html.replace('<head>', '<head>\n<base href="/">');
    }
    return send(res, 200, html, { 'content-type': MIME['.html'], 'cache-control': 'no-cache', 'content-security-policy': CSP });
  }
  const full = path.normalize(path.join(PUBLIC, p));
  if (!full.startsWith(PUBLIC + path.sep)) return send(res, 403, 'Interdit');
  let st;
  try { st = await fsp.stat(full); if (!st.isFile()) throw new Error(); } catch { return send(res, 404, 'Introuvable'); }
  const ext = path.extname(full);
  const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  const head = secure(res, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': ext === '.woff2' || ext === '.mp3' ? 'public, max-age=31536000, immutable' : 'no-cache', etag });
  if (ext === '.html') head['content-security-policy'] = CSP;
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, head); return res.end(); }
  const text = /^(text|application\/(json|manifest)|image\/svg)/.test(head['content-type']);
  if (text && res.gzipOk && st.size > 1024) {
    const key = `${full}|${etag}`;
    let gz = gzCache.get(key);
    if (!gz) { gz = zlib.gzipSync(await fsp.readFile(full), { level: 9 }); gzCache.set(key, gz); }
    res.writeHead(200, { ...head, 'content-encoding': 'gzip', vary: 'accept-encoding', 'content-length': gz.length });
    return res.end(gz);
  }
  res.writeHead(200, { ...head, 'content-length': st.size });
  fs.createReadStream(full).on('error', () => res.destroy()).pipe(res);
}
const gzCache = new Map();

/** Point d'entrée commun : serveur Node (ordinateur) et fonction Vercel. */
export async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  // Identifiant de requête : repris de Vercel ou du relais s'il existe, renvoyé au client et écrit dans le journal
  const rid = String(req.headers['x-request-id'] || req.headers['x-vercel-id'] || crypto.randomBytes(6).toString('hex')).slice(0, 80);
  res.setHeader('x-request-id', rid);
  const t0 = Date.now();
  if (url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/events')) {
    res.on('finish', () => {
      const ms = Date.now() - t0, s = res.statusCode;
      if (!LOG_ALL && s < 500 && s !== 429 && ms < 1000) return;
      // jamais la requête complète : le lien d'une carte porte sa clé secrète (?k=…)
      const p = url.pathname.split('/');
      logEvent('request', { rid, method: req.method, route: p.slice(0, 5).join('/'), status: s, ms, tid: p[2] === 't' ? p[3] : undefined });
    });
  }
  res.gzipOk = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  res.https = IS_VERCEL || (TRUST_PROXY && String(req.headers['x-forwarded-proto'] || '').startsWith('https')) || /^https:/.test(publicUrl) && !isLoopback(req.socket?.remoteAddress);
  // Vercel peut transmettre l'adresse réécrite (/api/index?path=… ou ?id=…) : on retrouve l'adresse d'origine
  if (url.pathname === '/api/index' || url.pathname === '/api/index.js') {
    const p = url.searchParams.get('path'), id = url.searchParams.get('id');
    url.searchParams.delete('path'); url.searchParams.delete('id');
    url.pathname = p != null ? `/api/${p}` : id != null ? `/p/${id}` : '/api/';
  }
  try {
    if (url.pathname.startsWith('/api/')) {
      for (let attempt = 0; ; attempt++) {
        try { return await api(req, res, url); }
        catch (e) { if (!(e instanceof Conflict) || attempt >= 6) throw e; await new Promise((r) => setTimeout(r, 20 + Math.random() * 60)); }
      }
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Méthode non autorisée');
    return await serveStatic(req, res, url);
  } catch (e) {
    if (e instanceof Conflict) return send(res, 503, { error: 'Serveur très sollicité, réessayez' });
    // Erreurs prévues (code HTTP) : message clair ; imprévues : détail dans le journal du serveur seulement
    const known = Number.isInteger(e?.code) && e.code >= 400 && e.code < 600;
    if (!known) console.error(`  ⚠️  ${req.method} ${url.pathname} : ${e?.stack || e}`);
    if (!res.headersSent) send(res, known ? e.code : 500, { error: known ? e.message : 'Erreur du serveur, réessayez' });
    else res.destroy();
  }
}

// ------------------------------------------------------------------ tenue sur la durée (ordinateur du gymnase)
if (!IS_VERCEL) {
  // Une erreur imprévue ne doit jamais arrêter le serveur en pleine soirée : on la note et on continue
  process.on('uncaughtException', (e) => console.error(`  ⚠️  Erreur inattendue (le serveur continue) : ${e?.stack || e}`));
  process.on('unhandledRejection', (e) => console.error(`  ⚠️  Erreur inattendue (le serveur continue) : ${e?.stack || e}`));
}

/**
 * Sauvegardes automatiques (stockage fichiers) : toutes les 2 minutes, une copie de chaque tournoi modifié
 * dans data/sauvegardes/<tournoi>/ (les 60 dernières sont gardées, soit 2 heures au moins).
 */
const BACKUP_DIR = path.join(DATA, 'sauvegardes');
const backedUp = new Map();
async function backupAll() {
  if (storage.kind !== 'file') return;
  for (const t of await storage.list()) {
    if (backedUp.get(t.id) === t.version) continue;
    const dir = path.join(BACKUP_DIR, t.id.replace(/[^a-z0-9_-]/gi, ''));
    await fsp.mkdir(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    await fsp.writeFile(path.join(dir, `${stamp}-v${t.version}.json`), JSON.stringify(t));
    backedUp.set(t.id, t.version);
    const files = (await fsp.readdir(dir)).filter((f) => f.endsWith('.json')).sort();
    for (const f of files.slice(0, -60)) await fsp.rm(path.join(dir, f), { force: true });
  }
}

/** Le Mac ne se met pas en veille tant que le serveur tourne (écran compris, pour le grand écran). */
function keepAwake() {
  if (process.platform !== 'darwin' || process.env.NO_CAFFEINATE) return;
  try {
    const c = spawn('caffeinate', ['-dimsu', '-w', String(process.pid)], { stdio: 'ignore' });
    c.on('error', () => {});
    c.unref();
    console.log('  ☕ Mise en veille du Mac désactivée tant que le serveur tourne.');
  } catch { /* facultatif */ }
}

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  console.log('\n  ⏹  Arrêt : enregistrement des données…');
  try { await storage.flush?.(); await backupAll(); } catch (e) { console.error(e); }
  for (const c of children) { try { c.kill(); } catch { /* */ } }
  process.exit(0);
}
const children = new Set();

if (!IS_VERCEL) http.createServer(handle).listen(PORT, HOST, () => {
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  keepAwake();
  setInterval(() => backupAll().catch((e) => console.error('  ⚠️  Sauvegarde impossible :', e.message)), 120000).unref();
  // places bloquées échues et rappels par mail (sur Vercel : tâche programmée chaque matin, voir vercel.json)
  setInterval(() => dailyRun().catch((e) => console.error('  ⚠️  Tâche des inscriptions :', e.message)), 30 * 60000).unref();
  const ips = lanIps();
  console.log('\n  🏐  Rotation : serveur prêt\n');
  console.log(`  Sur cet ordinateur : http://localhost:${PORT}`);
  for (const ip of ips) console.log(`  Même Wi-Fi ou même partage de connexion seulement : http://${ip}:${PORT}`);
  if (!TUNNEL && !publicUrl) console.log(`\n  ℹ️  Les téléphones en 4G ne peuvent PAS joindre ces adresses. Pour eux, lancez avec Tailscale ou Cloudflare\n     (double-clic sur lancer-tournoi.command, ou « npm run en-ligne:tailscale » / « npm run en-ligne »).`);
  if (publicUrl) console.log(`\n  🌍 Adresse publique : ${publicUrl}`);
  if (TUNNEL) startTunnel();
  if (ADMIN_KEY) console.log(`\n  🔑 Clé organisateur (pour créer un tournoi depuis un autre appareil) : ${ADMIN_KEY}`);
  console.log(`\n  Données : ${storage.kind === 'redis' ? 'base Redis (Upstash)' : DATA}`);
  if (storage.kind === 'file') console.log(`  Sauvegardes automatiques (toutes les 2 min) : ${BACKUP_DIR}`);
  console.log('\n  Laissez cette fenêtre ouverte pendant tout le tournoi. Ctrl+C pour arrêter.\n');
}).on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`\n  ⚠️  Le port ${PORT} est déjà utilisé : le serveur tourne sans doute déjà dans une autre fenêtre.\n`);
  else console.error(e);
  process.exit(1);
});

/**
 * Tunnel Cloudflare : rend le serveur accessible depuis Internet (4G des joueurs) sans configurer de box.
 * - sans compte : adresse https://xxxx.trycloudflare.com, nouvelle à chaque lancement ;
 * - avec TUNNEL_TOKEN (tunnel nommé) et PUBLIC_URL : adresse fixe, QR codes imprimables à l'avance.
 */
function startTunnel() {
  if (TAILSCALE) return startTailscale();
  return startCloudflare();
}

/** Adresse publique connue : on l'annonce clairement (c'est celle des téléphones en 4G). */
function announcePublic(fixed) {
  console.log(`\n  ✅ ADRESSE POUR TOUS LES TÉLÉPHONES (4G comprise) : ${publicUrl}
     Testez-la depuis un téléphone en 4G, Wi-Fi coupé. Les QR codes l'utilisent${fixed ? ' : vous pouvez les imprimer à l\'avance' : ' (elle change à chaque lancement : imprimez les QR après le démarrage)'}.
     Sur ce Mac, ouvrez plutôt http://localhost:${PORT} (admin, grand écran) : ça continue même si Internet coupe.\n`);
}

function startCloudflare() {
  const bin = process.env.CLOUDFLARED || findBin('cloudflared', CLOUDFLARED_PLACES) || 'cloudflared';
  const args = process.env.TUNNEL_TOKEN
    ? ['tunnel', '--no-autoupdate', 'run', '--token', process.env.TUNNEL_TOKEN]
    : ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`];
  console.log('  ⏳ Ouverture du tunnel Cloudflare…');
  let child;
  try { child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] }); } catch { return tunnelMissing(); }
  children.add(child);
  let missing = false;
  child.on('error', () => { missing = true; tunnelMissing(); });
  const onData = (buf) => {
    const m = String(buf).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (m && !process.env.PUBLIC_URL && publicUrl !== m[0]) {
      publicUrl = m[0];
      announcePublic(false);
      broadcast({ type: 'net' });
    }
    if (/Registered tunnel connection/i.test(String(buf)) && process.env.TUNNEL_TOKEN) console.log(`  🌍 Tunnel connecté : ${publicUrl || '(définissez PUBLIC_URL)'}`);
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('exit', (code) => {
    children.delete(child);
    if (stopping || missing) return;
    // Coupure Internet, mise en veille… : on relance le tunnel tout seul
    console.log(`  ⚠️  Le tunnel s'est arrêté (code ${code}). Nouvel essai dans 5 secondes…${process.env.TUNNEL_TOKEN ? '' : ' (adresse rapide : elle va changer, préférez Tailscale pour des QR fixes)'}`);
    setTimeout(startCloudflare, 5000);
  });
}

/**
 * Tailscale Funnel : adresse publique https fixe (https://ordinateur.nom-du-tailnet.ts.net),
 * donc des QR codes imprimables à l'avance. Il faut avoir activé Funnel une fois dans la console Tailscale.
 */
/** Trouve un programme : dans le PATH, ou aux emplacements habituels sur Mac (application, Homebrew). */
function findBin(name, extra = []) {
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (dir && fs.existsSync(path.join(dir, name))) return path.join(dir, name);
  }
  return extra.find((f) => fs.existsSync(f)) || null;
}
const TAILSCALE_PLACES = ['/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/opt/homebrew/bin/tailscale', '/usr/local/bin/tailscale'];
const CLOUDFLARED_PLACES = ['/opt/homebrew/bin/cloudflared', '/usr/local/bin/cloudflared'];

let tsFails = 0;
function startTailscale() {
  const bin = process.env.TAILSCALE || findBin('tailscale', TAILSCALE_PLACES);
  if (!bin) {
    // Pas de Tailscale : si cloudflared est installé, on bascule dessus plutôt que de rester injoignable
    if (findBin('cloudflared', CLOUDFLARED_PLACES)) { console.log('  ⚠️  Tailscale introuvable : bascule sur le tunnel Cloudflare.'); return startCloudflare(); }
    return tailscaleMissing();
  }
  console.log('  ⏳ Ouverture de Tailscale Funnel…');
  const startedAt = Date.now();
  const said = []; // ce que Tailscale a répondu (pour expliquer un refus)
  let child;
  try { child = spawn(bin, ['funnel', String(PORT)], { stdio: ['ignore', 'pipe', 'pipe'] }); } catch { return tailscaleMissing(); }
  children.add(child);
  let missing = false;
  child.on('error', () => { missing = true; tailscaleMissing(); });
  // Sans adresse au bout de 25 s : on explique les causes habituelles et l'adresse attendue
  const watchdog = setTimeout(() => {
    if (publicUrl) return;
    let dns = '';
    try {
      const st = spawn(bin, ['status', '--json'], { stdio: ['ignore', 'pipe', 'ignore'] });
      let out = ''; st.stdout.on('data', (c) => { out += c; });
      st.on('exit', () => {
        try { dns = (JSON.parse(out).Self?.DNSName || '').replace(/\.$/, ''); } catch { /* */ }
        console.log(`\n  ⚠️  Tailscale Funnel ne donne pas encore d'adresse publique. Vérifiez :
     1. l'application Tailscale est ouverte et connectée (icône dans la barre des menus) ;
     2. dans la console Tailscale (login.tailscale.com) : DNS → MagicDNS et HTTPS activés ;
     3. Funnel est autorisé pour ce Mac (Access controls : attribut « funnel ») — suivez le lien affiché ci-dessus s'il y en a un ;
     4. la première fois, l'adresse peut mettre jusqu'à 10 minutes à fonctionner.${dns ? `\n     Adresse attendue : https://${dns}` : ''}
     En attendant, le plan B sans compte : ./lancer-tournoi.command cloudflare\n`);
      });
    } catch { /* */ }
  }, 25000);
  const onData = (buf) => {
    const txt = String(buf);
    // on affiche ce que dit Tailscale (liens d'activation, erreurs) pour pouvoir agir
    for (const line of txt.split('\n').map((l) => l.trim()).filter(Boolean)) {
      said.push(line);
      if (!/^(Available on the internet|Press Ctrl\+C|\|--)/i.test(line)) console.log(`     [tailscale] ${line}`);
    }
    const m = txt.match(/https:\/\/[a-z0-9.-]+\.ts\.net/i);
    if (m && !process.env.PUBLIC_URL && publicUrl !== m[0]) {
      publicUrl = m[0];
      clearTimeout(watchdog);
      announcePublic(true);
      broadcast({ type: 'net' });
    }
    if (/funnel is not enabled|not allowed|access denied|requires|enable/i.test(txt)) console.log('     → Activez Funnel pour ce Mac (lien ci-dessus, ou console Tailscale → Access controls), puis relancez.');
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('exit', (code) => {
    children.delete(child);
    clearTimeout(watchdog);
    if (stopping || missing) return;
    // Refus immédiat et répété : c'est un réglage, pas une coupure réseau → inutile d'insister
    tsFails = Date.now() - startedAt < 20000 ? tsFails + 1 : 0;
    if (tsFails >= 3) {
      console.log(`\n  ❌ Tailscale refuse d'ouvrir l'adresse publique (Funnel).${said.length ? `\n     Message de Tailscale :\n${said.slice(-8).map((l) => `       ${l}`).join('\n')}` : ''}
     Causes habituelles :
       • Funnel n'est pas autorisé pour ce Mac : ouvrez le lien affiché par Tailscale, ou dans la console
         Tailscale (login.tailscale.com) → Access controls, ajoutez l'attribut « funnel » ;
       • HTTPS n'est pas activé : console Tailscale → DNS → MagicDNS et « HTTPS Certificates » ;
       • l'application Tailscale n'est pas connectée (icône dans la barre des menus).
     Pour voir l'erreur en direct : ouvrez le Terminal et tapez  ${bin.includes(' ') ? `"${bin}"` : bin} funnel ${PORT}`);
      if (findBin('cloudflared', CLOUDFLARED_PLACES)) { console.log('\n  ↪️  En attendant : bascule automatique sur le tunnel Cloudflare.\n'); return startCloudflare(); }
      console.log(`\n  ↪️  Plan B sans compte : dans le Terminal, « brew install cloudflared », puis relancez avec : ./lancer-tournoi.command cloudflare\n     (le serveur continue de fonctionner sur ce Mac : http://localhost:${PORT})\n`);
      return;
    }
    console.log(`  ⚠️  Tailscale Funnel s'est arrêté (code ${code}). Nouvel essai dans 5 secondes…`);
    setTimeout(startTailscale, 5000);
  });
}

function tailscaleMissing() {
  console.log(`
  ⚠️  Tailscale est introuvable sur ce Mac : les téléphones en 4G ne peuvent pas joindre le serveur.
     • Installez l'application Tailscale (tailscale.com/download), connectez-vous, puis relancez ;
     • ou, plan B sans compte : brew install cloudflared, puis ./lancer-tournoi.command cloudflare
`);
}

function tunnelMissing() {
  console.log(`
  ⚠️  cloudflared n'est pas installé : le serveur marche, mais seulement sur cet ordinateur et le réseau local.
     Installez-le une fois (gratuit) puis relancez « npm run en-ligne » :
       • Windows : winget install --id Cloudflare.cloudflared
       • Mac     : brew install cloudflared
       • Linux   : https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
`);
}
