// Argent du tournoi : inscriptions, buvette, cagnotte solidaire (Téléthon…).
// Module pur, partagé par le navigateur et les tests.

export const PAY_METHODS = {
  points: 'Carte à points',
  cash: 'Espèces',
  card: 'Carte',
  lydia: 'Lydia / Wero',
  check: 'Chèque',
  free: 'Offert (bénévoles)',
};

import { moduleOn } from './modules/index.js';

// ------------------------------------------------------------------ buvette animée : happy hour, ventes flash
// t.promo.offers = [{ id, kind: 'happy' | 'flash', label, from, until, pct, off, cats, pid, price, qty }]
//   happy : remise en % (pct) ou en euros (off) sur des catégories (cats, vide = toute la carte)
//   flash : un produit (pid) à un prix fixe (price), en quantité limitée (qty, facultatif)
// La remise s'applique au prix en euros ; les points des cartes buvette ne changent pas.
const r2 = (x) => Math.round(x * 100) / 100;
const stamp = (at) => (typeof at === 'number' ? at : at ? new Date(at).getTime() : Date.now());

/** Offres en cours à cet instant (module « Buvette animée » allumé). */
export function activeOffers(t, at = Date.now()) {
  if (!moduleOn(t, 'animbar')) return [];
  const now = stamp(at);
  return (t.promo?.offers || []).filter((o) => o && o.until && new Date(o.until).getTime() > now && (!o.from || new Date(o.from).getTime() <= now));
}

/** Nombre d'articles déjà vendus au prix d'une vente flash (la vue publique reçoit ce nombre tout fait). */
export function offerSold(t, o) {
  if (!t.sales) return +o.sold || 0;
  return t.sales.filter((s) => !s.cancelled).reduce((a, s) => a + (s.items || []).filter((i) => i.offer === o.id).reduce((b, i) => b + i.qty, 0), 0);
}

/** Prix d'un produit à cet instant, et l'offre qui l'a fait baisser (la meilleure pour le client). */
export function promoPrice(t, p, at = Date.now()) {
  const base = +p?.price || 0;
  let best = { price: base, offer: null };
  for (const o of activeOffers(t, at)) {
    let price = null;
    if (o.kind === 'flash') {
      if (o.pid === p.id && !(+o.qty > 0 && offerSold(t, o) >= +o.qty)) price = Math.max(0, +o.price || 0);
    } else if (!o.cats?.length || o.cats.includes(p.category || 'Autre')) {
      price = Math.max(0, base * (1 - Math.min(90, Math.max(0, +o.pct || 0)) / 100) - Math.max(0, +o.off || 0));
    }
    if (price != null && r2(price) < best.price) best = { price: r2(price), offer: o };
  }
  return best;
}

const headcount = (t, team) => Math.max(team.present?.length || team.players?.length || 0, +t.registration?.minPlayers || 1);

/** Droit d'inscription seul (au forfait ou par joueur, avec un minimum). */
export function teamFee(t, team) {
  const r = t.registration || {};
  const fee = +r.fee || 0;
  if (!fee) return 0;
  return r.feeMode === 'player' ? fee * headcount(t, team) : fee;
}

/** Carte buvette en option à l'inscription : prix et points pour cette équipe (0 si non choisie). */
export function barOption(t, team) {
  const o = t.registration?.barCard;
  if (!o?.enabled || !team?.barOption) return { price: 0, points: 0 };
  const n = o.per === 'player' ? headcount(t, team) : 1;
  return { price: (+o.price || 0) * n, points: (+o.points || 0) * n };
}

/** Montant total dû par une équipe : inscription + carte buvette si elle l'a choisie. */
export function teamDue(t, team) { return teamFee(t, team) + barOption(t, team).price; }

/** Crée la carte buvette d'une équipe qui l'a prise en option (une seule fois). L'argent va à la buvette. */
export function issueTeamCard(t, team, method = 'cash') {
  const o = barOption(t, team);
  if (!o.points || team.barCard) return null;
  const c = issueCard(t, { price: o.price, points: o.points, method: method || 'cash', name: team.name, sid: `inc-${team.id}` });
  team.barCard = c.code;
  return c;
}

export function feesSummary(t) {
  const conf = t.teams.filter((x) => x.status === 'confirmed');
  let due = 0, paid = 0, extra = 0;
  for (const x of conf) {
    const d = teamFee(t, x); // l'option buvette est comptée à la buvette, pas dans les inscriptions
    due += d;
    if (x.payment === 'paid' || x.payment === 'onsite') { paid += d; extra += +x.extraPaid || 0; }
  }
  return { due, paid, extra, unpaid: due - paid };
}

// ------------------------------------------------------------------ buvette
export function productById(t, id) { return (t.buvette || []).find((p) => p.id === id); }

/* ---------- Formules : un prix fixe pour un choix par étape (ex. sandwich + boisson + dessert) ---------- */
export const formulaById = (t, id) => (t.formulas || []).find((f) => f.id === id);
export const formulaPoints = (f) => (f?.points != null && f.points !== '' ? +f.points : Math.ceil(+f?.price || 0));
/** Formules vendables : nom, prix, et au moins une étape avec un produit en vente. */
export const activeFormulas = (t) => (t.formulas || []).filter((f) => f.id && f.name && f.active !== false && (f.steps || []).length && f.steps.every((st) => (st.pids || []).some((id) => productById(t, id)?.active !== false && productById(t, id))));

/**
 * Ligne de vente validée côté serveur comme côté appareil : produit de la carte, ou formule avec un
 * choix autorisé par étape. Le prix vient toujours de la carte, jamais du client.
 */
export function saleLine(t, it, at = Date.now()) {
  if (!it || typeof it !== 'object') return null;
  const qty = Math.min(99, Math.max(0, Math.floor(+it.qty || 0)));
  if (!qty) return null;
  if (it.formula) {
    const f = formulaById(t, it.formula);
    const steps = f?.steps || [];
    const parts = Array.isArray(it.parts) ? it.parts : [];
    if (!f || f.active === false || !steps.length || parts.length !== steps.length) return null;
    const ps = [];
    for (let i = 0; i < steps.length; i++) {
      const p = productById(t, parts[i]);
      if (!p || !(steps[i].pids || []).includes(p.id)) return null;
      ps.push({ pid: p.id, name: p.name });
    }
    return { pid: `F:${f.id}`, formula: f.id, name: f.name, qty, price: +f.price || 0, parts: ps, pts: formulaPoints(f) };
  }
  const p = productById(t, it.pid);
  if (!p) return null;
  const pp = promoPrice(t, p, at);
  return { pid: p.id, name: p.name, qty, price: pp.price, pts: productPoints(p), ...(pp.offer ? { offer: pp.offer.id } : {}) };
}

/** Produits réellement sortis du stock : une formule consomme chacun de ses choix. */
export function consumed(items) {
  const out = [];
  for (const it of items || []) {
    if (it.parts) for (const p of it.parts) out.push({ pid: p.pid, qty: it.qty });
    else out.push({ pid: it.pid, qty: it.qty });
  }
  return out;
}
export const lineLabel = (i) => `${i.qty > 1 ? `${i.qty} × ` : ''}${i.name}${i.parts ? ` (${i.parts.map((p) => p.name).join(', ')})` : ''}`;

/** Coût de revient d'un produit : prix d'achat saisi, sinon somme de sa recette. */
export function productCost(t, p) {
  if (p?.cost !== '' && p?.cost != null && +p.cost > 0) return +p.cost;
  return (p?.recipe || []).reduce((a, r) => a + (+r.qty || 0) * (+(t.ingredients || []).find((i) => i.id === r.iid)?.price || 0), 0);
}

/** Matières premières : consommé (ventes × recettes), reste, suggestion d'achat pour la prochaine fois. */
export function ingredientStats(t) {
  const sold = {};
  for (const s of (t.sales || []).filter((x) => !x.cancelled)) for (const it of consumed(s.items)) sold[it.pid] = (sold[it.pid] || 0) + it.qty;
  return (t.ingredients || []).map((ing) => {
    let used = 0;
    for (const p of t.buvette || []) for (const r of p.recipe || []) if (r.iid === ing.id) used += (sold[p.id] || 0) * (+r.qty || 0);
    used = Math.round(used * 1000) / 1000;
    const bought = ing.bought === '' || ing.bought == null ? null : +ing.bought;
    const last = t.lastYear?.consumed?.[ing.id];
    return { ...ing, used, left: bought == null ? null : Math.round((bought - used) * 1000) / 1000, suggest: Math.ceil(used * 1.1 * 10) / 10, last, low: bought != null && bought - used <= bought * 0.1 };
  });
}

/** Bilan de la buvette : chiffre d'affaires, coût, marge, par moyen de paiement, par produit, stock. */
export function buvetteStats(t) {
  const sales = (t.sales || []).filter((s) => !s.cancelled);
  const byMethod = {}, byProduct = {}, out = {};
  let revenue = 0, cost = 0, count = 0, offered = 0;
  for (const s of sales) {
    if (s.kind === 'topup') { // vente de carte à points : recette en euros, pas d'article
      revenue += s.total;
      byMethod[s.method] = (byMethod[s.method] || 0) + s.total;
      continue;
    }
    for (const it of s.items) {
      const p = productById(t, it.pid);
      const line = it.qty * it.price;
      byProduct[it.pid] ??= { qty: 0, revenue: 0, name: it.parts ? formulaById(t, it.formula)?.name || it.name : p?.name || it.name || '?', formula: !!it.parts };
      byProduct[it.pid].qty += it.qty;
      for (const c of consumed([it])) { out[c.pid] = (out[c.pid] || 0) + c.qty; cost += c.qty * productCost(t, productById(t, c.pid)); }
      count += it.qty;
      if (s.method === 'free') { offered += line; continue; }
      if (s.method === 'points') continue; // payé en points : la recette a été comptée à la vente de la carte
      byProduct[it.pid].revenue += line;
      revenue += line;
    }
    if (s.method !== 'points') byMethod[s.method] = (byMethod[s.method] || 0) + (s.method === 'free' ? 0 : s.total);
  }
  const stock = (t.buvette || []).map((p) => {
    const sold = out[p.id] || 0; // vendus seuls ou dans une formule
    const left = p.stock == null || p.stock === '' ? null : +p.stock - sold;
    return { ...p, sold, left, low: left != null && left <= Math.max(2, Math.round((+p.stock || 0) * 0.15)) };
  });
  const top = Object.entries(byProduct).sort((a, b) => b[1].qty - a[1].qty).map(([pid, v]) => ({ pid, ...v }));
  const cash = (+t.cashFund || 0) + (byMethod.cash || 0);
  return { revenue, cost, margin: revenue - cost, count, offered, byMethod, top, stock, sales: sales.length, cash };
}

// ------------------------------------------------------------------ cagnotte solidaire
/** Points (ou buts) marqués dans tous les matchs joués ou en cours : base du défi « chaque point compte ». */
export function pointsScored(t) {
  let n = 0;
  for (const m of t.matches || []) if (m.status === 'done' || m.status === 'live') for (const s of m.sets || []) n += (+s[0] || 0) + (+s[1] || 0);
  return n;
}

/** Fil rouge (« chaque point rapporte » + paliers/défis) : option à cocher. Anciennes données : actif s'il était rempli. */
export const filRougeOn = (c = {}) => c.filRouge ?? !!(+c.pointPledge || (c.milestones || []).length);

export function charityTotals(t) {
  const c = t.charity || {};
  const donations = (c.donations || []).filter((d) => d.validated);
  const don = donations.reduce((a, d) => a + (+d.amount || 0), 0);
  const fees = c.includeFees ? feesSummary(t).paid + feesSummary(t).extra : 0;
  const b = buvetteStats(t);
  const bar = c.includeBuvette ? (c.buvetteMode === 'revenue' ? b.revenue : b.margin) : 0;
  const pts = pointsScored(t);
  const fil = filRougeOn(c);
  const pledge = fil ? (+c.pointPledge || 0) * pts : 0;
  const capped = c.pledgeCap ? Math.min(pledge, +c.pledgeCap) : pledge;
  const total = (+c.raised || 0) + don + fees + bar + capped;
  const goal = +c.goal || 0;
  const miles = (fil ? c.milestones || [] : []).filter((m) => m.amount).sort((a, b) => a.amount - b.amount);
  return {
    total, goal, base: +c.raised || 0, don, fees, bar, pledge: capped, points: pts, pledgeOn: fil && +c.pointPledge > 0,
    pct: goal ? Math.min(100, (100 * total) / goal) : 0,
    reached: miles.filter((m) => total >= m.amount),
    next: miles.find((m) => total < m.amount) || null,
    pending: (c.donations || []).filter((d) => !d.validated && !d.rejected).length,
    feed: donations.slice().sort((x, y) => (y.at || '').localeCompare(x.at || '')).slice(0, 8),
  };
}

// ------------------------------------------------------------------ cartes à points (buvette)
// Le joueur achète une carte (ex. 10 € = 12 points), puis paie ses consommations en points.
// Carte physique pré-imprimée (QR + code à 4 chiffres) ou carte virtuelle sur son téléphone.

export const DEFAULT_PACKS = [{ price: 5, points: 6 }, { price: 10, points: 12 }, { price: 20, points: 25 }];
export const productPoints = (p) => (p?.points != null && p.points !== '' ? +p.points : Math.ceil(+p?.price || 0));

const rnd = (n) => {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  const b = globalThis.crypto.getRandomValues(new Uint8Array(n));
  return [...b].map((x) => a[x % a.length]).join('');
};

export function newCardCode(t) {
  const used = new Set((t.cards || []).map((c) => c.code));
  for (let i = 0; i < 20000; i++) {
    const c = String(1000 + (globalThis.crypto.getRandomValues(new Uint16Array(1))[0] % 9000));
    if (!used.has(c)) return c;
  }
  throw new Error('Plus de code disponible');
}

export const findCard = (t, code) => (t.cards || []).find((c) => c.code === String(code || '').replace(/\D/g, ''));

/** Crée des cartes vierges (solde 0) à imprimer à l'avance. */
export function blankCards(t, n) {
  t.cards ??= [];
  const out = [];
  for (let i = 0; i < Math.min(200, n); i++) {
    const c = { code: newCardCode(t), key: rnd(8), name: '', balance: 0, createdAt: new Date().toISOString(), ops: [] };
    t.cards.push(c); out.push(c);
  }
  return out;
}

/** Vend ou recharge une carte (nouvelle si pas de code). Enregistre l'encaissement en euros. */
export function issueCard(t, { code, price, points, method = 'cash', name = '', sid, at, by = '' }) {
  price = Math.max(0, +price || 0); points = Math.max(1, Math.round(+points || 0));
  t.cards ??= []; t.sales ??= [];
  if (sid && t.sales.some((s) => s.id === sid)) return findCard(t, t.sales.find((s) => s.id === sid).card);
  let card = code ? findCard(t, code) : null;
  if (code && !card && !/^\d{4,6}$/.test(String(code))) throw new Error('Code de carte invalide');
  if (!card) {
    card = { code: code ? String(code) : newCardCode(t), key: rnd(8), name: '', balance: 0, createdAt: new Date().toISOString(), ops: [] };
    t.cards.push(card);
  }
  if (name) card.name = String(name).slice(0, 40);
  const when = at || new Date().toISOString();
  const id = sid || `top-${rnd(8)}`;
  card.balance += points;
  card.ops.push({ at: when, delta: points, label: `Achat ${price ? `${price} €` : 'offert'}`, sid: id });
  t.sales.push({ id, at: when, kind: 'topup', card: card.code, items: [], total: method === 'free' ? 0 : price, points, method, by });
  return card;
}

/** Paiement en points : vérifie le solde, débite la carte, enregistre la vente (sans recette en euros : déjà encaissée). */
export function cardSale(t, { code, items, sid, at, by = '' }) {
  t.sales ??= [];
  if (sid && t.sales.some((s) => s.id === sid)) { const s = t.sales.find((x) => x.id === sid); return { card: findCard(t, s.card), pts: s.pts, duplicate: true }; }
  const card = findCard(t, code);
  if (!card) throw Object.assign(new Error('Carte inconnue : vérifiez le code'), { code: 404 });
  const lines = (Array.isArray(items) ? items : []).slice(0, 50).map((it) => saleLine(t, it)).filter(Boolean);
  if (!lines.length) throw Object.assign(new Error('Panier vide'), { code: 400 });
  const pts = lines.reduce((a, l) => a + l.qty * l.pts, 0);
  if (card.balance < pts) throw Object.assign(new Error(`Solde insuffisant : ${card.balance} pt${card.balance > 1 ? 's' : ''} sur la carte, il en faut ${pts}`), { code: 409, balance: card.balance });
  const id = sid || `pts-${rnd(8)}`;
  const when = at || new Date().toISOString();
  card.balance -= pts;
  card.ops.push({ at: when, delta: -pts, label: lines.map((l) => `${l.qty} ${l.name}`).join(', '), sid: id });
  card.ops = card.ops.slice(-60);
  t.sales.push({ id, at: when, method: 'points', card: card.code, items: lines, total: 0, pts, by });
  return { card, pts };
}

export function cardsSummary(t) {
  const cards = t.cards || [];
  const sold = (t.sales || []).filter((s) => s.kind === 'topup' && !s.cancelled);
  const issued = sold.reduce((a, s) => a + s.points, 0);
  const used = (t.sales || []).filter((s) => s.method === 'points' && !s.cancelled).reduce((a, s) => a + (s.pts || 0), 0);
  return { count: cards.filter((c) => c.ops?.length).length, blank: cards.filter((c) => !c.ops?.length).length, money: sold.reduce((a, s) => a + s.total, 0), issued, used, left: issued - used };
}

/** Moyens de paiement en argent (corrigeables entre eux après coup). */
export const MONEY_METHODS = ['cash', 'card', 'lydia', 'check', 'free'];

/**
 * Corrige le moyen de paiement d'une vente déjà enregistrée (ex. espèces saisi au lieu de carte).
 * Seulement entre moyens « argent » : la carte à points touche un solde, il faut annuler et refaire.
 * La correction est tracée (qui, quand, avant, après). Renvoie la vente ou lève une erreur.
 */
export function changeSaleMethod(t, id, method, by = '') {
  const x = (t.sales || []).find((y) => y.id === id);
  if (!x) throw Object.assign(new Error('Opération introuvable'), { code: 404 });
  if (x.cancelled) throw Object.assign(new Error('Opération annulée : rien à corriger'), { code: 409 });
  if (!MONEY_METHODS.includes(x.method) || !MONEY_METHODS.includes(method)) throw Object.assign(new Error('Paiement par carte à points : annulez la vente puis refaites-la'), { code: 400 });
  if (x.method === method) return x;
  (x.fixes ??= []).push({ at: new Date().toISOString(), from: x.method, to: method, by: String(by || '').slice(0, 40) });
  x.method = method;
  return x;
}

/** Annule une vente : rend les points d'un paiement par carte, retire ceux d'une recharge. */
export function cancelSale(t, id) {
  const x = (t.sales || []).find((y) => y.id === id);
  if (!x || x.cancelled) return x;
  x.cancelled = true;
  const card = x.card && findCard(t, x.card);
  if (card && x.method === 'points') { card.balance += x.pts || 0; card.ops.push({ at: new Date().toISOString(), delta: x.pts || 0, label: 'Vente annulée' }); }
  if (card && x.kind === 'topup') { card.balance -= x.points || 0; card.ops.push({ at: new Date().toISOString(), delta: -(x.points || 0), label: 'Recharge annulée' }); }
  return x;
}

/**
 * Vue caisse pour les bénévoles : ce qui a été encaissé (par moyen de paiement), les espèces attendues
 * dans la caisse, et l'historique des opérations, la plus récente d'abord. Sans prix d'achat ni marge.
 */
export function barLog(t, limit = 400) {
  const st = buvetteStats(t);
  const all = t.sales || [];
  const live = all.filter((s) => !s.cancelled);
  const pts = live.filter((s) => s.method === 'points').reduce((a, s) => a + (+s.pts || 0), 0);
  // la plus récente d'abord, à l'heure de l'opération (une vente faite hors réseau peut arriver plus tard)
  const ops = all.slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, limit).map((s) => ({
    id: s.id, at: s.at, method: s.method, by: s.by || '', cancelled: !!s.cancelled, fixed: s.fixes?.length ? s.fixes.at(-1).from : undefined,
    total: s.method === 'points' ? 0 : +s.total || 0, pts: s.method === 'points' ? +s.pts || 0 : 0,
    label: s.kind === 'topup' ? `Carte ${s.card} : +${s.points} pts${s.name ? ` (${s.name})` : ''}` : (s.items || []).map(lineLabel).join(', ') + (s.method === 'points' && s.card ? ` · carte ${s.card}` : ''),
  }));
  return {
    total: st.revenue,
    byMethod: st.byMethod,
    pointsDebited: pts,
    offered: st.offered,
    cashFund: +t.cashFund || 0,
    cashExpected: st.cash,
    count: live.length,
    ops,
    truncated: all.length > limit,
  };
}
