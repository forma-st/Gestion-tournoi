import { buildMelee } from './formats/melee.js';
// Moteur de tournoi : génération des poules, planning, classements, tableaux finaux.
// Module pur (aucune dépendance DOM) — partagé entre navigateur et tests Node.

export const uid = (n = 8) => {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  let s = '';
  const c = globalThis.crypto;
  if (c?.getRandomValues) {
    const b = c.getRandomValues(new Uint8Array(n));
    for (const x of b) s += a[x % a.length];
  } else for (let i = 0; i < n; i++) s += a[Math.floor(Math.random() * a.length)];
  return s;
};

export const BYE = '__BYE__';
export const POOL_LETTERS = 'ABCDEFGHIJKLMNOP';

// ---------------------------------------------------------------- Règles de score

export const SCORING_PRESETS = {
  'volley-1x25': { label: 'Volley : 1 set de 25', mode: 'points', setsToWin: 1, pointsPerSet: 25, tiebreakPoints: 15, winBy2: true, cap: 0, ranking: 'win3' },
  'volley-2x21': { label: 'Volley : 2 sets gagnants de 21 (tie-break 15)', mode: 'points', setsToWin: 2, pointsPerSet: 21, tiebreakPoints: 15, winBy2: true, cap: 0, ranking: 'beach' },
  'volley-2x25': { label: 'Volley : 2 sets gagnants de 25 (tie-break 15)', mode: 'points', setsToWin: 2, pointsPerSet: 25, tiebreakPoints: 15, winBy2: true, cap: 0, ranking: 'fivb' },
  'volley-3x25': { label: 'Volley FIVB : 3 sets gagnants de 25', mode: 'points', setsToWin: 3, pointsPerSet: 25, tiebreakPoints: 15, winBy2: true, cap: 0, ranking: 'fivb' },
  'time-12': { label: 'Au temps : 12 minutes', mode: 'time', durationMin: 12, allowDraw: true, ranking: 'win3' },
  'time-8': { label: 'Au temps : 8 minutes', mode: 'time', durationMin: 8, allowDraw: true, ranking: 'participation' },
  'time-10-21': { label: 'Set unique de 21 points ou 10 minutes', mode: 'points', setsToWin: 1, pointsPerSet: 21, tiebreakPoints: 15, winBy2: false, cap: 0, ranking: 'win3', durationMin: 10 },
  'time-15': { label: 'Au temps : 15 minutes', mode: 'time', durationMin: 15, allowDraw: true, ranking: 'win3' },
};

export const RANKING_RULES = {
  win3: { label: 'Victoire 3 · nul 1 · défaite 0', win: 3, draw: 1, loss: 0, forfeit: 0 },
  win2: { label: 'Victoire 2 · nul 1 · défaite 0', win: 2, draw: 1, loss: 0, forfeit: 0 },
  fivb: { label: 'FIVB : 3-0/3-1 = 3 · 3-2 = 2 · 2-3 = 1', fivb: true, forfeit: 0 },
  participation: { label: 'Victoire 3 · nul 2 · défaite 1 (point de participation)', win: 3, draw: 2, loss: 1, forfeit: 0 },
  beach: { label: 'Beach FIVB : victoire 2 · défaite 1 · forfait 0', win: 2, draw: 1, loss: 1, forfeit: 0 },
};

export const SPORTS = {
  volley: { label: 'Volley-ball', icon: '🏐' },
  beach: { label: 'Beach-volley', icon: '🏖️' },
  foot: { label: 'Football', icon: '⚽' },
  hand: { label: 'Handball', icon: '🤾' },
  basket: { label: 'Basket', icon: '🏀' },
  badminton: { label: 'Badminton', icon: '🏸' },
  tennistable: { label: 'Tennis de table', icon: '🏓' },
  ultimate: { label: 'Ultimate', icon: '🥏' },
  dodgeball: { label: 'Dodgeball', icon: '🔴' },
  petanque: { label: 'Pétanque', icon: '🎯' },
  autre: { label: 'Autre', icon: '🏅' },
};

// Couleurs des terrains : verts du club, faciles à distinguer de loin
export const COURT_COLORS = ['#2C5BC9', '#B0175A', '#00796B', '#6A3FB5', '#9A4A0B', '#1E3F94'];

/** Règles de score effectives d'un match : celles du terrain si surchargées, sinon celles du tournoi. */
export function scoringFor(t, match) {
  const court = t.courts.find((c) => c.id === match?.courtId);
  const base = { ...t.scoring };
  if (court?.scoring) Object.assign(base, court.scoring);
  if (match?.phase === 'bracket' && t.finalsScoring) Object.assign(base, t.finalsScoring);
  return base;
}

/** Points nécessaires pour gagner le set n (0-based). */
export function setTarget(sc, setIndex) {
  const deciding = sc.setsToWin > 1 && setIndex === sc.setsToWin * 2 - 2;
  return deciding ? sc.tiebreakPoints || 15 : sc.pointsPerSet || 25;
}

/** Score d'un match en cours : seuls les sets terminés comptent (mener 1-0 en « 1 set de 25 » ne gagne pas le match). */
export function liveResult(sc, sets) {
  const list = sets || [];
  return matchResult({ sets: list.filter((x, i) => i < list.length - 1 || setFinished(sc, i, +x[0] || 0, +x[1] || 0)) }, sc);
}

/** Un set est-il terminé selon les règles ? */
export function setFinished(sc, setIndex, a, b) {
  if (sc.mode === 'time') return false;
  const target = setTarget(sc, setIndex);
  const hi = Math.max(a, b), lo = Math.min(a, b);
  if (sc.cap && hi >= sc.cap) return true;
  if (hi < target) return false;
  return sc.winBy2 === false ? true : hi - lo >= 2;
}

/** Calcule le résultat d'un match à partir de ses sets. */
export function matchResult(m, sc) {
  const sets = (m.sets || []).filter((s) => s && (s[0] !== '' && s[1] !== ''));
  let setsA = 0, setsB = 0, ptsA = 0, ptsB = 0;
  for (const [x, y] of sets) {
    const a = +x || 0, b = +y || 0;
    ptsA += a; ptsB += b;
    if (sc.mode === 'time') continue;
    if (a > b) setsA++; else if (b > a) setsB++;
  }
  let winner = null; // 'A' | 'B' | 'D' (nul)
  if (m.forfeit === 'A') winner = 'B';
  else if (m.forfeit === 'B') winner = 'A';
  else if (sc.mode === 'time') {
    if (ptsA > ptsB) winner = 'A';
    else if (ptsB > ptsA) winner = 'B';
    else winner = m.tieWinner || 'D';
  } else {
    if (setsA > setsB) winner = 'A';
    else if (setsB > setsA) winner = 'B';
    else winner = m.tieWinner || 'D';
  }
  if (sc.mode === 'time') { setsA = winner === 'A' ? 1 : 0; setsB = winner === 'B' ? 1 : 0; }
  return { setsA, setsB, ptsA, ptsB, winner };
}

export function rankingPoints(rule, res, side) {
  const r = RANKING_RULES[rule] || RANKING_RULES.win3;
  const mine = side === 'A' ? res.setsA : res.setsB;
  const theirs = side === 'A' ? res.setsB : res.setsA;
  if (res.winner === 'D') return r.draw ?? 1;
  const won = res.winner === side;
  if (r.fivb) {
    // Victoire au set décisif (3-2 ou 2-1) : 2 pts / 1 pt ; sinon 3 / 0
    const decisive = Math.abs(mine - theirs) === 1 && Math.max(mine, theirs) >= 2;
    if (won) return decisive ? 2 : 3;
    return decisive ? 1 : 0;
  }
  return won ? r.win : r.loss;
}

// ---------------------------------------------------------------- Round-robin

/** Méthode du cercle (Berger) : renvoie des rondes de paires [a,b] ; null = exempt. */
export function roundRobin(ids) {
  const list = [...ids];
  if (list.length < 2) return [];
  if (list.length % 2) list.push(null);
  const n = list.length, rounds = [];
  let arr = list;
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i], b = arr[n - 1 - i];
      if (a !== null && b !== null) pairs.push(r % 2 && i === 0 ? [b, a] : [a, b]);
    }
    rounds.push(pairs);
    arr = [arr[0], arr[n - 1], ...arr.slice(1, n - 1)];
  }
  return rounds;
}

/** Empreinte de ce qui change la forme du planning (format, terrains, poules choisies) : sert à signaler un planning périmé. */
export function formatKey(t) {
  return JSON.stringify([t.format, (t.courts || []).filter((c) => c.active !== false).length, t.poolPlan || null]);
}

/** Nombre de poules de phase 1 pour un format donné (poules ou brassage). */
export function poolCount(f, n) {
  if (f.type === 'pools') return Math.max(1, Math.min(f.pools || 2, Math.floor(n / 2)));
  if (f.type === 'levels') return Math.max(1, Math.ceil(n / Math.max(3, f.poolSize || 3)));
  return 0;
}

/**
 * Force d'une équipe sur l'échelle des joueurs (1 débutant … 4 compétition) : la moyenne réelle de ses
 * joueurs quand on les connaît (équipes tirées au sort ou composées), sinon son niveau déclaré
 * (1 confirmé, 2 intermédiaire, 3 débutant). Null si rien n'est connu.
 */
export function teamStrength(t, x) {
  if (!x) return null;
  const byId = new Map((t.players || []).filter((p) => p?.id).map((p) => [p.id, p]));
  const lv = (x.playerIds || []).map((id) => byId.get(id)).filter(Boolean).map((p) => +p.level || 2);
  if (lv.length) return lv.reduce((a, b) => a + b, 0) / lv.length;
  return x.level ? 4.5 - Math.max(1, Math.min(3, +x.level)) : null;
}

/** Équipes confirmées dans l'ordre des têtes de série (la plus forte d'abord, puis rang). */
export function seededIds(t) {
  const st = (x) => teamStrength(t, x) ?? 0;
  return t.teams.filter((x) => x.status === 'confirmed').sort((a, b) => st(b) - st(a) || (a.seed ?? 999) - (b.seed ?? 999)).map((x) => x.id);
}

/**
 * Poules puis tableau : quand les qualifiés directs ne remplissent pas un tableau complet
 * (ex. 3 poules, 1er de chaque → 3), on complète avec les meilleurs suivants toutes poules
 * confondues (le meilleur 2e). Renvoie le nombre de repêchés.
 */
export function bestExtra(f, nPools, q) {
  if (f.fillBest === false || nPools < 2) return 0;
  const n = nPools * q;
  let size = 1; while (size < n) size *= 2;
  const extra = size - n;
  return extra > 0 && extra < nPools ? extra : 0;
}

/**
 * Poules de phase 1 : la composition choisie à la main (t.poolPlan) si elle couvre exactement
 * les équipes confirmées avec le bon nombre de poules, sinon la répartition en serpentin.
 */
export function proposedPools(t, ids = seededIds(t)) {
  const n = poolCount(t.format, ids.length);
  if (!n) return null;
  const plan = t.poolPlan && Object.values(t.poolPlan);
  const set = new Set(ids);
  const flat = plan ? plan.flat() : [];
  const ok = plan && plan.length === n && flat.length === ids.length && new Set(flat).size === flat.length && flat.every((id) => set.has(id)) && plan.every((p) => p.length >= 2);
  const pools = {};
  (ok ? plan : snakePools(ids, n)).forEach((p, i) => { pools[POOL_LETTERS[i]] = [...p]; });
  return { pools, manual: !!ok };
}

/**
 * Échange deux équipes entre poules. Si le planning existe déjà, on permute simplement leurs
 * identifiants dans tous les matchs (horaires, terrains, sports et arbitrages restent cohérents).
 * Refusé si l'une des deux a déjà un score.
 */
export function swapTeams(t, a, b) {
  if (!a || !b || a === b) return { ok: false, why: 'Choisissez deux équipes différentes.' };
  const played = (id) => t.matches.some((m) => m.status === 'done' && (m.teamA === id || m.teamB === id));
  if (played(a) || played(b)) return { ok: false, why: 'Une de ces équipes a déjà joué : la composition ne peut plus changer.' };
  const cur = t.matches.length && t.pools && Object.keys(t.pools).length ? t.pools : proposedPools(t)?.pools;
  if (!cur) return { ok: false, why: 'Ce format n’a pas de poules.' };
  const sw = (id) => (id === a ? b : id === b ? a : id);
  const pools = Object.fromEntries(Object.entries(cur).map(([L, p]) => [L, p.map(sw)]));
  t.poolPlan = pools;
  if (t.matches.length) {
    t.pools = pools;
    for (const m of t.matches) { m.teamA = sw(m.teamA); m.teamB = sw(m.teamB); if (m.referee) m.referee = sw(m.referee); }
  }
  return { ok: true };
}

/** Répartition en serpentin (têtes de série réparties). */
export function snakePools(teamIds, nPools) {
  const pools = Array.from({ length: nPools }, () => []);
  teamIds.forEach((id, i) => {
    const row = Math.floor(i / nPools), col = i % nPools;
    pools[row % 2 ? nPools - 1 - col : col].push(id);
  });
  return pools;
}

// ---------------------------------------------------------------- Tableaux à élimination

/** Ordre standard des têtes de série dans un tableau de taille n (puissance de 2). */
export function seedOrder(n) {
  let order = [1];
  while (order.length < n) {
    const m = order.length * 2 + 1;
    order = order.flatMap((s) => [s, m - s]);
  }
  return order;
}

const nextPow2 = (n) => { let p = 1; while (p < n) p *= 2; return p; };

/**
 * Construit un tableau à élimination directe.
 * seeds : tableau de sources (ex. {type:'team', id} ou {type:'pool', pool:'A', rank:1}).
 * Renvoie une liste de matchs avec sources {type:'seed', i} / {type:'winner'|'loser', ref}.
 */
export function buildSingleElim(seeds, { prefix = 'W', name = 'Tableau principal', thirdPlace = false, bracketId = 'main' } = {}) {
  const size = nextPow2(Math.max(2, seeds.length));
  const order = seedOrder(size);
  const matches = [];
  const rounds = Math.log2(size);
  let prev = [];
  for (let r = 0; r < rounds; r++) {
    const count = size / 2 ** (r + 1), cur = [];
    for (let i = 0; i < count; i++) {
      const id = `${bracketId}-${prefix}${r + 1}-${i + 1}`;
      const m = { id, phase: 'bracket', bracketId, bracketName: name, side: prefix, round: r + 1, index: i, label: roundLabel(rounds - r, prefix) };
      if (r === 0) {
        const sa = order[i * 2], sb = order[i * 2 + 1];
        m.srcA = sa <= seeds.length ? seeds[sa - 1] : { type: 'bye' };
        m.srcB = sb <= seeds.length ? seeds[sb - 1] : { type: 'bye' };
        m.seedA = sa; m.seedB = sb;
      } else {
        m.srcA = { type: 'winner', ref: prev[i * 2].id };
        m.srcB = { type: 'winner', ref: prev[i * 2 + 1].id };
      }
      cur.push(m); matches.push(m);
    }
    prev = cur;
  }
  if (thirdPlace && rounds >= 2) {
    const semis = matches.filter((m) => m.round === rounds - 1);
    matches.push({ id: `${bracketId}-${prefix}3P`, phase: 'bracket', bracketId, bracketName: name, side: prefix, round: rounds, index: 1, label: 'Petite finale', srcA: { type: 'loser', ref: semis[0].id }, srcB: { type: 'loser', ref: semis[1].id } });
  }
  return matches;
}

function roundLabel(remaining, prefix) {
  const base = { 1: 'Finale', 2: 'Demi-finale', 3: 'Quart de finale', 4: '8e de finale', 5: '16e de finale' }[remaining] || `Tour ${remaining}`;
  return prefix === 'W' ? base : base;
}

/**
 * Double élimination avec repêchage (tableau des perdants) + grande finale.
 * Les perdants du tableau principal tombent dans le tableau de repêchage.
 */
export function buildDoubleElim(seeds, { bracketId = 'de', name = 'Double élimination', grandFinalReset = false } = {}) {
  const size = nextPow2(Math.max(4, seeds.length));
  const k = Math.log2(size);
  const W = buildSingleElim(seeds, { prefix: 'W', name, bracketId });
  W.forEach((m) => { m.label = m.round === k ? 'Finale des gagnants' : `Gagnants · tour ${m.round}`; });
  const wr = (r) => W.filter((m) => m.round === r);
  const L = [];
  let prev = null, lRound = 0;
  // LR1 : perdants WR1 deux à deux
  {
    lRound++;
    const src = wr(1), cur = [];
    for (let i = 0; i < src.length / 2; i++) {
      cur.push({ id: `${bracketId}-L${lRound}-${i + 1}`, phase: 'bracket', bracketId, bracketName: name, side: 'L', round: lRound, index: i, label: `Repêchage · tour ${lRound}`, srcA: { type: 'loser', ref: src[2 * i].id }, srcB: { type: 'loser', ref: src[2 * i + 1].id } });
    }
    L.push(...cur); prev = cur;
  }
  for (let r = 2; r <= k; r++) {
    // ronde « mineure » : vainqueurs repêchage vs perdants du tour r (ordre inversé pour éviter les revanches)
    lRound++;
    const drop = wr(r).slice().reverse(), cur = [];
    for (let i = 0; i < prev.length; i++) {
      cur.push({ id: `${bracketId}-L${lRound}-${i + 1}`, phase: 'bracket', bracketId, bracketName: name, side: 'L', round: lRound, index: i, label: `Repêchage · tour ${lRound}`, srcA: { type: 'winner', ref: prev[i].id }, srcB: { type: 'loser', ref: drop[i].id } });
    }
    L.push(...cur); prev = cur;
    if (prev.length > 1) {
      lRound++;
      const nxt = [];
      for (let i = 0; i < prev.length / 2; i++) {
        nxt.push({ id: `${bracketId}-L${lRound}-${i + 1}`, phase: 'bracket', bracketId, bracketName: name, side: 'L', round: lRound, index: i, label: `Repêchage · tour ${lRound}`, srcA: { type: 'winner', ref: prev[2 * i].id }, srcB: { type: 'winner', ref: prev[2 * i + 1].id } });
      }
      L.push(...nxt); prev = nxt;
    }
  }
  L[L.length - 1].label = 'Finale du repêchage';
  const wFinal = wr(k)[0];
  const gf = { id: `${bracketId}-GF`, phase: 'bracket', bracketId, bracketName: name, side: 'GF', round: 1, index: 0, label: 'Grande finale', srcA: { type: 'winner', ref: wFinal.id }, srcB: { type: 'winner', ref: prev[0].id } };
  const out = [...W, ...L, gf];
  if (grandFinalReset) out.push({ id: `${bracketId}-GF2`, phase: 'bracket', bracketId, bracketName: name, side: 'GF', round: 2, index: 0, label: 'Grande finale (revanche)', resetOf: gf.id, srcA: { type: 'winner', ref: gf.id }, srcB: { type: 'loser', ref: gf.id } });
  return out;
}

// ---------------------------------------------------------------- Génération complète

/**
 * Génère toutes les rencontres d'un tournoi selon son format.
 * format.type : 'roundrobin' | 'pools' (poules + phases finales) | 'single' | 'double'
 */
export function generateMatches(t) {
  const f = t.format;
  const ids = seededIds(t);
  const phase1 = proposedPools(t, ids);
  let matches = [];
  const pools = {};
  const extra = {};
  if (f.type === 'roundrobin') {
    pools.A = ids;
    const legs = Math.max(1, Math.min(t.courts.length || 1, f.legs || 1));
    const rr = roundRobin(ids);
    for (let L = 1; L <= legs; L++) {
      rr.forEach((pairs, r) => pairs.forEach(([a, b], i) => matches.push({
        id: legs > 1 ? `L${L}-A-${r + 1}-${i + 1}` : `A-${r + 1}-${i + 1}`, phase: 'pool', pool: 'A', leg: L,
        round: r + 1 + (L - 1) * rr.length, teamA: L % 2 ? a : b, teamB: L % 2 ? b : a,
      })));
    }
    // Phase finale optionnelle après le championnat
    if (f.finalsTop >= 2) {
      const seeds = Array.from({ length: Math.min(f.finalsTop, ids.length) }, (_, i) => ({ type: 'pool', pool: 'A', rank: i + 1 }));
      matches.push(...buildSingleElim(seeds, { bracketId: 'main', name: 'Phase finale', thirdPlace: !!f.thirdPlace }));
    }
  } else if (f.type === 'pools') {
    Object.assign(pools, phase1.pools);
    for (const [L, p] of Object.entries(pools)) {
      roundRobin(p).forEach((pairs, r) => pairs.forEach(([a, b], i) => matches.push({ id: `${L}-${r + 1}-${i + 1}`, phase: 'pool', pool: L, round: r + 1, teamA: a, teamB: b })));
    }
    const letters = Object.keys(pools);
    const q = Math.max(1, f.qualifiers || 2);
    const seeds = [];
    for (let rank = 1; rank <= q; rank++) {
      const row = letters.map((L) => ({ type: 'pool', pool: L, rank }));
      seeds.push(...(rank % 2 ? row : row.reverse()));
    }
    const extra = bestExtra(f, letters.filter((L) => pools[L].length > q).length, q);
    const valid = seeds.filter((s) => (pools[s.pool]?.length || 0) >= s.rank);
    for (let k = 1; k <= extra; k++) valid.push({ type: 'cross', rank: q + 1, nth: k });
    if (valid.length >= 2) {
      matches.push(...(f.finals === 'double'
        ? buildDoubleElim(valid, { bracketId: 'main', name: 'Phase finale', grandFinalReset: !!f.grandFinalReset })
        : buildSingleElim(valid, { bracketId: 'main', name: 'Phase finale', thirdPlace: !!f.thirdPlace })));
    }
    // Non-qualifiés : consolante, et si demandé super-consolante (les derniers de poule)
    const maxSize = Math.max(...Object.values(pools).map((p) => p.length));
    const tiers = tierRanks(f, q, maxSize);
    for (const [k, [from, to]] of tiers.entries()) {
      const seedsT = [];
      for (let rank = from; rank <= to; rank++) {
        const has = letters.filter((L) => pools[L].length >= rank);
        // les repêchés (meilleurs q+1-ièmes) jouent le tableau principal : les autres q+1-ièmes, classés, ici
        const row = rank === q + 1 && extra ? has.slice(extra).map((_, i) => ({ type: 'cross', rank, nth: extra + i + 1 })) : has.map((L) => ({ type: 'pool', pool: L, rank }));
        seedsT.push(...(rank % 2 ? row : row.reverse()));
      }
      if (seedsT.length >= 2) matches.push(...buildSingleElim(seedsT, k === 0
        ? { bracketId: 'cons', prefix: 'C', name: 'Consolante', thirdPlace: !!f.thirdPlace && seedsT.length >= 4 }
        : { bracketId: 'scons', prefix: 'S', name: 'Super-consolante', thirdPlace: !!f.thirdPlace && seedsT.length >= 4 }));
    }
  } else if (f.type === 'levels') {
    // Phase 1 : brassage en petites poules ; phase 2 : poules de niveau ; phase 3 : matchs de classement
    const size = Math.max(3, f.poolSize || 3);
    Object.assign(pools, phase1.pools);
    for (const [L, p] of Object.entries(pools)) {
      roundRobin(p).forEach((pairs, r) => pairs.forEach(([a, b], i) => matches.push({ id: `${L}-${r + 1}-${i + 1}`, phase: 'pool', pool: L, round: r + 1, teamA: a, teamB: b })));
    }
    const lens = Object.values(pools).map((p) => p.length);
    const order = [];
    for (let rank = 1; rank <= Math.max(...lens); rank++) {
      const n = lens.filter((l) => l >= rank).length;
      for (let k = 1; k <= n; k++) order.push({ type: 'cross', rank, nth: k });
    }
    // Niveaux : les 2×taille équipes suivantes sont réparties en serpentin dans 2 poules jumelles
    const pools2 = {};
    let k = 1;
    for (let i = 0; i < order.length; i += 2 * size) {
      const chunk = order.slice(i, i + 2 * size);
      if (chunk.length <= size + 1) { pools2[`N${k++}`] = chunk; continue; }
      snakePools(chunk, 2).forEach((p) => { pools2[`N${k++}`] = p; });
    }
    extra.pools2 = pools2;
    for (const [P, mem] of Object.entries(pools2)) {
      const idx = mem.map((_, i) => i);
      roundRobin(idx).forEach((pairs, r) => pairs.forEach(([a, b], i) => matches.push({
        id: `${P}-${r + 1}-${i + 1}`, phase: 'pool2', pool: P, round: r + 1, memA: a, memB: b,
        refMem: mem.length === 3 ? idx.find((x) => x !== a && x !== b) : undefined,
      })));
    }
    if (f.placement !== false) {
      const ks = Object.keys(pools2);
      let base = 1;
      for (let i = 0; i < ks.length; i += 2) {
        const P1 = ks[i], P2 = ks[i + 1];
        if (!P2) { extra.directPlaces = { pool: P1, from: base }; break; }
        const n = Math.min(pools2[P1].length, pools2[P2].length);
        for (let r = 1; r <= n; r++) {
          const place = base + 2 * (r - 1);
          matches.push({ id: `place-${place}`, phase: 'bracket', bracketId: 'place', bracketName: 'Matchs de classement', side: 'P', round: 1, index: place, place,
            label: place === 1 ? 'Finale' : place === 3 ? 'Match pour la 3e place' : `Places ${place}-${place + 1}`,
            srcA: { type: 'pool2', pool: P1, rank: r }, srcB: { type: 'pool2', pool: P2, rank: r } });
        }
        base += pools2[P1].length + pools2[P2].length;
      }
    }
  } else if (f.type === 'swiss') {
    // Ronde suisse : à chaque ronde, les équipes au même nombre de points se rencontrent, sans revanche.
    // Les affiches d'une ronde se calculent quand la précédente est finie (voir swissPairings).
    pools.A = ids;
    const R = swissRounds(f, ids.length), per = Math.floor(ids.length / 2);
    for (let r = 1; r <= R; r++) for (let i = 0; i < per; i++) matches.push({ id: `W${r}-${i + 1}`, phase: 'swiss', pool: 'A', round: r, memA: 2 * i, memB: 2 * i + 1 });
    if (f.finalsTop >= 2) {
      const seeds = Array.from({ length: Math.min(f.finalsTop, ids.length) }, (_, i) => ({ type: 'pool', pool: 'A', rank: i + 1 }));
      matches.push(...buildSingleElim(seeds, { bracketId: 'main', name: 'Phase finale', thirdPlace: !!f.thirdPlace }));
    }
  } else if (f.type === 'double') {
    matches = buildDoubleElim(ids.map((id) => ({ type: 'team', id })), { bracketId: 'main', name: 'Double élimination', grandFinalReset: !!f.grandFinalReset });
  } else {
    matches = buildSingleElim(ids.map((id) => ({ type: 'team', id })), { bracketId: 'main', name: 'Élimination directe', thirdPlace: !!f.thirdPlace });
  }
  // Matchs « exempts » connus d'avance : on les marque pour ne pas les planifier.
  markStaticByes(matches);
  for (const m of matches) {
    m.token = uid(10);
    m.sets = [];
    m.status = m.bye ? 'bye' : 'scheduled';
  }
  return { matches, pools, ...extra };
}

/**
 * Rangs de poule envoyés en consolante / super-consolante.
 * f.tiers : 1 = tableau principal seul, 2 = + consolante, 3 = + super-consolante.
 * Avec 3 tableaux, les non-qualifiés sont coupés en deux : les mieux classés en consolante.
 */
export function tierRanks(f, q, maxSize) {
  const tiers = +f.tiers || (f.consolation ? 2 : 1);
  const rest = maxSize - q;
  if (tiers < 2 || rest < 1) return [];
  if (tiers === 2 || rest < 2) return [[q + 1, maxSize]];
  const c = Math.ceil(rest / 2);
  return [[q + 1, q + c], [q + c + 1, maxSize]];
}

function markStaticByes(matches) {
  const byId = Object.fromEntries(matches.map((m) => [m.id, m]));
  const state = {}; // id -> {w: 'T'|'B', l: 'T'|'B'}
  const side = (src) => {
    if (!src) return 'T';
    if (src.type === 'bye') return 'B';
    if (src.type === 'winner' || src.type === 'loser') {
      const s = evalM(byId[src.ref]);
      return src.type === 'winner' ? s.w : s.l;
    }
    return 'T';
  };
  function evalM(m) {
    if (state[m.id]) return state[m.id];
    const a = side(m.srcA), b = side(m.srcB);
    let r;
    if (a === 'B' && b === 'B') r = { w: 'B', l: 'B' };
    else if (a === 'B' || b === 'B') r = { w: 'T', l: 'B' };
    else r = { w: 'T', l: 'T' };
    r.bye = a === 'B' || b === 'B';
    state[m.id] = r;
    return r;
  }
  for (const m of matches) if (m.phase === 'bracket') { const s = evalM(m); if (s.bye) m.bye = true; }
}

// ---------------------------------------------------------------- Planification (terrains & créneaux)

/**
 * Affecte créneaux et terrains.
 * - poules : un créneau = au plus un match par équipe, max = nombre de terrains
 * - équilibrage des sports : chaque équipe tourne sur les terrains (multisport)
 * - phases finales : après les poules, dans l'ordre des dépendances
 */
export function schedule(t, matches, { quick = false } = {}) {
  const courts = t.courts.filter((c) => c.active !== false);
  const nC = courts.length || 1;
  const pool = matches.filter((m) => m.phase === 'pool');
  const pool2 = matches.filter((m) => m.phase === 'pool2');
  const swiss = matches.filter((m) => m.phase === 'swiss');
  const tA = (m) => (m.phase === 'pool2' ? `${m.pool}#${m.memA}` : m.phase === 'swiss' ? `W${m.round}#${m.memA}` : m.teamA);
  const tB = (m) => (m.phase === 'pool2' ? `${m.pool}#${m.memB}` : m.phase === 'swiss' ? `W${m.round}#${m.memB}` : m.teamB);
  const bracket = matches.filter((m) => m.phase === 'bracket' && !m.bye);
  const usage = {}; // team -> court -> count
  const bump = (team, courtId) => { usage[team] ??= {}; usage[team][courtId] = (usage[team][courtId] || 0) + 1; };
  const use = (team, courtId) => usage[team]?.[courtId] || 0;
  let slot = 0;

  // Ordre des matchs de poule : par ronde, en intercalant les poules.
  const queueOf = (list) => {
    const byRound = {};
    for (const m of list) if ((m.leg || 1) === 1) (byRound[m.round] ??= []).push(m);
    return Object.keys(byRound).sort((a, b) => a - b).flatMap((r) => byRound[r].sort((a, b) => a.pool.localeCompare(b.pool, 'fr', { numeric: true })));
  };
  const queue = [...queueOf(pool), ...queueOf(pool2), ...queueOf(swiss)];
  const poolLetters = [...new Set(pool.map((m) => m.pool))].sort();
  const pinPools = t.format.pinPoolsToCourts && poolLetters.length === nC;

  while (queue.length) {
    const busy = new Set(), chosen = [];
    const phase = queue[0].phase; // on ne mélange pas les phases dans une rotation
    const round0 = queue[0].round;
    for (let i = 0; i < queue.length && chosen.length < nC; i++) {
      const m = queue[i];
      if (m.phase !== phase) break;
      if (phase === 'swiss' && m.round !== round0) break; // une ronde suisse dépend de la précédente
      if (busy.has(tA(m)) || busy.has(tB(m))) continue;
      if (pinPools && chosen.some((c) => c.pool === m.pool)) continue;
      chosen.push(m); busy.add(tA(m)); busy.add(tB(m));
      queue.splice(i, 1); i--;
    }
    if (!chosen.length) { chosen.push(queue.shift()); }
    // Affectation des terrains : meilleure permutation (équilibre sports/terrains)
    const assign = pinPools
      ? chosen.map((m) => courts[poolLetters.indexOf(m.pool)])
      : bestAssignment(chosen.map((m) => ({ teamA: tA(m), teamB: tB(m) })), courts, use);
    chosen.forEach((m, i) => {
      m.slot = slot; m.courtId = assign[i].id;
      bump(tA(m), m.courtId); bump(tB(m), m.courtId);
    });
    slot++;
  }

  if (!pinPools) balanceCourts(pool.filter((m) => !m.leg || m.leg === 1), courts, quick);
  // Matchs aller-retour (multisport) : chaque manche reprend la 1re en décalant les terrains,
  // donc une même paire ne rejoue jamais le même sport.
  const legs = Math.max(...pool.map((m) => m.leg || 1));
  if (legs > 1) {
    const first = pool.filter((m) => (m.leg || 1) === 1);
    const perLeg = Math.max(...first.map((m) => m.slot)) + 1;
    const twin = Object.fromEntries(first.map((m) => [m.id.replace(/^L1-/, ''), m]));
    for (const m of pool.filter((x) => x.leg > 1)) {
      const o = twin[m.id.replace(/^L\d+-/, '')];
      m.slot = o.slot + perLeg * (m.leg - 1);
      m.courtId = courts[(courts.findIndex((c) => c.id === o.courtId) + m.leg - 1) % nC].id;
    }
    slot = perLeg * legs;
  }

  // Phases finales : niveau de dépendance
  const byId = Object.fromEntries(matches.map((m) => [m.id, m]));
  const depth = {};
  const dep = (m) => {
    if (depth[m.id] != null) return depth[m.id];
    let d = 0;
    for (const s of [m.srcA, m.srcB]) if (s && (s.type === 'winner' || s.type === 'loser')) d = Math.max(d, dep(byId[s.ref]) + (byId[s.ref].bye ? 0 : 1));
    return (depth[m.id] = d);
  };
  const levels = {};
  for (const m of bracket) (levels[dep(m)] ??= []).push(m);
  // Les finales en dernier, sur le terrain principal
  let courtIdx = 0;
  for (const d of Object.keys(levels).sort((a, b) => a - b)) {
    // Matchs de classement : des dernières places vers la finale (jouée en dernier, terrain 1)
    const list = levels[d].sort((a, b) => (a.place && b.place ? b.place - a.place : 0) || (a.bracketId === 'main' ? 0 : 1) - (b.bracketId === 'main' ? 0 : 1) || a.id.localeCompare(b.id));
    if (list.every((m) => m.place)) {
      const per = nC, n = list.length, first = n % per || per;
      list.forEach((m, i) => {
        const row = i < first ? 0 : 1 + Math.floor((i - first) / per);
        const col = i < first ? per - first + i : (i - first) % per;
        m.slot = slot + row; m.courtId = courts[per - 1 - col].id;
      });
      slot += Math.ceil(n / per);
      continue;
    }
    courtIdx = 0;
    for (const m of list) {
      if (courtIdx >= nC) { slot++; courtIdx = 0; }
      m.slot = slot; m.courtId = courts[courtIdx++].id;
    }
    slot++;
  }
  if (t.referees === 'teams') assignReferees(t, matches);
  return matches;
}

/**
 * Arbitrage par les équipes au repos : pour chaque match, une équipe libre sur ce créneau
 * (de la même poule si possible), en équilibrant le nombre d'arbitrages.
 */
export function assignReferees(t, matches, onlySlots = null) {
  const confirmed = t.teams.filter((x) => x.status === 'confirmed').map((x) => x.id);
  const poolOf = {};
  for (const m of matches) if (m.phase === 'pool') { poolOf[m.teamA] = m.pool; poolOf[m.teamB] = m.pool; }
  const count = Object.fromEntries(confirmed.map((id) => [id, 0]));
  const bySlot = {};
  for (const m of matches) if (m.phase === 'pool' && m.slot != null) (bySlot[m.slot] ??= []).push(m);
  const playingAt = (s) => new Set((bySlot[s] || []).flatMap((m) => [m.teamA, m.teamB]));
  for (const s of Object.keys(bySlot).map(Number).sort((a, b) => a - b)) {
    if (onlySlots && !onlySlots.includes(s)) { for (const m of bySlot[s]) if (m.referee) count[m.referee] = (count[m.referee] || 0) + 1; continue; }
    const busy = playingAt(s);
    const used = new Set();
    const free = confirmed.filter((id) => !busy.has(id));
    for (const m of bySlot[s]) {
      let cands = confirmed.filter((id) => !busy.has(id) && !used.has(id));
      // Pas assez d'équipes libres (ex. 7 équipes sur 3 terrains) : l'équipe au repos arbitre aussi les autres terrains
      if (!cands.length) cands = free.slice().sort((a, b) => [...bySlot[s]].filter((x) => x.referee === a).length - [...bySlot[s]].filter((x) => x.referee === b).length);
      if (!cands.length) { m.referee = null; continue; }
      const nextBusy = playingAt(s + 1);
      cands.sort((a, b) =>
        (poolOf[a] === m.pool ? 0 : 1) - (poolOf[b] === m.pool ? 0 : 1) ||
        count[a] - count[b] ||
        (nextBusy.has(a) ? 1 : 0) - (nextBusy.has(b) ? 1 : 0));
      m.referee = cands[0]; used.add(cands[0]); count[cands[0]]++;
    }
  }
}

/**
 * Rééquilibrage global (multisport) : recherche par retour arrière d'une affectation
 * des terrains telle que chaque équipe passe au plus ceil(matchs/terrains) fois sur chaque terrain.
 */
function balanceCourts(pool, courts, quick = false) {
  const nC = courts.length;
  if (nC < 2 || nC > 4) return;
  const slots = {};
  for (const m of pool) (slots[m.slot] ??= []).push(m);
  const slotNums = Object.keys(slots).map(Number).sort((a, b) => a - b);
  const base = slotNums.map((k) => slots[k]);
  const games = {};
  for (const m of pool) for (const x of [m.teamA, m.teamB]) games[x] = (games[x] || 0) + 1;
  const cap = Object.fromEntries(Object.entries(games).map(([k, g]) => [k, Math.ceil(g / nC)]));
  const perms = permutations(courts.map((c) => c.id));
  // Recherche avec élagage : équilibre strict des terrains, et le moins possible d'équipes
  // qui rejouent sur le même terrain (donc le même sport) que lors de leur match précédent.
  const search = (list, budget, bound) => {
    const cnt = {};
    const get = (x, c) => cnt[x]?.[c] || 0;
    const add = (x, c, d) => { cnt[x] ??= {}; cnt[x][c] = get(x, c) + d; };
    let bestCost = bound, best = null;
    const result = [];
    const dfs = (i, cost) => {
      if (cost >= bestCost) return;
      if (i === list.length) { bestCost = cost; best = result.map((p) => p.slice()); return; }
      if (--budget < 0 || ((budget & 1023) === 0 && Date.now() > deadline)) { budget = -1; return; }
      const ms = list[i];
      const prevCourt = (team) => {
        for (let k = i - 1; k >= 0 && k >= i - 3; k--) {
          const j = list[k].findIndex((m) => m.teamA === team || m.teamB === team);
          if (j >= 0) return result[k][j];
        }
        return null;
      };
      const prev = ms.map((m) => [prevCourt(m.teamA), prevCourt(m.teamB)]);
      const same = (p) => ms.reduce((n, m, j) => n + (prev[j][0] === p[j]) + (prev[j][1] === p[j]), 0);
      const ordered = perms.map((p) => [same(p), p]).sort((a, b) => a[0] - b[0]);
      for (const [c, p] of ordered) {
        if (budget < 0 || cost + c >= bestCost) break;
        let ok = true;
        for (let j = 0; j < ms.length && ok; j++) {
          const m = ms[j];
          if (get(m.teamA, p[j]) >= cap[m.teamA] || get(m.teamB, p[j]) >= cap[m.teamB]) ok = false;
        }
        if (!ok) continue;
        ms.forEach((m, j) => { add(m.teamA, p[j], 1); add(m.teamB, p[j], 1); });
        result[i] = p;
        dfs(i + 1, cost + c);
        ms.forEach((m, j) => { add(m.teamA, p[j], -1); add(m.teamB, p[j], -1); });
      }
    };
    dfs(0, 0);
    return best ? { cost: bestCost, best } : null;
  };
  // Ordre des rotations : l'ordre d'origine, puis quelques ordres mélangés (même contenu par rotation),
  // en gardant celui qui fait le plus changer les équipes de sport d'un match à l'autre.
  const deadline = Date.now() + (quick ? 40 : 600); // le planning reste instantané, même pour un gros tournoi ; aperçus : au plus vite
  const maxWait = (list) => {
    const last = {}; let w = 0;
    list.forEach((ms, i) => { for (const m of ms) for (const x of [m.teamA, m.teamB]) { if (last[x] != null) w = Math.max(w, i - last[x]); last[x] = i; } });
    return w;
  };
  let pick = search(base, 300000, Infinity), order = base;
  if (!pick) return;
  const rand = rng(base.length * 31 + pool.length);
  for (let it = 0; it < (quick ? 0 : 60) && pick.cost > 0 && Date.now() < deadline; it++) {
    const cand = base.slice();
    for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
    if (maxWait(cand) > maxWait(base)) continue; // pas d'attente plus longue qu'avec l'ordre d'origine
    const r = search(cand, 20000, pick.cost);
    if (r && r.cost < pick.cost) { pick = r; order = cand; }
  }
  order.forEach((ms, i) => ms.forEach((m, j) => { m.slot = slotNums[i]; m.courtId = pick.best[i][j]; }));
}

function permutations(arr) {
  if (arr.length <= 1) return [arr];
  return arr.flatMap((x, i) => permutations([...arr.slice(0, i), ...arr.slice(i + 1)]).map((p) => [x, ...p]));
}

function bestAssignment(chosen, courts, use) {
  if (courts.length > 7) return chosen.map((_, i) => courts[i]);
  let best = null, bestScore = Infinity;
  for (const perm of permutations(courts)) {
    let score = 0;
    chosen.forEach((m, i) => {
      const c = perm[i].id;
      score += (use(m.teamA, c) + 1) ** 2 + (use(m.teamB, c) + 1) ** 2;
    });
    if (score < bestScore) { bestScore = score; best = perm; }
  }
  return best.slice(0, chosen.length);
}

/** Heure d'un créneau. */
export function slotTime(t, slot) {
  const [h, m] = (t.startTime || '09:00').split(':').map(Number);
  const per = (t.slotMinutes || 20);
  let total = h * 60 + m + slot * per;
  for (const b of t.breaks || []) if (slot > b.afterSlot) total += b.minutes;
  total += slotDelay(t, slot);
  total = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- Horaires réels du jour J
const hhmmToMin = (v) => { const [h, m] = String(v || '00:00').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const minToHhmm = (n) => { const x = ((Math.round(n) % 1440) + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
const clockMin = (now) => { const d = new Date(now); return d.getHours() * 60 + d.getMinutes(); };

/** Décalage (min) appliqué à une rotation par les recalages faits pendant le tournoi. */
export function slotDelay(t, slot) {
  return (t.delays || []).reduce((a, d) => a + (slot >= d.fromSlot ? +d.minutes || 0 : 0), 0);
}

/** Première rotation du planning (celle qui fixe l'heure de début réelle). */
export const firstSlot = (t) => { const s = t.matches.filter((m) => m.slot != null && m.status !== 'bye').map((m) => m.slot); return s.length ? Math.min(...s) : null; };

/** Retard (min, négatif = avance) d'une rotation lancée à l'instant `now` par rapport à son heure prévue. */
export function slotLateness(t, slot, now) {
  let d = clockMin(now) - hhmmToMin(slotTime(t, slot));
  if (d > 720) d -= 1440; if (d < -720) d += 1440; // autour de minuit
  return d;
}

/**
 * Change l'heure de début du tournoi : tous les horaires (planning, portail, grand écran) se recalculent.
 * L'heure annoncée au départ est gardée dans plannedStart. resetDelays efface les recalages faits en cours de route.
 */
export function setStartTime(t, hhmm, { resetDelays = false } = {}) {
  if (!/^\d{1,2}:\d{2}$/.test(String(hhmm))) return false;
  t.plannedStart ??= t.startTime;
  t.startTime = minToHhmm(hhmmToMin(hhmm));
  if (resetDelays) t.delays = [];
  return true;
}

/**
 * Lancement de la première rotation : l'heure de début devient l'heure réelle du lancement.
 * Pour une rotation suivante, recale (sur demande) cette rotation et les suivantes sur l'heure réelle.
 */
export function retimeAt(t, slot, now) {
  const late = slotLateness(t, slot, now);
  if (!late) return 0;
  if (slot === firstSlot(t)) setStartTime(t, minToHhmm(hhmmToMin(t.startTime) + late));
  else {
    t.plannedStart ??= t.startTime;
    t.delays = [...(t.delays || []).filter((d) => d.fromSlot !== slot), { fromSlot: slot, minutes: late + (t.delays || []).filter((d) => d.fromSlot === slot).reduce((a, d) => a + d.minutes, 0) }];
  }
  return late;
}

// ---------------------------------------------------------------- Résolution & classements

/** Calcule les classements de poules et résout équipes / vainqueurs de chaque match. */
export function resolve(t, { rawLevels = false } = {}) {
  const byId = Object.fromEntries(t.matches.map((m) => [m.id, m]));
  const standings = {};
  for (const [L, ids] of Object.entries(t.pools || {})) standings[L] = poolStandings(t, L, ids);
  const done = (list) => list.length > 0 && list.every((m) => m.status === 'done');
  const poolDone = {};
  for (const L of Object.keys(t.pools || {})) poolDone[L] = done(t.matches.filter((m) => m.phase === 'pool' && m.pool === L));
  const swiss = t.matches.some((m) => m.phase === 'swiss') ? swissPairings(t) : null;
  if (swiss) { standings.A = swiss.table; poolDone.A = done(t.matches.filter((m) => m.phase === 'swiss')); }

  // Classement transversal (ex. « 2e meilleur 1er de poule ») pour former les poules de niveau
  const cross = {};
  const phase1Done = Object.keys(t.pools || {}).length > 0 && Object.values(poolDone).every(Boolean);
  if ((t.pools2 || t.matches.some((m) => m.srcA?.type === 'cross' || m.srcB?.type === 'cross')) && phase1Done) {
    const maxRank = Math.max(...Object.values(standings).map((r) => r.length));
    for (let rank = 1; rank <= maxRank; rank++) {
      const rows = Object.values(standings).map((r) => r[rank - 1]).filter(Boolean).map((r) => ({ ...r, avg: r.played ? r.rankPts / r.played : 0 }));
      rows.sort((x, y) => y.avg - x.avg || compareRows(x, y));
      rows.forEach((r, i) => { cross[`${rank}:${i + 1}`] = r.team; });
    }
  }
  const members2 = {};
  for (const [P, srcs] of Object.entries(t.pools2 || {})) members2[P] = srcs.map((src) => cross[`${src.rank}:${src.nth}`] || null);
  if (phase1Done && !rawLevels) avoidRematches(t, members2);
  const standings2 = {};
  const pool2Done = {};
  for (const [P, mem] of Object.entries(members2)) {
    const ms = t.matches.filter((m) => m.phase === 'pool2' && m.pool === P);
    pool2Done[P] = mem.every(Boolean) && done(ms);
    if (mem.every(Boolean)) standings2[P] = poolStandings(t, P, mem, ms.filter((m) => m.status === 'done').map((m) => ({ m, a: mem[m.memA], b: mem[m.memB] })));
  }

  const cache = {};
  const fromSrc = (src) => {
    if (!src) return null;
    if (src.type === 'team') return src.id;
    if (src.type === 'bye') return BYE;
    if (src.type === 'pool') return poolDone[src.pool] ? standings[src.pool]?.[src.rank - 1]?.team ?? BYE : null;
    if (src.type === 'pool2') return pool2Done[src.pool] ? standings2[src.pool]?.[src.rank - 1]?.team ?? BYE : null;
    if (src.type === 'cross') return cross[`${src.rank}:${src.nth}`] || null;
    const r = evalM(byId[src.ref]);
    return src.type === 'winner' ? r.winner : r.loser;
  };
  function evalM(m) {
    if (cache[m.id]) return cache[m.id];
    cache[m.id] = { a: null, b: null, winner: null, loser: null }; // garde anti-cycle
    let a, b, referee = m.referee || null;
    if (m.phase === 'pool') { a = m.teamA; b = m.teamB; }
    else if (m.phase === 'pool2') { const mem = members2[m.pool] || []; a = mem[m.memA] || null; b = mem[m.memB] || null; referee = m.refMem != null ? mem[m.refMem] || null : null; }
    else if (m.phase === 'melee') { a = m.teamA; b = m.teamB; }
    else if (m.phase === 'swiss') { const p = swiss?.pairs[m.round]?.[m.memA / 2]; a = m.teamA || p?.[0] || null; b = m.teamB || p?.[1] || null; }
    else { a = fromSrc(m.srcA); b = fromSrc(m.srcB); }
    let winner = null, loser = null, result = null;
    if (a === BYE && b === BYE) { winner = loser = BYE; }
    else if (a === BYE && b) { winner = b; loser = BYE; }
    else if (b === BYE && a) { winner = a; loser = BYE; }
    else if (m.status === 'done' && a && b) {
      result = matchResult(m, scoringFor(t, m));
      if (result.winner === 'A') { winner = a; loser = b; }
      else if (result.winner === 'B') { winner = b; loser = a; }
    }
    return (cache[m.id] = { a, b, winner, loser, result, referee });
  }
  const resolved = {};
  for (const m of t.matches) resolved[m.id] = evalM(m);
  // Revanche de grande finale inutile si le vainqueur des gagnants a gagné
  for (const m of t.matches) if (m.resetOf) {
    const gf = resolved[m.resetOf];
    if (gf.winner && gf.winner === gf.a) resolved[m.id] = { ...resolved[m.id], skip: true, winner: gf.a };
  }
  // Classement final 1..N (format par niveaux)
  let places = null;
  if (t.pools2) {
    places = [];
    for (const m of t.matches.filter((x) => x.bracketId === 'place')) {
      const r = resolved[m.id];
      if (r.winner && r.winner !== BYE) { places[m.place - 1] = r.winner; places[m.place] = r.loser; }
    }
    if (t.directPlaces && pool2Done[t.directPlaces.pool]) standings2[t.directPlaces.pool].forEach((row, i) => { places[t.directPlaces.from - 1 + i] = row.team; });
  }
  return { standings, standings2, members2, resolved, poolDone, pool2Done, places, swiss };
}

/**
 * Poules de niveau : deux poules « jumelles » (N1/N2, N3/N4…) réunissent des équipes de niveau voisin,
 * placées en serpentin. On échange des équipes de même ligne entre les deux jumelles (niveau inchangé)
 * pour que le moins possible d'équipes retrouvent un adversaire déjà joué en brassage.
 * Déterministe : à résultats de brassage égaux, même composition.
 */
export function avoidRematches(t, members2) {
  const met = new Set();
  for (const m of t.matches) if (m.phase === 'pool' && m.teamA && m.teamB) { met.add(`${m.teamA}|${m.teamB}`); met.add(`${m.teamB}|${m.teamA}`); }
  const cost = (list) => { let c = 0; for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (met.has(`${list[i]}|${list[j]}`)) c++; return c; };
  const keys = Object.keys(members2);
  const twin = (P) => { const i = keys.indexOf(P); return i % 2 === 0 ? keys[i + 1] : null; };
  for (const P1 of keys) {
    const P2 = twin(P1);
    if (!P2 || !t.pools2?.[P2]) continue;
    const A = members2[P1], B = members2[P2];
    if (!A.every(Boolean) || !B.every(Boolean)) continue;
    // Lignes du serpentin : position i de la poule 1 ↔ position i de la poule 2 (même rang transversal)
    const n = Math.min(A.length, B.length);
    let best = null;
    for (let mask = 0; mask < 1 << n; mask++) {
      const a = A.slice(), b = B.slice();
      let swaps = 0;
      for (let i = 0; i < n; i++) if (mask & (1 << i)) { [a[i], b[i]] = [b[i], a[i]]; swaps++; }
      const c = cost(a) + cost(b);
      if (!best || c < best.c || (c === best.c && swaps < best.swaps)) best = { c, swaps, a, b };
    }
    members2[P1] = best.a; members2[P2] = best.b;
  }
  return members2;
}

const ratio = (a, b) => (b === 0 ? (a > 0 ? Infinity : 0) : a / b);
function compareRows(x, y) {
  return y.rankPts - x.rankPts || y.won - x.won ||
    ratio(y.setsFor, y.setsAgainst) - ratio(x.setsFor, x.setsAgainst) ||
    (y.ptsFor - y.ptsAgainst) - (x.ptsFor - x.ptsAgainst) ||
    ratio(y.ptsFor, y.ptsAgainst) - ratio(x.ptsFor, x.ptsAgainst);
}

/** Malus par set d'une équipe (ex. équipe sans fille : chaque set démarre à −3), borné de 0 à 20. */
export function setMalusOf(t, id) {
  const v = Math.round(Number(t.teams?.find((x) => x.id === id)?.setMalus) || 0);
  return Math.max(0, Math.min(20, v));
}

/** Score de départ d'un set : 0, ou le malus en négatif pour une équipe pénalisée. */
export function setStart(t, a, b) {
  const ma = setMalusOf(t, a), mb = setMalusOf(t, b);
  return [ma ? -ma : 0, mb ? -mb : 0];
}

/** Points de handicap (négatif) ou de bonus (positif) d'une équipe, bornés à ±999. */
export function handicapOf(t, id) {
  const v = Math.round(Number(t.teams?.find((x) => x.id === id)?.handicap) || 0);
  return Math.max(-999, Math.min(999, v));
}

export function poolStandings(t, L, ids, entries, bonus = {}) {
  const rows = Object.fromEntries(ids.map((id) => [id, { team: id, played: 0, won: 0, drawn: 0, lost: 0, setsFor: 0, setsAgainst: 0, ptsFor: 0, ptsAgainst: 0, rankPts: 0, form: [] }]));
  entries ??= t.matches.filter((m) => m.phase === 'pool' && m.pool === L && m.status === 'done').map((m) => ({ m, a: m.teamA, b: m.teamB }));
  entries = entries.slice().sort((x, y) => (x.m.slot ?? 0) - (y.m.slot ?? 0));
  const h2h = {};
  for (const { m, a: tA, b: tB } of entries) {
    const sc = scoringFor(t, m);
    const res = matchResult(m, sc);
    const A = rows[tA], B = rows[tB];
    if (!A || !B) continue;
    const rule = sc.ranking || 'win3';
    A.played++; B.played++;
    A.setsFor += res.setsA; A.setsAgainst += res.setsB; B.setsFor += res.setsB; B.setsAgainst += res.setsA;
    A.ptsFor += res.ptsA; A.ptsAgainst += res.ptsB; B.ptsFor += res.ptsB; B.ptsAgainst += res.ptsA;
    if (res.winner === 'A') { A.won++; B.lost++; A.form.push('V'); B.form.push('D'); }
    else if (res.winner === 'B') { B.won++; A.lost++; B.form.push('V'); A.form.push('D'); }
    else { A.drawn++; B.drawn++; A.form.push('N'); B.form.push('N'); }
    A.rankPts += m.forfeit === 'A' ? (RANKING_RULES[rule]?.forfeit ?? 0) : rankingPoints(rule, res, 'A');
    B.rankPts += m.forfeit === 'B' ? (RANKING_RULES[rule]?.forfeit ?? 0) : rankingPoints(rule, res, 'B');
    h2h[`${tA}|${tB}`] = res.winner === 'A' ? tA : res.winner === 'B' ? tB : null;
    h2h[`${tB}|${tA}`] = h2h[`${tA}|${tB}`];
  }
  const list = Object.values(rows);
  // Handicap (ou bonus) fixé par l'organisateur : s'ajoute aux points du classement, peut rendre le total négatif.
  for (const r of list) {
    const h = handicapOf(t, r.team);
    if (h) { r.handicap = h; r.rankPts += h; }
    // ronde suisse : une équipe exemptée d'une ronde marque les points d'une victoire
    if (bonus[r.team]) { r.byes = bonus[r.team].n; r.rankPts += bonus[r.team].pts; }
  }
  list.sort((x, y) =>
    y.rankPts - x.rankPts ||
    y.won - x.won ||
    ratio(y.setsFor, y.setsAgainst) - ratio(x.setsFor, x.setsAgainst) ||
    ratio(y.ptsFor, y.ptsAgainst) - ratio(x.ptsFor, x.ptsAgainst) ||
    (h2h[`${x.team}|${y.team}`] === y.team ? 1 : h2h[`${x.team}|${y.team}`] === x.team ? -1 : 0) ||
    ids.indexOf(x.team) - ids.indexOf(y.team));
  list.forEach((r, i) => { r.rank = i + 1; r.form = r.form.slice(-5); });
  return list;
}

/** Libellé d'une source non résolue (« 1er poule A », « Vainqueur Demi 1 »…). */
export function sourceLabel(t, src) {
  if (!src) return 'À définir';
  if (src.type === 'pool') return t.format?.type === 'roundrobin' || t.format?.type === 'swiss' ? `${src.rank}${src.rank === 1 ? 'er' : 'e'} du classement` : `${src.rank}${src.rank === 1 ? 'er' : 'e'} poule ${src.pool}`;
  if (src.type === 'bye') return 'Exempt';
  if (src.type === 'pool2') return `${src.rank}${src.rank === 1 ? 'er' : 'e'} niveau ${src.pool.slice(1)}`;
  if (src.type === 'cross') return `${src.nth === 1 ? 'Meilleur' : `${src.nth}e meilleur`} ${src.rank}${src.rank === 1 ? 'er' : 'e'}`;
  if (src.type === 'team') return t.teams.find((x) => x.id === src.id)?.name || '?';
  const ref = t.matches.find((m) => m.id === src.ref);
  const lbl = ref ? `${ref.label}${ref.side !== 'GF' && sameLabelCount(t, ref) > 1 ? ' ' + (ref.index + 1) : ''}` : '?';
  return `${src.type === 'winner' ? 'Vainq.' : 'Perd.'} ${lbl}`;
}

function sameLabelCount(t, ref) { return t.matches.filter((m) => m.label === ref.label && m.bracketId === ref.bracketId).length; }

/** Classement final (après phases finales) — utile pour le podium. */
export function finalPodium(t, resolved) {
  if (t.format?.type === 'melee') return []; // podium individuel : voir meleeStandings
  if (t.endedEarly) return earlyRanking(t).filter((r) => r.played).slice(0, 3).map((r) => r.team);
  const main = t.matches.filter((m) => m.phase === 'bracket' && m.bracketId === 'main');
  if (!main.length) {
    const st = Object.values(resolve(t).standings)[0];
    return st && t.matches.every((m) => m.status === 'done' || m.status === 'bye') ? st.slice(0, 3).map((r) => r.team) : [];
  }
  const gf2 = main.find((m) => m.resetOf);
  const gf = main.find((m) => m.side === 'GF' && !m.resetOf);
  let final = gf2 && !resolved[gf2.id]?.skip ? gf2 : gf;
  if (!final) final = main.filter((m) => m.side === 'W' && !m.id.endsWith('3P')).sort((a, b) => b.round - a.round)[0];
  const r = resolved[final.id];
  if (!r?.winner || r.winner === BYE) return [];
  const third = main.find((m) => m.id.endsWith('3P'));
  const lfinal = main.filter((m) => m.side === 'L').sort((a, b) => b.round - a.round)[0];
  const thirdTeam = third ? resolved[third.id]?.winner : lfinal ? resolved[lfinal.id]?.loser : null;
  return [r.winner, final.resetOf || gf2 === final ? (r.loser) : r.loser, thirdTeam].filter((x) => x && x !== BYE);
}

// ---------------------------------------------------------------- Création de tournoi

export function newTournament(over = {}) {
  const t = {
    id: uid(6),
    name: 'Nouveau tournoi',
    date: new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10),
    startTime: '09:30',
    slotMinutes: 20,
    breaks: [],
    venue: '',
    address: '',
    organizer: '',
    contact: '',
    description: '',
    tagline: '',
    theme: '#1E3F94',
    courts: [
      { id: 'c1', name: 'Terrain 1', sport: 'volley', color: COURT_COLORS[0], token: uid(10) },
      { id: 'c2', name: 'Terrain 2', sport: 'volley', color: COURT_COLORS[1], token: uid(10) },
    ],
    format: { type: 'pools', pools: 4, qualifiers: 2, finals: 'single', thirdPlace: true, consolation: false, pinPoolsToCourts: false },
    scoring: { ...SCORING_PRESETS['volley-1x25'], preset: 'volley-1x25' },
    finalsScoring: null,
    registration: { open: true, maxTeams: 16, minPlayers: 4, maxPlayers: 8, fee: 0, paymentUrl: '', paymentProvider: 'helloasso', deadline: '', requireValidation: false },
    social: { facebook: '', instagram: '', website: '' },
    charity: { enabled: false, label: '', goal: 0, raised: 0, payUrl: '', payPhone: '', payee: '' },
    teams: [],
    matches: [],
    pools: {},
    scoreValidation: false,
    openScoring: true, // tournoi convivial : les joueurs saisissent les scores sans code
    timerControl: 'organizer', // les chronos des matchs au temps sont lancés par l'organisation
    referees: 'teams',
    volunteerPin: pin4(),
    announcements: [],
    buvette: [],
    pointsCards: true,
    cardPacks: [{ price: 5, points: 6 }, { price: 10, points: 12 }, { price: 20, points: 25 }],
    cards: [],
    sponsors: [],
    infos: '',
    status: 'draft',
    adminPin: adminPin(),
    version: 1,
    createdAt: new Date().toISOString(),
    ...over,
  };
  return t;
}

/** Code à 4 chiffres (1000-9999), tiré par le générateur cryptographique quand il existe : impossible à deviner d'après les précédents. */
export const pin4 = () => {
  const c = globalThis.crypto;
  if (c?.getRandomValues) { const b = c.getRandomValues(new Uint32Array(1)); return String(1000 + (b[0] % 9000)); }
  return String(1000 + Math.floor(Math.random() * 9000));
};

/** Code organisateur : 6 chiffres (900 000 possibilités) pour qu'il ne puisse pas être trouvé en essayant. */
export const adminPin = () => {
  const c = globalThis.crypto;
  if (c?.getRandomValues) { const b = c.getRandomValues(new Uint32Array(1)); return String(100000 + (b[0] % 900000)); }
  return String(100000 + Math.floor(Math.random() * 900000));
};

/** Codes qui ouvrent un rôle dans ce tournoi (bénévole, buvette, équipes). */
const rolePins = (t) => new Set([t.volunteerPin, t.buvettePin, ...(t.teams || []).map((x) => x?.pin)].filter((p) => p != null && p !== '').map(String));

/** Nouveau code à 4 chiffres qu'aucun rôle du tournoi n'utilise encore (6 chiffres si les 4 chiffres sont saturés). */
export function freshPin(t, taken = rolePins(t)) {
  for (let i = 0; i < 400; i++) { const p = pin4(); if (!taken.has(p)) return p; }
  for (;;) { const p = adminPin(); if (!taken.has(p)) return p; }
}

/**
 * Deux rôles ne partagent jamais un code : un code est vérifié d'abord comme code bénévole, puis comme code
 * de la première équipe trouvée, donc une équipe au code identique aurait les droits du bénévole ou d'une autre
 * équipe. Garde le premier détenteur (bénévole et buvette d'abord, puis l'ordre des équipes) et redonne un
 * code aux équipes suivantes. Renvoie les équipes dont le code a changé.
 */
export function dedupePins(t) {
  const taken = new Set();
  const changed = [];
  // Codes bénévole et buvette : choisis par l'organisation, ils ne bougent pas (un code buvette égal au code
  // bénévole donne seulement la caisse aux bénévoles, qui l'ont déjà).
  for (const k of ['volunteerPin', 'buvettePin']) if (t[k] != null && t[k] !== '') taken.add(String(t[k]));
  for (const x of t.teams || []) {
    if (!x || x.pin == null || x.pin === '') continue;
    if (taken.has(String(x.pin))) { x.pin = freshPin(t, new Set([...rolePins(t), ...taken])); changed.push({ role: 'team', id: x.id, name: x.name }); }
    taken.add(String(x.pin));
  }
  return changed;
}

export function makeTeam(name, over = {}) {
  return { id: uid(6), pin: pin4(), level: 2, name, captain: '', email: '', phone: '', players: [], status: 'confirmed', payment: 'unpaid', checkedIn: false, source: 'admin', createdAt: new Date().toISOString(), ...over };
}

/** (Re)génère le calendrier d'un tournoi — renvoie le tournoi modifié (copie superficielle). */
export function buildSchedule(t, opts) {
  if (t.format?.type === 'melee') {
    const { matches, melee } = buildMelee(t, opts || {});
    return { ...t, matches, melee, pools: {}, pools2: null, directPlaces: null, scheduledAt: new Date().toISOString(), scheduledFormat: formatKey(t) };
  }
  const { matches, pools, pools2 = null, directPlaces = null } = generateMatches(t);
  schedule(t, matches, opts);
  return { ...t, matches, pools, pools2, directPlaces, scheduledAt: new Date().toISOString(), scheduledFormat: formatKey(t) };
}

/** Statistiques de planning pour l'aperçu (durée, matchs par équipe, attente max...). */
export function scheduleStats(t) {
  const playable = t.matches.filter((m) => m.status !== 'bye');
  const slots = Math.max(0, ...playable.map((m) => m.slot ?? 0)) + (playable.length ? 1 : 0);
  const perTeam = {}, courtPerTeam = {};
  for (const m of playable.filter((x) => x.phase === 'pool')) for (const id of [m.teamA, m.teamB]) {
    perTeam[id] = (perTeam[id] || 0) + 1;
    (courtPerTeam[id] ??= {})[m.courtId] = (courtPerTeam[id][m.courtId] || 0) + 1;
  }
  // ronde suisse : chacun joue une fois par ronde, sauf les exemptés (nombre impair)
  const sw = playable.filter((x) => x.phase === 'swiss');
  if (sw.length) {
    const ids = t.pools?.A || [], R = Math.max(...sw.map((m) => m.round));
    ids.forEach((id, i) => { perTeam[id] = R - (ids.length % 2 && i >= ids.length - R ? 1 : 0); });
  }
  return { matches: playable.length, slots, end: slotTime(t, slots), perTeam, courtPerTeam };
}

/**
 * Équipe en retard : décale son prochain match en l'échangeant avec un match plus tardif
 * (même phase, pas encore joué) qui ne crée aucun conflit. Renvoie {moved:[...]} ou {error}.
 */
export function postponeTeam(t, teamId, { minDelay = 1 } = {}) {
  const { resolved } = resolve(t);
  const teamsOf = (m) => [resolved[m.id]?.a, resolved[m.id]?.b].filter(Boolean);
  const playing = (slot, except) => new Set(t.matches.filter((m) => m.slot === slot && m !== except && m.status !== 'bye').flatMap(teamsOf));
  const mine = t.matches.filter((m) => m.status === 'scheduled' && teamsOf(m).includes(teamId)).sort((a, b) => a.slot - b.slot);
  const m1 = mine[0];
  if (!m1) return { error: 'Cette équipe n’a plus de match à venir' };
  const live = t.matches.filter((m) => m.status === 'live' || m.status === 'done').map((m) => m.slot);
  const cands = t.matches
    .filter((m) => m !== m1 && m.status === 'scheduled' && m.phase === m1.phase && m.slot >= m1.slot + minDelay && teamsOf(m).length === 2 && !teamsOf(m).includes(teamId))
    .sort((a, b) => a.slot - b.slot || (a.courtId === m1.courtId ? -1 : 1));
  for (const m2 of cands) {
    const at1 = playing(m1.slot, m1), at2 = playing(m2.slot, m2);
    if (teamsOf(m2).some((x) => at1.has(x))) continue; // les équipes de m2 sont libres au créneau de m1 ?
    if (teamsOf(m1).some((x) => at2.has(x))) continue; // et celles de m1 au créneau de m2 ?
    if (live.includes(m1.slot) && t.matches.some((m) => m.slot === m1.slot && m.courtId === m1.courtId && m !== m1 && m.status !== 'scheduled')) continue;
    const s1 = m1.slot, c1 = m1.courtId;
    m1.slot = m2.slot; m1.courtId = m2.courtId;
    m2.slot = s1; m2.courtId = c1;
    if (t.referees === 'teams') assignReferees(t, t.matches, [m1.slot, m2.slot]);
    return { moved: [m1.id, m2.id], from: s1, to: m1.slot };
  }
  // Sinon : échanger toute la rotation avec une rotation plus tardive où l'équipe est au repos
  const slotMs = (x) => t.matches.filter((m) => m.slot === x && m.status !== 'bye');
  const untouched = (x) => slotMs(x).length > 0 && slotMs(x).every((m) => m.status === 'scheduled' && m.phase === m1.phase);
  if (untouched(m1.slot)) {
    const slots = [...new Set(t.matches.map((m) => m.slot).filter((x) => x != null && x > m1.slot))].sort((a, b) => a - b);
    for (const s2 of slots) {
      if (!untouched(s2) || slotMs(s2).some((m) => teamsOf(m).includes(teamId) || teamsOf(m).length < 2)) continue;
      const s1 = m1.slot;
      const A = slotMs(s1), Bm = slotMs(s2);
      A.forEach((m) => { m.slot = s2; });
      Bm.forEach((m) => { m.slot = s1; });
      return { moved: [...A, ...Bm].map((m) => m.id), from: s1, to: s2, rotation: true };
    }
  }
  // Dernier recours : premier terrain libre plus tard où les deux équipes sont libres, sinon une rotation de plus en fin de phase
  const courts = t.courts.filter((c) => c.active !== false).map((c) => c.id);
  const phaseSlots = t.matches.filter((m) => m.phase === m1.phase && m.slot != null).map((m) => m.slot);
  const lastPhase = Math.max(...phaseSlots);
  for (let s2 = m1.slot + minDelay; s2 <= lastPhase; s2++) {
    const used = t.matches.filter((m) => m.slot === s2).map((m) => m.courtId);
    const free = courts.find((c) => !used.includes(c));
    if (!free || teamsOf(m1).some((x) => playing(s2, m1).has(x))) continue;
    const from = m1.slot;
    m1.slot = s2; m1.courtId = free;
    return { moved: [m1.id], from, to: s2 };
  }
  const from = m1.slot;
  for (const m of t.matches) if (m.slot != null && m.slot > lastPhase) m.slot++;
  m1.slot = lastPhase + 1; m1.courtId = courts[0];
  return { moved: [m1.id], from, to: m1.slot, appended: true };
}

// ---------------------------------------------------------------- Variété des sports (multisport)
// Coût global d'un planning de championnat : on veut que chaque équipe change de sport d'un match à
// l'autre, répartisse ses matchs entre les sports, et ne rejoue pas un adversaire dans le même sport.
const W_PAIR_SPORT = 100, W_CONSEC = 10, W_BAL = 4, W_GAP = 8;

function sportKeyOf(t) {
  const courts = t.courts || [];
  const multi = new Set(courts.map((c) => c.sport || 'volley')).size > 1;
  const map = Object.fromEntries(courts.map((c) => [c.id, multi ? c.sport || 'volley' : c.id]));
  return (courtId) => map[courtId] ?? courtId;
}

function sportCost(list, key) {
  const seq = {}, use = {}, pairs = {}, at = {};
  let cost = 0;
  for (const m of list.slice().sort((x, y) => x.slot - y.slot)) {
    const s = key(m.courtId);
    for (const x of [m.teamA, m.teamB]) {
      if (seq[x] === s) cost += W_CONSEC;
      seq[x] = s;
      if (at[x] != null && m.slot - at[x] > 2) cost += W_GAP * (m.slot - at[x] - 2) ** 2; // deux repos de suite ou plus
      at[x] = m.slot;
      const u = (use[x] ??= {});
      u[s] = (u[s] || 0) + 1;
      cost += W_BAL * (2 * u[s] - 1); // somme des carrés, calculée au fil de l'eau
    }
    const k = (m.teamA < m.teamB ? m.teamA + '|' + m.teamB : m.teamB + '|' + m.teamA) + '|' + s;
    if (pairs[k]) cost += W_PAIR_SPORT;
    pairs[k] = 1;
  }
  return cost;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}

/** Rotations de championnat pas encore commencées (tous leurs matchs « à jouer »). */
function openPoolSlots(t) {
  const bySlot = {};
  for (const m of t.matches) if (m.slot != null && m.status !== 'bye') (bySlot[m.slot] ??= []).push(m);
  return Object.keys(bySlot).map(Number).filter((sl) => bySlot[sl].every((m) => m.phase === 'pool' && m.status === 'scheduled' && !m.timer)).sort((a, b) => a - b);
}

/**
 * Varie les sports des rotations à venir (pas encore lancées) : les matchs peuvent changer de terrain
 * dans leur rotation, et deux rotations à venir peuvent échanger leur place, pour que chaque équipe
 * change de sport d'un match à l'autre et ne rejoue pas un adversaire dans le même sport, sans créer
 * de longues attentes. Matchs joués ou en cours : jamais touchés. Un changement n'est gardé que s'il améliore.
 * Renvoie { courts: matchs changés de terrain, slots: matchs changés d'horaire }.
 */
export function optimizeSports(t, slots = openPoolSlots(t)) {
  const none = { courts: 0, slots: 0 };
  if (t.format?.pinPoolsToCourts) return none;
  const courts = t.courts.filter((c) => c.active !== false).map((c) => c.id);
  if (courts.length < 2 || courts.length > 6) return none;
  const key = sportKeyOf(t);
  const pool = t.matches.filter((m) => m.phase === 'pool' && m.slot != null && m.status !== 'bye');
  const orig = new Map(pool.map((m) => [m, [m.courtId, m.slot]]));
  const perms = permutations(courts);
  let best = sportCost(pool, key);
  for (let pass = 0; pass < 4; pass++) {
    let improved = false;
    // échanges de rotations à venir (même contenu, horaires échangés)
    for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) {
      const A = pool.filter((m) => m.slot === slots[i]), B = pool.filter((m) => m.slot === slots[j]);
      A.forEach((m) => { m.slot = slots[j]; }); B.forEach((m) => { m.slot = slots[i]; });
      const c = sportCost(pool, key);
      if (c < best) { best = c; improved = true; } else { A.forEach((m) => { m.slot = slots[i]; }); B.forEach((m) => { m.slot = slots[j]; }); }
    }
    // terrains dans chaque rotation à venir
    for (const sl of slots) {
      const ms = pool.filter((m) => m.slot === sl);
      if (!ms.length || ms.length > courts.length) continue;
      const cur = ms.map((m) => m.courtId);
      let bestPerm = null;
      for (const p of perms) {
        ms.forEach((m, i) => { m.courtId = p[i]; });
        const c = sportCost(pool, key);
        if (c < best) { best = c; bestPerm = p.slice(0, ms.length); }
      }
      ms.forEach((m, i) => { m.courtId = bestPerm ? bestPerm[i] : cur[i]; });
      if (bestPerm) improved = true;
    }
    if (!improved) break;
  }
  const moved = { courts: 0, slots: 0 };
  for (const m of pool) { const [c, sl] = orig.get(m); if (c !== m.courtId) moved.courts++; if (sl !== m.slot) moved.slots++; }
  if (moved.slots && t.referees === 'teams') assignReferees(t, t.matches, slots);
  return moved;
}

/**
 * Ajoute n rotations à la fin du championnat (phase de poule), pendant le tournoi, sans toucher
 * aux matchs existants : les rotations suivantes (phases finales) et les pauses sont décalées.
 * Chaque nouvelle rotation est choisie parmi de nombreux essais : priorité aux équipes qui ont le
 * moins joué ou attendent depuis longtemps, adversaire le moins rencontré, et surtout changement
 * de sport et jamais (si possible) un adversaire déjà rencontré dans ce sport.
 * Renvoie { added: [slots], matches: n } ou { error }.
 */
export function addRotations(t, n) {
  n = Math.max(1, Math.min(10, Math.round(+n || 1)));
  const pool = t.matches.filter((m) => m.phase === 'pool' && m.slot != null);
  if (!pool.length || !t.pools) return { error: 'Pas de championnat ou de poules auxquels ajouter des rotations' };
  const last = Math.max(...pool.map((m) => m.slot));
  if (t.matches.some((m) => m.slot != null && m.slot > last && m.status !== 'scheduled' && m.status !== 'bye')) return { error: 'La phase suivante a déjà commencé : impossible d’ajouter des rotations de championnat' };
  // suspense déjà commencé : il reste en place, même si les dernières rotations s'éloignent
  const sus = rankingSuspense(t);
  if (sus.reached) (t.suspense ??= {}).lockedFrom = sus.from;
  const courts = t.courts.filter((c) => c.active !== false);
  if (!courts.length) return { error: 'Aucun terrain actif' };
  const conf = new Set(t.teams.filter((x) => x.status === 'confirmed').map((x) => x.id));
  const poolOf = {};
  for (const [L, ids] of Object.entries(t.pools)) for (const id of ids) if (conf.has(id)) poolOf[id] = L;
  const ids = Object.keys(poolOf);
  if (ids.length < 2) return { error: 'Pas assez d’équipes' };
  // Décale tout ce qui suit le championnat (phases finales), ainsi que les pauses et retards au-delà
  for (const m of t.matches) if (m.slot != null && m.slot > last) m.slot += n;
  for (const b of t.breaks || []) if (b.afterSlot >= last) b.afterSlot += n;
  for (const d of t.delays || []) if (d.fromSlot > last) d.fromSlot += n;
  const key = sportKeyOf(t);
  const plan = pool.filter((m) => m.status !== 'bye' && m.teamA in poolOf && m.teamB in poolOf);
  const games = Object.fromEntries(ids.map((id) => [id, 0]));
  const lastAt = Object.fromEntries(ids.map((id) => [id, -1]));
  const met = {};
  const pk = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  for (const m of plan) {
    for (const x of [m.teamA, m.teamB]) { games[x]++; lastAt[x] = Math.max(lastAt[x], m.slot); }
    met[pk(m.teamA, m.teamB)] = (met[pk(m.teamA, m.teamB)] || 0) + 1;
  }
  const W_MET = 30, W_GAMES = 25, W_WAIT = 15;
  const nC = courts.length;
  const perms = nC <= 6 ? permutations(courts.map((c) => c.id)) : null;
  const maxRound = Math.max(0, ...pool.map((m) => m.round || 0));
  const added = [];
  let count = 0;
  for (let k = 1; k <= n; k++) {
    const slot = last + k;
    const rand = rng(slot * 7919 + ids.length);
    const base = sportCost(plan, key);
    let best = null;
    for (let it = 0; it < 250; it++) {
      // 1) appariements : équipes prioritaires d'abord (moins de matchs, plus longue attente), avec un peu de hasard
      const order = ids.slice().sort((a, b) => (games[a] - games[b]) * 10 + (lastAt[a] - lastAt[b]) + (rand() - 0.5) * (it ? 6 : 0));
      const busy = new Set(), pairs = [];
      for (const a of order) {
        if (pairs.length >= nC) break;
        if (busy.has(a)) continue;
        const cands = order.filter((b) => b !== a && !busy.has(b) && poolOf[b] === poolOf[a]);
        if (!cands.length) continue;
        cands.sort((x, y) => (met[pk(a, x)] || 0) - (met[pk(a, y)] || 0) + (rand() - 0.5) * (it ? 1.2 : 0));
        pairs.push([a, cands[0]]); busy.add(a); busy.add(cands[0]);
      }
      if (!pairs.length) break;
      // 2) terrains : la meilleure permutation pour la variété des sports
      let bestC = null, bestCost = Infinity;
      const tryP = (p) => {
        const extra = pairs.map(([a, b], i) => ({ teamA: a, teamB: b, slot, courtId: p[i] }));
        const c = sportCost([...plan, ...extra], key) - base;
        if (c < bestCost) { bestCost = c; bestC = p.slice(0, pairs.length); }
      };
      if (perms) perms.forEach(tryP); else tryP(courts.map((c) => c.id));
      // 3) équité : jouer les équipes en retard de matchs, ne pas laisser attendre trop longtemps
      let fair = 0;
      for (const [a, b] of pairs) fair += W_GAMES * (games[a] + games[b]) + W_MET * (met[pk(a, b)] || 0);
      for (const x of ids) if (!busy.has(x)) fair += W_WAIT * Math.max(0, slot - 1 - lastAt[x]) ** 1.5;
      const total = bestCost + fair;
      if (!best || total < best.total) best = { total, pairs, courts: bestC };
    }
    if (!best) break;
    best.pairs.forEach(([a, b], i) => {
      const m = { id: `X${slot + 1}-${i + 1}-${uid(3)}`, phase: 'pool', pool: poolOf[a], round: maxRound + k, teamA: a, teamB: b,
        slot, courtId: best.courts[i], token: uid(10), sets: [], status: 'scheduled', added: true };
      t.matches.push(m); plan.push(m);
      for (const x of [a, b]) { games[x]++; lastAt[x] = slot; }
      met[pk(a, b)] = (met[pk(a, b)] || 0) + 1;
      count++;
    });
    added.push(slot);
  }
  if (t.referees === 'teams' && added.length) assignReferees(t, t.matches, added);
  return { added, matches: count };
}

// ---------------------------------------------------------------- Rotations chronométrées (gérées par l'organisation)

/**
 * Suspense : le classement se cache pendant les dernières rotations du championnat, jusqu'à l'annonce.
 * Réglages t.suspense = { enabled (par défaut oui), slots (4), portal (aussi chez les joueurs), revealed }.
 * Renvoie { hidden, from } : from = première rotation masquée (numéro interne de créneau).
 */
export function rankingSuspense(t) {
  const s = t.suspense || {};
  const n = Math.max(1, Math.min(20, Math.round(+s.slots || 4)));
  const slots = [...new Set(t.matches.filter((m) => (m.phase === 'pool' || m.phase === 'pool2' || m.phase === 'swiss' || m.phase === 'melee') && m.slot != null).map((m) => m.slot))].sort((a, b) => a - b);
  if (s.enabled === false || !slots.length) return { hidden: false, from: null, n };
  let from = slots[Math.max(0, slots.length - n)];
  if (Number.isFinite(+s.lockedFrom) && s.lockedFrom !== null) from = Math.min(from, +s.lockedFrom);
  const reached = t.matches.some((m) => m.slot != null && m.slot >= from && (m.status === 'live' || m.status === 'done'));
  return { hidden: reached && !s.revealed, from, n, reached };
}

/** Rotation en cours : la première qui a encore un match à jouer. */
export function currentSlot(t) {
  const open = t.matches.filter((m) => m.slot != null && (m.status === 'scheduled' || m.status === 'live'));
  return open.length ? Math.min(...open.map((m) => m.slot)) : null;
}

/** Lance tous les matchs prêts d'une rotation, chronos synchronisés sur le même départ. */
export function startRotation(t, slot, now) {
  const { resolved } = resolve(t);
  const started = [];
  // Un match déjà commencé par les joueurs (points marqués avant le signal) démarre aussi son chrono :
  // ses points sont gardés, seul le temps part de maintenant, comme sur les autres terrains.
  for (const m of t.matches.filter((x) => x.slot === slot && (x.status === 'scheduled' || (x.status === 'live' && !x.timer)))) {
    const r = resolved[m.id];
    if (m.phase === 'swiss' && r.a && r.b) { m.teamA ||= r.a; m.teamB ||= r.b; }
    if (!r.a || !r.b || r.a === BYE || r.b === BYE) continue;
    m.status = 'live';
    m.startedAt ||= new Date(now).toISOString();
    if (!m.sets?.length) m.sets = [setStart(t, r.a, r.b)];
    if (scoringFor(t, m).mode === 'time') m.timer = { running: true, elapsed: 0, since: now };
    started.push(m.id);
  }
  return started;
}

/** Pause ou reprise des chronos d'une rotation. */
export function toggleRotation(t, slot, now, run) {
  for (const m of t.matches.filter((x) => x.slot === slot && x.status === 'live' && x.timer)) {
    const tm = m.timer;
    if (run && !tm.running) m.timer = { running: true, elapsed: tm.elapsed, since: now };
    if (!run && tm.running) m.timer = { running: false, elapsed: tm.elapsed + now - tm.since, since: 0 };
  }
}

/** Archive (ou désarchive) un tournoi : il reste consultable, les inscriptions sont fermées. */
export function setArchived(t, on) {
  t.archived = !!on;
  if (on) { t.archivedAt = new Date().toISOString(); t.registration ??= {}; t.registration.wasOpen = !!t.registration.open; t.registration.open = false; }
  else { delete t.archivedAt; if (t.registration?.wasOpen) t.registration.open = true; if (t.registration) delete t.registration.wasOpen; }
  return t;
}

const ROUND_SHORT = { 'Quart de finale': '1/4 de finale', 'Demi-finale': '1/2 finale', '8e de finale': '1/8 de finale', '16e de finale': '1/16 de finale' };
/**
 * Titre d'une rotation : « Rotation 5 » pendant les poules ; en phase finale, le nom du tour
 * (« 1/4 de finale », « 1/2 finale », « Finale · Match pour la 3e place »…).
 */
export function slotTitle(t, slot) {
  const ms = t.matches.filter((m) => m.slot === slot && m.status !== 'bye');
  if (ms.length && ms.every((m) => m.phase === 'swiss')) return `Ronde ${ms[0].round}${ms.some((m) => m.round === ms[0].round && t.matches.some((x) => x.phase === 'swiss' && x.round === ms[0].round && x.slot !== slot)) ? ` (${t.matches.filter((x) => x.phase === 'swiss' && x.round === ms[0].round).map((x) => x.slot).filter((v, i, arr) => arr.indexOf(v) === i).sort((x, y) => x - y).indexOf(slot) + 1})` : ''}`;
  if (!ms.length || ms.some((m) => m.phase !== 'bracket')) return `Rotation ${slot + 1}`;
  const names = [], places = [];
  for (const m of ms) {
    const pl = /^Places (\d+)-(\d+)$/.exec(m.label || '');
    if (pl) { places.push(+pl[1], +pl[2]); continue; }
    const l = ROUND_SHORT[m.label] || (m.label === 'Match pour la 3e place' ? '3e place' : m.label) || '';
    if (l && !names.includes(l)) names.push(l);
  }
  if (places.length) names.push(places.length > 2 ? `Places ${Math.min(...places)} à ${Math.max(...places)}` : `Places ${places[0]}-${places[1]}`);
  return names.join(' · ') || `Rotation ${slot + 1}`;
}

/** Phase finale : la rotation ne contient que des matchs de tableau. */
export const isFinalsSlot = (t, slot) => { const ms = t.matches.filter((m) => m.slot === slot && m.status !== 'bye'); return ms.length > 0 && ms.every((m) => m.phase === 'bracket'); };

// ---------------------------------------------------------------- Fin anticipée (« Terminer maintenant »)

/**
 * Classement arrêté : quand le tournoi s'arrête avant la fin (horaire dépassé, salle à rendre…).
 * Chaque équipe est classée sur tous les matchs qu'elle a joués, toutes phases confondues,
 * selon les critères FIVB ramenés à la moyenne par match (certaines équipes ont pu jouer un match de plus) :
 *  0. le tour atteint en phase finale (ou la poule de niveau) passe avant tout ;
 *  1. points au classement par match ; 2. victoires par match ; 3. quotient de sets ;
 *  4. quotient de points ; 5. confrontation directe ; 6. tête de série.
 * Renvoie les lignes [{ team, rank, played, won, lost, rankPts, avgPts, setsFor, …, stage }].
 */
export function earlyRanking(t, R = resolve(t)) {
  const { resolved, members2 = {} } = R;
  const real = (id) => id && id !== BYE;
  const seed = seededIds(t);
  const ids = [];
  const add = (id) => { if (real(id) && !ids.includes(id)) ids.push(id); };
  for (const m of t.matches) { add(resolved[m.id]?.a); add(resolved[m.id]?.b); }
  if (!ids.length) seed.forEach(add);
  ids.sort((a, b) => (seed.indexOf(a) + 1 || 1e3) - (seed.indexOf(b) + 1 || 1e3));
  const entries = t.matches.filter((m) => m.status === 'done' && real(resolved[m.id]?.a) && real(resolved[m.id]?.b))
    .map((m) => ({ m, a: resolved[m.id].a, b: resolved[m.id].b }));
  const rows = poolStandings(t, '_all', ids, entries);
  const h2h = {};
  for (const { m, a, b } of entries) {
    const w = resolved[m.id].winner;
    if (real(w)) { h2h[`${a}|${b}`] = w; h2h[`${b}|${a}`] = w; }
  }
  // Tour atteint : dans le tableau principal, 1 + nombre de tours franchis ; en poules de niveau, le niveau.
  const main = t.matches.filter((m) => m.phase === 'bracket' && m.bracketId === 'main');
  const levels = Object.keys(members2);
  const stage = (id) => {
    if (main.length) {
      const inMain = main.some((m) => resolved[m.id]?.a === id || resolved[m.id]?.b === id);
      return inMain ? 1 + main.filter((m) => !m.id.endsWith('3P') && resolved[m.id]?.winner === id).length : 0;
    }
    const lv = levels.findIndex((P) => (members2[P] || []).includes(id));
    return lv < 0 ? 0 : levels.length - lv;
  };
  for (const r of rows) {
    r.stage = stage(r.team);
    r.avgPts = r.played ? r.rankPts / r.played : (r.handicap || 0) - 1e6;
    r.avgWon = r.played ? r.won / r.played : 0;
  }
  rows.sort((x, y) =>
    y.stage - x.stage ||
    y.avgPts - x.avgPts ||
    y.avgWon - x.avgWon ||
    ratio(y.setsFor, y.setsAgainst) - ratio(x.setsFor, x.setsAgainst) ||
    ratio(y.ptsFor, y.ptsAgainst) - ratio(x.ptsFor, x.ptsAgainst) ||
    (h2h[`${x.team}|${y.team}`] === y.team ? 1 : h2h[`${x.team}|${y.team}`] === x.team ? -1 : 0) ||
    ids.indexOf(x.team) - ids.indexOf(y.team));
  rows.forEach((r, i) => { r.rank = i + 1; r.avgPts = r.played ? r.avgPts : 0; });
  return rows;
}

/** Les critères du classement arrêté, à afficher tels quels. */
export const EARLY_RULES = [
  'Le tour atteint en phase finale (ou le niveau) passe avant tout',
  'Points au classement par match joué',
  'Victoires par match joué',
  'Quotient de sets (gagnés ÷ perdus)',
  'Quotient de points (marqués ÷ encaissés)',
  'Confrontation directe',
];

/**
 * Termine le tournoi maintenant : les matchs pas encore joués (ou en cours, non validés) sont annulés,
 * le classement arrêté devient le classement final. Réversible avec resumeTournament.
 * Renvoie le nombre de matchs annulés.
 */
export function finishNow(t, now = Date.now()) {
  let n = 0;
  for (const m of t.matches) {
    if (m.status !== 'scheduled' && m.status !== 'live') continue;
    const tm = m.timer;
    m.cancelled = { from: m.status, timer: tm ? { running: false, elapsed: tm.running ? tm.elapsed + now - tm.since : tm.elapsed, since: 0 } : null };
    m.status = 'cancelled';
    if (tm) m.timer = m.cancelled.timer;
    n++;
  }
  t.endedEarly = { at: new Date(now).toISOString(), cancelled: n };
  return n;
}

/** Reprend un tournoi arrêté : les matchs annulés reviennent tels qu'ils étaient (chronos en pause). */
export function resumeTournament(t) {
  for (const m of t.matches) {
    if (m.status !== 'cancelled') continue;
    m.status = m.cancelled?.from === 'live' ? 'live' : 'scheduled';
    delete m.cancelled;
  }
  delete t.endedEarly;
  return t;
}

/** Le tournoi peut-il être arrêté maintenant ? (commencé, et il reste des matchs) */
export function canFinishNow(t) {
  if (t.endedEarly) return false;
  const started = t.matches.some((m) => m.status === 'done' || m.status === 'live');
  return started && t.matches.some((m) => m.status === 'scheduled' || m.status === 'live');
}

// ---------------------------------------------------------------- Ronde suisse

/** Nombre de rondes : réglé, sinon log2(n) + 1 (8 équipes → 4 rondes), jamais plus que n − 1. */
export function swissRounds(f, n) {
  const auto = Math.ceil(Math.log2(Math.max(2, n))) + 1;
  return Math.max(1, Math.min(Math.max(1, n - 1), Math.round(+f.rounds || auto)));
}

/** Points d'une victoire au classement (donnés à l'équipe exemptée d'une ronde). */
function winPoints(t, m) {
  const rule = RANKING_RULES[(m ? scoringFor(t, m) : t.scoring)?.ranking || 'win3'] || RANKING_RULES.win3;
  return rule.fivb ? 3 : rule.win ?? 3;
}

/**
 * Appariements d'une ronde : du haut du classement vers le bas, chacun contre le suivant qu'il n'a pas
 * encore rencontré (retour en arrière si besoin). Nombre impair : le dernier qui n'a jamais été exempté
 * se repose (il marque les points d'une victoire). Si aucune solution sans revanche n'existe, on accepte une revanche.
 */
export function pairSwiss(order, met, hadBye = new Set()) {
  let list = order.slice(), bye = null;
  if (list.length % 2) {
    bye = [...list].reverse().find((x) => !hadBye.has(x)) ?? list[list.length - 1];
    list = list.filter((x) => x !== bye);
  }
  let steps = 0;
  const go = (rest) => {
    if (!rest.length) return [];
    if (++steps > 50000) return null;
    const [a, ...others] = rest;
    for (let j = 0; j < others.length; j++) {
      if (met.has(`${a}|${others[j]}`)) continue;
      const sub = go(others.filter((_, k) => k !== j));
      if (sub) return [[a, others[j]], ...sub];
    }
    return null;
  };
  let pairs = go(list);
  if (!pairs) { pairs = []; for (let i = 0; i + 1 < list.length; i += 2) pairs.push([list[i], list[i + 1]]); }
  return { pairs, bye };
}

/**
 * Ronde suisse : affiches de chaque ronde et classement.
 * Ronde 1 : la 1re moitié des têtes de série contre la 2de (1 contre n/2+1…).
 * Ronde suivante : calculée quand la précédente est terminée, d'après le classement.
 * Une ronde lancée est figée (équipes écrites dans ses matchs) : corriger un score ne change plus ses affiches.
 */
export function swissPairings(t) {
  const ids = t.pools?.A || [];
  const ms = t.matches.filter((m) => m.phase === 'swiss');
  const R = Math.max(0, ...ms.map((m) => m.round));
  const win = winPoints(t, ms[0]);
  const pairs = {}, byes = {};
  const table = (upto) => {
    const entries = [];
    for (const m of ms) {
      const p = m.round <= upto && m.status === 'done' && pairs[m.round]?.[m.memA / 2];
      if (p) entries.push({ m, a: m.teamA || p[0], b: m.teamB || p[1] });
    }
    const bonus = {};
    for (const [r, id] of Object.entries(byes)) if (id && +r <= upto) { bonus[id] ??= { n: 0, pts: 0 }; bonus[id].n++; bonus[id].pts += win; }
    return poolStandings(t, 'A', ids, entries, bonus);
  };
  for (let r = 1; r <= R; r++) {
    const rm = ms.filter((m) => m.round === r).sort((a, b) => a.memA - b.memA);
    if (rm.length && rm.every((m) => m.teamA && m.teamB)) {
      pairs[r] = rm.map((m) => [m.teamA, m.teamB]);
      const busy = new Set(pairs[r].flat());
      byes[r] = ids.find((id) => !busy.has(id)) || null;
      continue;
    }
    if (r === 1) {
      let list = ids.slice();
      if (list.length % 2) { byes[1] = list.pop(); }
      const half = list.length / 2;
      pairs[1] = list.slice(0, half).map((a, i) => [a, list[half + i]]);
      continue;
    }
    if (!pairs[r - 1] || !ms.filter((m) => m.round < r).every((m) => m.status === 'done')) break;
    const met = new Set();
    for (let k = 1; k < r; k++) for (const [a, b] of pairs[k] || []) { met.add(`${a}|${b}`); met.add(`${b}|${a}`); }
    const hadBye = new Set(Object.values(byes).filter(Boolean));
    const res = pairSwiss(table(r - 1).map((row) => row.team), met, hadBye);
    pairs[r] = res.pairs; byes[r] = res.bye;
  }
  return { pairs, byes, rounds: R, table: table(R) };
}

/**
 * Fige les rondes suisses commencées : dès qu'un match d'une ronde démarre ou a un score,
 * les équipes de toute la ronde sont écrites dans ses matchs. Renvoie le nombre de matchs figés.
 */
export function fixSwiss(t) {
  const open = t.matches.filter((m) => m.phase === 'swiss' && !(m.teamA && m.teamB));
  const rounds = new Set(open.filter((m) => m.status === 'live' || m.status === 'done' || m.timer || m.sets?.length).map((m) => m.round));
  if (!rounds.size) return 0;
  const { resolved } = resolve(t);
  let n = 0;
  for (const m of open) {
    const r = resolved[m.id];
    if (rounds.has(m.round) && r?.a && r?.b) { m.teamA = r.a; m.teamB = r.b; n++; }
  }
  return n;
}
