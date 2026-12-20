// « Ma soirée » : le bilan d'une équipe (ou d'un joueur en mêlée) calculé à partir des matchs joués,
// et les badges gagnés en route. Fonctions pures : testées sans navigateur.
import { scoringFor, matchResult, resolve as resolveAll, finalPodium } from '../../engine.js';
import { meleeScheduleOf } from '../../formats/melee.js';

/** Matchs d'une équipe ou d'un joueur : [{ m, side: 'A' | 'B', foe }] (foe : équipe adverse). */
export function entriesOf(t, resolved, who) {
  if (who.playerId) return meleeScheduleOf(t, who.playerId).filter((x) => x.match).map((x) => ({ m: x.match, side: x.side, foe: x.side === 'A' ? x.match.teamB : x.match.teamA, mine: x.side === 'A' ? x.match.teamA : x.match.teamB }));
  const out = [];
  for (const m of t.matches || []) {
    if (m.status === 'bye' || m.status === 'cancelled') continue;
    const r = resolved?.[m.id] || {};
    const a = m.phase === 'pool' ? m.teamA : r.a ?? m.teamA, b = m.phase === 'pool' ? m.teamB : r.b ?? m.teamB;
    if (a === who.teamId) out.push({ m, side: 'A', foe: b, mine: a });
    else if (b === who.teamId) out.push({ m, side: 'B', foe: a, mine: b });
  }
  return out.sort((x, y) => x.m.slot - y.m.slot);
}

/** Bilan : matchs joués, victoires, points, sets, et le détail de chaque match terminé. */
export function nightStats(t, resolved, who) {
  const s = { played: 0, won: 0, lost: 0, drawn: 0, ptsFor: 0, ptsAgainst: 0, setsFor: 0, setsAgainst: 0, history: [], refs: 0 };
  for (const e of entriesOf(t, resolved, who)) {
    if (e.m.status !== 'done') continue;
    const res = matchResult(e.m, scoringFor(t, e.m));
    const A = e.side === 'A';
    const h = { ...e, pf: A ? res.ptsA : res.ptsB, pa: A ? res.ptsB : res.ptsA, sf: A ? res.setsA : res.setsB, sa: A ? res.setsB : res.setsA, sets: (e.m.sets || []).map(([a, b]) => (A ? [a, b] : [b, a])), outcome: res.winner === e.side ? 'V' : res.winner === 'D' || !res.winner ? 'N' : 'D' };
    s.history.push(h);
    s.played++; s.ptsFor += h.pf; s.ptsAgainst += h.pa; s.setsFor += h.sf || 0; s.setsAgainst += h.sa || 0;
    if (h.outcome === 'V') s.won++; else if (h.outcome === 'D') s.lost++; else s.drawn++;
  }
  if (who.teamId) s.refs = (t.matches || []).filter((m) => m.status === 'done' && ((resolved?.[m.id]?.referee ?? m.referee) === who.teamId)).length;
  return s;
}

export const BADGES = {
  first: ['Première victoire', 'La soirée est lancée'],
  unbeaten: ['Invaincus', 'Trois victoires sans une défaite'],
  crusher: ['Rouleau compresseur', 'Un set gagné avec 10 points d’avance'],
  thriller: ['Au bout du suspense', 'Un match gagné avec 2 points d’écart au plus'],
  comeback: ['Remontada', 'Victoire après avoir perdu le premier set'],
  wall: ['Le mur', 'La meilleure défense du tournoi (points encaissés par match)'],
  fire: ['Attaque de feu', 'La meilleure attaque du tournoi (points marqués par match)'],
  referee: ['Arbitre de la soirée', 'Deux matchs arbitrés, merci !'],
  marathon: ['Marathon', 'Six matchs joués'],
  podium: ['Sur le podium', 'Dans les trois premiers du tournoi'],
};

/** Badges gagnés (dans l'ordre de BADGES). Les badges « meilleur du tournoi » comparent toutes les équipes. */
export function badgesOf(t, resolved, who, stats = nightStats(t, resolved, who)) {
  const got = new Set();
  const h = stats.history;
  if (stats.won) got.add('first');
  if (stats.won >= 3 && !stats.lost) got.add('unbeaten');
  if (h.some((x) => x.sets.some(([a, b]) => a - b >= 10))) got.add('crusher');
  if (h.some((x) => x.outcome === 'V' && x.pf - x.pa <= 2)) got.add('thriller');
  if (h.some((x) => x.outcome === 'V' && x.sets.length > 1 && x.sets[0][0] < x.sets[0][1])) got.add('comeback');
  if (stats.refs >= 2) got.add('referee');
  if (stats.played >= 6) got.add('marathon');
  if (who.teamId && stats.played >= 2) {
    const all = (t.teams || []).filter((x) => x.status === 'confirmed').map((x) => ({ id: x.id, s: x.id === who.teamId ? stats : nightStats(t, resolved, { teamId: x.id }) })).filter((x) => x.s.played >= 2);
    const per = (x, k) => x.s[k] / x.s.played;
    const best = (k, dir) => all.reduce((b, x) => (b == null || dir * (per(x, k) - per(b, k)) > 0 ? x : b), null);
    if (all.length >= 3 && best('ptsAgainst', -1)?.id === who.teamId) got.add('wall');
    if (all.length >= 3 && best('ptsFor', 1)?.id === who.teamId) got.add('fire');
    if (finalPodium(t, resolved)?.slice(0, 3).includes(who.teamId)) got.add('podium');
  }
  return Object.keys(BADGES).filter((k) => got.has(k));
}

/** Raccourci : tout ce que la page « Ma soirée » affiche. */
export function myNight(t, who, resolved = resolveAll(t).resolved) {
  const stats = nightStats(t, resolved, who);
  return { stats, badges: badgesOf(t, resolved, who, stats), upcoming: entriesOf(t, resolved, who).filter((e) => e.m.status === 'scheduled' || e.m.status === 'live') };
}
