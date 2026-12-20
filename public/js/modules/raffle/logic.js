// Tombola : vente des tickets, lots offerts par les partenaires, tirage au sort en direct.
// Lu par l'administration, le grand écran, le portail et le serveur (vue publique).
//
// Données (canal « fun ») : t.fun.raffle = {
//   price, bundle: { qty, price } | null, open,
//   prizes: [{ id, label, sponsor, winner: numéro | null, at, skipped: [numéros absents] }],
//   sales:  [{ id, from, to, name, phone, method: 'cash' | 'card' | 'free', amount, at, cancelled }],
//   live:   { prizeId, at } | null      annonce en cours sur le grand écran
// }
import { publicFunParts } from '../fun/logic.js';

export const METHODS = { cash: 'Espèces', card: 'Carte', free: 'Offert' };
/** Durée de l'annonce d'un tirage sur le grand écran : roulement des numéros, puis le gagnant. */
export const ROLL_MS = 6000, SHOW_MS = 30000;

export function raffleOf(t) {
  const r = t?.fun?.raffle || {};
  return {
    price: +r.price > 0 ? +r.price : 2,
    bundle: r.bundle && +r.bundle.qty > 1 && +r.bundle.price > 0 ? { qty: +r.bundle.qty, price: +r.bundle.price } : null,
    open: r.open !== false,
    prizes: Array.isArray(r.prizes) ? r.prizes.filter(Boolean) : [],
    sales: Array.isArray(r.sales) ? r.sales.filter(Boolean) : [],
    live: r.live || null,
    // vue publique : le nombre vendu est donné tout fait (la liste des ventes reste à l'organisation)
    sold: Array.isArray(r.sales) ? r.sales.filter((x) => x && !x.cancelled).reduce((a, x) => a + (+x.to - +x.from + 1), 0) : +r.sold || 0,
  };
}

/** Prix de q tickets, avec le lot (ex. 5 tickets pour 8 €) appliqué autant de fois que possible. */
export function priceFor(r, q) {
  q = Math.max(0, Math.floor(q));
  if (!r.bundle) return round(q * r.price);
  return round(Math.floor(q / r.bundle.qty) * r.bundle.price + (q % r.bundle.qty) * r.price);
}
const round = (x) => Math.round(x * 100) / 100;

/** Prochain numéro libre (les numéros d'une vente annulée ne sont jamais réutilisés). */
export const nextNumber = (r) => r.sales.reduce((m, s) => Math.max(m, +s.to || 0), 0) + 1;

/** Tous les numéros vendus et valables. */
export function validNumbers(r) {
  const out = [];
  for (const s of r.sales) if (!s.cancelled) for (let n = +s.from; n <= +s.to; n++) out.push(n);
  return out;
}

export const saleOf = (r, n) => r.sales.find((s) => !s.cancelled && n >= +s.from && n <= +s.to) || null;

/** « Julie Martin » → « Julie M. » : ce qui s'affiche en public. */
export function shortName(name) {
  const p = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!p.length) return '';
  return p.length === 1 ? p[0] : `${p[0]} ${p[p.length - 1][0].toUpperCase()}.`;
}

export const ticketsLabel = (s) => (+s.from === +s.to ? `n° ${s.from}` : `n° ${s.from} à ${s.to}`);

export function stats(r) {
  const ok = r.sales.filter((s) => !s.cancelled);
  const tickets = ok.reduce((a, s) => a + (+s.to - +s.from + 1), 0);
  const by = {};
  for (const s of ok) by[s.method || 'cash'] = round((by[s.method || 'cash'] || 0) + (+s.amount || 0));
  return { tickets, buyers: ok.length, revenue: round(ok.reduce((a, s) => a + (+s.amount || 0), 0)), by };
}

/**
 * Tire un gagnant pour un lot parmi les numéros vendus qui n'ont encore rien gagné
 * (ni les numéros déclarés absents pour ce lot). rand() renvoie un nombre dans [0, 1).
 */
export function drawFor(r, prizeId, rand) {
  const p = r.prizes.find((x) => x.id === prizeId);
  if (!p) throw new Error('Lot introuvable');
  const won = new Set(r.prizes.filter((x) => x.winner != null).map((x) => +x.winner));
  const skip = new Set((p.skipped || []).map(Number));
  const pool = validNumbers(r).filter((n) => !won.has(n) && !skip.has(n));
  if (!pool.length) throw new Error('Plus aucun ticket à tirer');
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
}

/** Aléa sûr (navigateur ou Node). */
export function secureRandom() {
  const a = new Uint32Array(1);
  globalThis.crypto.getRandomValues(a);
  return a[0] / 2 ** 32;
}

/** Ce que le public voit : les lots, les numéros gagnants avec un prénom, le nombre de tickets vendus. */
export function publicRaffle(t) {
  if (!t?.fun?.raffle) return undefined;
  const r = raffleOf(t);
  return {
    price: r.price, bundle: r.bundle, open: r.open, live: r.live,
    sold: stats(r).tickets,
    prizes: r.prizes.map((p) => ({ id: p.id, label: p.label, sponsor: p.sponsor || '', winner: p.winner ?? null, at: p.at || null, who: p.winner != null ? shortName(saleOf(r, +p.winner)?.name) : '' })),
  };
}

/** Vue publique de t.fun : la tombola nettoyée, le reste tel quel. */
export function publicFun(t) {
  if (!t?.fun) return t?.fun;
  return { ...t.fun, raffle: publicRaffle(t), ...publicFunParts(t) };
}

/** Prénom affiché du gagnant d'un lot, que l'on ait les données complètes (organisation) ou publiques. */
export function winnerName(r, p) {
  if (p.winner == null) return '';
  return p.who || shortName(saleOf(r, +p.winner)?.name);
}

/** L'annonce d'un tirage est-elle encore à l'écran ? */
export function liveDraw(t, now = Date.now()) {
  const r = raffleOf(t);
  if (!r.live) return null;
  const age = now - new Date(r.live.at).getTime();
  const p = r.prizes.find((x) => x.id === r.live.prizeId);
  if (!p || p.winner == null || !(age >= -5000 && age < ROLL_MS + SHOW_MS)) return null;
  return { prize: p, age, index: r.prizes.indexOf(p), r };
}
