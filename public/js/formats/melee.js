// Mêlée : les joueurs s'inscrivent seuls ; à chaque rotation, de nouvelles équipes sont tirées
// (équilibrées en niveau et en mixité, en évitant de rejouer avec les mêmes coéquipiers) ;
// le classement est individuel. Tout le planning est tiré d'avance : il ne dépend pas des résultats.
import { uid, matchResult, scoringFor, rankingPoints, RANKING_RULES } from '../engine.js';

export const isMelee = (t) => t.format?.type === 'melee';

/** Joueurs qui jouent : les présents s'ils sont au moins 4, sinon tous les inscrits. */
export function meleePlayers(t) {
  const all = t.players || [];
  const here = all.filter((p) => p.present);
  return here.length >= 4 ? here : all;
}

const toMin = (hhmm) => { const [h, m] = String(hhmm || '00:00').split(':').map(Number); return h * 60 + (m || 0); };

/**
 * Dimensionnement : taille d'équipe (réglée, sinon le plus grand nombre qui remplit tous les terrains, de 2 à 6),
 * terrains utilisés, joueurs au repos à chaque rotation, nombre de rotations (réglé, sinon ce qui tient dans l'horaire).
 * Les joueurs en trop (moins d'un par équipe) renforcent des équipes plutôt que d'attendre, sauf si on le refuse.
 */
export function meleePlan(t, n = meleePlayers(t).length) {
  const f = t.format || {};
  const nC = t.courts.filter((c) => c.active !== false).length || 1;
  const auto = Math.max(2, Math.min(6, Math.floor(n / (2 * nC)) || 2));
  const size = Math.max(2, Math.min(9, Math.round(+f.teamSize || auto)));
  const courts = Math.max(0, Math.min(nC, Math.floor(n / (2 * size))));
  const teams = courts * 2;
  let extra = n - teams * size, resting = 0;
  if (f.extras === 'rest' || extra > teams) { resting = extra; extra = 0; }
  const span = t.endTime ? toMin(t.endTime) - toMin(t.startTime) - (t.breaks || []).reduce((s, b) => s + (+b.minutes || 0), 0) : 0;
  const fit = span > 0 ? Math.floor(span / (+t.slotMinutes || 20)) : 8;
  const rounds = Math.max(1, Math.min(30, Math.round(+f.rounds || Math.max(3, Math.min(20, fit)))));
  return { n, size, courts, teams, extra, resting, rounds, ok: courts >= 1 };
}

const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Répartit une liste de joueurs en k équipes : serpentin par niveau (filles d'abord si mixité), départage aléatoire. */
function snake(players, k, rand, mixed) {
  const teams = Array.from({ length: k }, () => []);
  const lv = (p) => +p.level || 2;
  const groups = mixed ? [players.filter((p) => p.gender === 'F'), players.filter((p) => p.gender !== 'F')] : [players];
  let i = 0;
  for (const g of groups) {
    const sorted = g.map((p) => [p, rand()]).sort((a, b) => lv(b[0]) - lv(a[0]) || a[1] - b[1]).map(([p]) => p);
    for (const p of sorted) { const row = Math.floor(i / k), col = i % k; teams[row % 2 ? k - 1 - col : col].push(p); i++; }
  }
  return teams;
}

/**
 * Tire tout le planning de la mêlée : équipes de chaque rotation, matchs, repos.
 * Renvoie { matches, melee } ; melee.teams[id] = ids des joueurs, melee.rest[r] = ids au repos.
 */
export function buildMelee(t, { seed = Date.now() % 100000 } = {}) {
  const f = t.format || {};
  const players = meleePlayers(t);
  const plan = meleePlan(t, players.length);
  const courts = t.courts.filter((c) => c.active !== false).slice(0, plan.courts);
  const mixed = f.mixed !== false && players.some((p) => p.gender === 'F') && players.some((p) => p.gender !== 'F');
  let s = (seed >>> 0) || 1;
  const rand = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const lv = (p) => +p.level || 2;
  const mates = {}, foes = {}, rests = Object.fromEntries(players.map((p) => [p.id, 0]));
  const teamsOut = {}, restOut = {}, matches = [];
  if (!plan.ok) return { matches, melee: { teams: teamsOut, rest: restOut, plan, seed } };
  for (let r = 1; r <= plan.rounds; r++) {
    // au repos : ceux qui se sont le moins reposés (au hasard à égalité)
    const order = players.map((p) => [p, rand()]).sort((a, b) => rests[a[0].id] - rests[b[0].id] || a[1] - b[1]).map(([p]) => p);
    const resting = order.slice(0, plan.resting);
    const playing = order.slice(plan.resting);
    resting.forEach((p) => rests[p.id]++);
    restOut[r] = resting.map((p) => p.id);
    // plusieurs tirages améliorés par échanges : le moins de coéquipiers déjà vus, puis le plus équilibré en niveau
    const sumLv = (tm) => tm.reduce((q, p) => q + lv(p), 0);
    const seen = (tm) => { let c = 0; for (let i = 0; i < tm.length; i++) for (let j = i + 1; j < tm.length; j++) { const k = mates[pairKey(tm[i].id, tm[j].id)] || 0; c += k * k; } return c; };
    const total = (teams) => {
      const avgs = teams.map((tm) => sumLv(tm) / tm.length);
      return teams.reduce((q, tm) => q + seen(tm), 0) * 10 + (Math.max(...avgs) - Math.min(...avgs)) * 60;
    };
    let best = null;
    for (let tries = 0; tries < 8; tries++) {
      const teams = snake(playing, plan.teams, rand, mixed);
      let cur = total(teams);
      for (let it = 0; it < 80; it++) {
        let improved = false;
        for (let a = 0; a < teams.length && !improved; a++) for (let b = a + 1; b < teams.length && !improved; b++) {
          for (let i = 0; i < teams[a].length && !improved; i++) for (let j = 0; j < teams[b].length; j++) {
            const x = teams[a][i], y = teams[b][j];
            if (mixed && (x.gender === 'F') !== (y.gender === 'F')) continue;
            teams[a][i] = y; teams[b][j] = x;
            const c = total(teams);
            if (c < cur - 1e-9) { cur = c; improved = true; break; }
            teams[a][i] = x; teams[b][j] = y;
          }
        }
        if (!improved) break;
      }
      if (!best || cur < best.score) best = { score: cur, teams: teams.map((tm) => tm.slice()) };
    }
    // affiches : on oppose les équipes de niveau voisin, en évitant les adversaires d'hier
    const teams = best.teams.map((tm) => ({ tm, avg: tm.reduce((q, p) => q + lv(p), 0) / tm.length })).sort((a, b) => b.avg - a.avg);
    for (let k = 0; k < plan.courts; k++) {
      const A = teams[2 * k].tm, B = teams[2 * k + 1].tm;
      const ia = `mx${r}-${2 * k + 1}`, ib = `mx${r}-${2 * k + 2}`;
      teamsOut[ia] = A.map((p) => p.id); teamsOut[ib] = B.map((p) => p.id);
      for (const tm of [A, B]) for (let i = 0; i < tm.length; i++) for (let j = i + 1; j < tm.length; j++) { const kk = pairKey(tm[i].id, tm[j].id); mates[kk] = (mates[kk] || 0) + 1; }
      for (const x of A) for (const y of B) { const kk = pairKey(x.id, y.id); foes[kk] = (foes[kk] || 0) + 1; }
      matches.push({ id: `M${r}-${k + 1}`, phase: 'melee', round: r, teamA: ia, teamB: ib, slot: r - 1, courtId: courts[k].id, token: uid(10), sets: [], status: 'scheduled' });
    }
  }
  return { matches, melee: { teams: teamsOut, rest: restOut, plan, seed, mixed } };
}

/** Joueurs d'une équipe de mêlée (ou null si l'identifiant n'en est pas une). */
export function meleeMembers(t, teamId) {
  const ids = t.melee?.teams?.[teamId];
  return ids ? ids.map((id) => (t.players || []).find((p) => p.id === id)).filter(Boolean) : null;
}

/** Nom affiché d'une équipe de mêlée : les prénoms de ses joueurs. */
export function meleeTeamName(t, teamId) {
  const ps = meleeMembers(t, teamId);
  return ps ? ps.map((p) => String(p.name).trim().split(/\s+/)[0]).join(' · ') || 'Équipe' : null;
}

/**
 * Classement individuel : chaque joueur marque les points de son équipe à chaque match.
 * Tri : points par match joué (on ne pénalise pas celui qui s'est reposé), victoires par match,
 * écart de points par match, points marqués, puis nom.
 */
export function meleeStandings(t) {
  const rows = Object.fromEntries((t.players || []).filter((p) => Object.values(t.melee?.teams || {}).some((ids) => ids.includes(p.id)))
    .map((p) => [p.id, { player: p.id, name: p.name, played: 0, won: 0, drawn: 0, lost: 0, rankPts: 0, ptsFor: 0, ptsAgainst: 0, rests: 0, form: [] }]));
  for (const ids of Object.values(t.melee?.rest || {})) for (const id of ids) if (rows[id]) rows[id].rests++;
  const ms = t.matches.filter((m) => m.phase === 'melee' && m.status === 'done').sort((a, b) => a.slot - b.slot);
  for (const m of ms) {
    const sc = scoringFor(t, m);
    const res = matchResult(m, sc);
    const rule = sc.ranking || 'win3';
    for (const [side, team, other] of [['A', m.teamA, m.teamB], ['B', m.teamB, m.teamA]]) {
      const pf = side === 'A' ? res.ptsA : res.ptsB, pa = side === 'A' ? res.ptsB : res.ptsA;
      const pts = RANKING_RULES[rule] ? rankingPoints(rule, res, side) : 0;
      for (const id of t.melee.teams[team] || []) {
        const r = rows[id];
        if (!r) continue;
        r.played++; r.rankPts += pts; r.ptsFor += pf; r.ptsAgainst += pa;
        if (res.winner === side) { r.won++; r.form.push('V'); } else if (res.winner === 'D' || !res.winner) { r.drawn++; r.form.push('N'); } else { r.lost++; r.form.push('D'); }
      }
      void other;
    }
  }
  const list = Object.values(rows);
  for (const r of list) {
    r.avg = r.played ? r.rankPts / r.played : 0;
    r.diff = r.ptsFor - r.ptsAgainst;
    r.form = r.form.slice(-5);
  }
  list.sort((x, y) => (y.played ? 1 : 0) - (x.played ? 1 : 0) || y.avg - x.avg || (y.played ? y.won / y.played : 0) - (x.played ? x.won / x.played : 0) ||
    (y.played ? y.diff / y.played : 0) - (x.played ? x.diff / x.played : 0) || y.ptsFor - x.ptsFor || String(x.name).localeCompare(String(y.name), 'fr'));
  list.forEach((r, i) => { r.rank = i + 1; });
  return list;
}

/** Programme d'un joueur : pour chaque rotation, son match (coéquipiers, adversaires) ou son repos. */
export function meleeScheduleOf(t, playerId) {
  const out = [];
  const rounds = [...new Set(t.matches.filter((m) => m.phase === 'melee').map((m) => m.round))].sort((a, b) => a - b);
  for (const r of rounds) {
    const m = t.matches.find((x) => x.phase === 'melee' && x.round === r && [x.teamA, x.teamB].some((id) => t.melee.teams[id]?.includes(playerId)));
    if (!m) { out.push({ round: r, rest: true }); continue; }
    const mineA = t.melee.teams[m.teamA].includes(playerId);
    out.push({ round: r, match: m, side: mineA ? 'A' : 'B', mates: meleeMembers(t, mineA ? m.teamA : m.teamB).filter((p) => p.id !== playerId), foes: meleeMembers(t, mineA ? m.teamB : m.teamA) });
  }
  return out;
}
