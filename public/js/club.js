// Tournoi interne du club : joueurs inscrits individuellement → équipes équilibrées → formule adaptée à l'horaire.
import { makeTeam, buildSchedule, scheduleStats, slotTime, uid } from './engine.js';

export const LEVELS = { 1: 'Débutant', 2: 'Loisir', 3: 'Confirmé', 4: 'Compétition' };

const TEAM_NAMES = ['Les Smasheurs', 'Block Party', 'Filet Mignon', 'Les Manchettes', 'Ace Ventura', 'Les Libéros', 'Service Gagnant', 'Les Passeurs Fous', 'Les Tie-Breakers', 'Bloc Opératoire', 'Les Rotations', 'Pas de Côté', 'Les Kangourous', 'Sable Chaud', 'Les Contres', 'Volley Gones'];

/** Tailles d'équipes possibles pour N joueurs et C terrains. */
export function teamOptions(nPlayers, nCourts, minSize = 4, maxSize = 6) {
  const out = [];
  for (let size = minSize; size <= maxSize; size++) {
    const teams = Math.floor(nPlayers / size);
    if (teams < 2) continue;
    const extra = nPlayers - teams * size; // joueurs en plus, répartis (équipes de size+1)
    const playing = Math.min(teams - (teams % 2), nCourts * 2);
    out.push({ size, teams, extra, resting: teams - playing, label: `${teams} équipes de ${size}${extra ? ` (${extra} à ${size + 1})` : ''}`, fit: teams === nCourts * 2 ? 2 : teams === nCourts * 2 + 1 ? 1 : 0 });
  }
  return out.sort((a, b) => b.fit - a.fit || a.extra - b.extra);
}

/**
 * Répartit les joueurs en N équipes équilibrées : serpentin par niveau (hommes et femmes séparément
 * si mixité), puis échanges successifs pour rapprocher les totaux de niveau.
 */
export function balanceTeams(players, nTeams, { mixed = true, seed = 1 } = {}) {
  let r = seed;
  const rand = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  const teams = Array.from({ length: nTeams }, () => []);
  const groups = mixed ? [players.filter((p) => p.gender === 'F'), players.filter((p) => p.gender !== 'F')] : [players];
  let offset = 0;
  for (const g of groups) {
    const sorted = g.slice().sort((a, b) => (+b.level || 2) - (+a.level || 2) || rand() - 0.5);
    sorted.forEach((p, i) => {
      const row = Math.floor((i + offset) / nTeams), col = (i + offset) % nTeams;
      teams[row % 2 ? nTeams - 1 - col : col].push(p);
    });
    offset += sorted.length;
  }
  const sum = (t) => t.reduce((a, p) => a + (+p.level || 2), 0);
  // Améliorations locales : échanger deux joueurs de même genre si l'écart max diminue
  for (let it = 0; it < 200; it++) {
    const sums = teams.map(sum);
    const hi = sums.indexOf(Math.max(...sums)), lo = sums.indexOf(Math.min(...sums));
    if (sums[hi] - sums[lo] <= 1) break;
    let done = false;
    for (const a of teams[hi]) {
      for (const b of teams[lo]) {
        const d = (+a.level || 2) - (+b.level || 2);
        if (d > 0 && d < sums[hi] - sums[lo] && (!mixed || (a.gender === 'F') === (b.gender === 'F'))) {
          teams[hi].splice(teams[hi].indexOf(a), 1, b);
          teams[lo].splice(teams[lo].indexOf(b), 1, a);
          done = true; break;
        }
      }
      if (done) break;
    }
    if (!done) break;
  }
  return teams.map((members, i) => ({ name: TEAM_NAMES[i] || `Équipe ${i + 1}`, members, total: sum(members), avg: members.length ? sum(members) / members.length : 0 }));
}

/** Crée les équipes du tournoi à partir d'une répartition. */
export function applyTeams(t, split) {
  t.teams = split.map((s, i) => makeTeam(s.name, {
    seed: i + 1, level: Math.max(1, Math.min(3, 5 - Math.round(s.avg))), players: s.members.map((p) => p.name),
    playerIds: s.members.map((p) => p.id), status: 'confirmed', payment: 'free', source: 'tirage',
  }));
  t.matches = []; t.pools = {}; t.pools2 = null;
  return t;
}

const toMin = (hhmm) => { const [h, m] = (hhmm || '00:00').split(':').map(Number); return h * 60 + m; };

/** Formules candidates qui tiennent entre l'heure de début et l'heure de fin, les plus riches en matchs d'abord. */
export function suggestFormats(t, nTeams) {
  const n = Math.max(2, nTeams || t.teams.filter((x) => x.status === 'confirmed').length);
  const nC = t.courts.filter((c) => c.active !== false).length || 1;
  const cands = [
    { type: 'roundrobin', legs: 1, label: 'Championnat : tout le monde se rencontre' },
    { type: 'roundrobin', legs: 1, finalsTop: 2, label: 'Championnat + finale' },
    { type: 'roundrobin', legs: 1, finalsTop: 4, thirdPlace: true, label: 'Championnat + demi-finales' },
    { type: 'roundrobin', legs: 2, label: 'Championnat aller-retour' },
    { type: 'levels', poolSize: 3, placement: true, label: 'Poules de 3 + niveaux + classement' },
    { type: 'levels', poolSize: 4, placement: true, label: 'Poules de 4 + niveaux + classement' },
    ...[2, 3, 4].map((p) => ({ type: 'pools', pools: p, qualifiers: 2, finals: 'single', thirdPlace: true, label: p === 3 ? '3 poules, 2 premiers + 2 meilleurs 3es en quarts' : `${p} poules + phases finales` })),
    { type: 'pools', pools: 3, qualifiers: 1, finals: 'single', thirdPlace: true, tiers: 2, label: '3 poules, 1ers + meilleur 2e en demi-finales' },
    { type: 'single', thirdPlace: true, label: 'Élimination directe' },
    { type: 'double', label: 'Double élimination avec repêchage' },
  ].filter((f) => !(f.type === 'pools' && n / f.pools < 3) && !(f.type === 'roundrobin' && n > 10 && f.legs === 1 && !f.finalsTop) && !(f.legs === 2 && n > 8) && !(f.type === 'levels' && n < 6));
  const start = toMin(t.startTime);
  const wrap = (x) => (x < start ? x + 1440 : x); // tournois qui finissent après minuit
  const end = wrap(toMin(t.endTime || '23:59'));
  const fakeTeams = Array.from({ length: n }, (_, i) => makeTeam(`É${i + 1}`, { seed: i + 1 }));
  const res = [];
  for (const f of cands) {
    try {
      const s = buildSchedule({ ...t, teams: fakeTeams, format: f }, { quick: true });
      const st = scheduleStats(s);
      const finish = start + st.slots * (t.slotMinutes || 20) + (t.breaks || []).filter((b) => b.afterSlot < st.slots - 1).reduce((a, b) => a + b.minutes, 0);
      const per = Object.values(st.perTeam);
      const playing = s.matches.filter((m) => m.status !== 'bye');
      const counts = {};
      for (const m of playing) for (const id of [m.teamA, m.teamB]) if (id) counts[id] = (counts[id] || 0) + 1;
      const minM = per.length ? Math.min(...per) : 0;
      res.push({ format: f, label: f.label, matches: playing.length, slots: st.slots, end: slotTime(t, st.slots), minPerTeam: minM + (f.type !== 'roundrobin' || f.finalsTop ? 1 : 0), spare: end - finish });
    } catch { /* formule impossible avec ce nombre d'équipes */ }
  }
  res.forEach((r) => { r.fits = r.spare >= 0; });
  void nC;
  return res.sort((a, b) => (b.fits - a.fits) || (a.fits ? b.minPerTeam - a.minPerTeam || a.spare - b.spare : b.spare - a.spare));
}

/**
 * Tournoi interne : à partir du nombre d'inscrits, les meilleures combinaisons « nombre d'équipes + formule »
 * qui tiennent dans l'horaire. On privilégie : tous les terrains occupés (au plus une équipe au repos, qui
 * arbitre), puis le plus de matchs par équipe, puis des équipes de même taille.
 * Renvoie [{ teams, sizes: [petite, grande], nBig, format, label, matches, end, spare, courtsUsed, resting, why }].
 */
const planCache = new Map(), fmtCache = new Map();
export function planInternal(t, nPlayers) {
  const r = t.registration || {};
  const minP = Math.max(2, +r.minPlayers || 4), maxP = Math.max(minP, +r.maxPlayers || 6);
  const nC = t.courts.filter((c) => c.active !== false).length || 1;
  const base = [nC, t.startTime, t.endTime, t.slotMinutes, (t.breaks || []).map((b) => `${b.afterSlot}-${b.minutes}`).join(','), t.courts.map((c) => `${c.sport}${c.active === false ? '-' : ''}`).join(','), JSON.stringify(t.scoring || {})].join('|');
  const key = `${base}|${nPlayers}|${minP}|${maxP}`;
  if (planCache.has(key)) return planCache.get(key);
  // la formule ne dépend que du nombre d'équipes : calculée une fois par nombre d'équipes
  const bestFormat = (T) => { const k = `${base}|${T}`; if (!fmtCache.has(k)) fmtCache.set(k, suggestFormats(t, T).find((x) => x.fits) || null); return fmtCache.get(k); };
  const lowP = Math.max(2, minP - 1); // une taille en dessous de celle prévue : proposée seulement si elle occupe mieux les terrains
  const out = [];
  for (let T = 2; T <= Math.min(24, Math.floor(nPlayers / lowP)); T++) {
    const small = Math.floor(nPlayers / T), nBig = nPlayers % T;
    const big = small + (nBig ? 1 : 0);
    if (small < lowP || big > maxP) continue;
    const under = small < minP;
    const f = bestFormat(T);
    if (!f) continue;
    const courtsUsed = Math.min(nC, Math.floor(T / 2));
    const resting = T - 2 * courtsUsed;
    const per = f.minPerTeam;
    out.push({
      teams: T, sizes: [small, big], nBig, format: f.format, formatLabel: f.label, matches: per, end: f.end, spare: f.spare, courtsUsed, resting,
      label: `${T} équipes de ${small}${nBig ? ` (${nBig} de ${big})` : ''}`,
      why: [
        courtsUsed === nC ? (resting === 0 ? 'tous les terrains occupés, personne n’attend' : resting === 1 ? 'tous les terrains occupés, une équipe au repos arbitre' : `tous les terrains occupés, ${resting} équipes au repos à chaque rotation`) : `${courtsUsed} terrain${courtsUsed > 1 ? 's' : ''} sur ${nC} utilisé${courtsUsed > 1 ? 's' : ''}`,
        `au moins ${per} match${per > 1 ? 's' : ''} par équipe`,
        `fin vers ${f.end}`,
        ...(under ? [`équipes de ${small}, plus petites que les ${minP} prévus`] : []),
      ],
      under,
      // Moins d'attente d'abord : personne au repos, ou une seule équipe (elle arbitre) ; chaque équipe de plus
      // sur la touche coûte cher. À attente égale, on préfère moins d'équipes (des équipes plus étoffées).
      score: (courtsUsed === nC ? 0 : 1000 * (nC - courtsUsed)) + (resting === 0 ? 0 : resting === 1 ? 30 : 30 + (resting - 1) * 400) + T * 6 - per * 10 + (nBig ? 3 : 0) + (small - minP) + (under ? 1100 : 0),
    });
  }
  out.sort((a, b) => a.score - b.score);
  // petit format gardé seulement s'il fait mieux que la meilleure proposition à la taille prévue
  const ok = out.find((x) => !x.under);
  if (ok) {
    const alt = out.find((x) => x.under && x.courtsUsed > ok.courtsUsed);
    for (let i = out.length - 1; i >= 0; i--) if (out[i].under && out[i] !== alt) out.splice(i, 1);
  }
  if (fmtCache.size > 400) fmtCache.clear();
  if (planCache.size > 200) planCache.clear();
  planCache.set(key, out);
  return out;
}

/** Prochains paliers : avec quelques inscrits de plus ou de moins, la proposition change-t-elle ? */
export function planSteps(t, nPlayers, best) {
  const steps = [];
  for (const d of [1, 2, 3, 4, 5, 6, -1, -2, -3]) {
    const n = nPlayers + d;
    if (n < 4) continue;
    const b = planInternal(t, n)[0];
    if (b && (!best || b.teams !== best.teams || b.formatLabel !== best.formatLabel) && !steps.some((s) => Math.sign(s.d) === Math.sign(d))) steps.push({ d, n, plan: b });
  }
  return steps;
}

/**
 * Équipes provisoires (tournoi interne) : elles se forment au fil des inscriptions et restent stables.
 * Chaque appel repart de la répartition enregistrée (t.draft) : les joueurs déjà placés ne bougent pas,
 * les nouveaux vont dans l'équipe qui en a le plus besoin, les absents sont retirés, puis quelques
 * échanges ramènent l'équilibre des niveaux. Un joueur déplacé à la main (épinglé) n'est plus touché.
 * Déterministe : même entrée, même résultat (l'affichage ne saute pas d'un rechargement à l'autre).
 * Renvoie { teams: [{ name, ids, members, total, avg, women }], n, nAuto, pool, mixed, players, stored }.
 */
export function draftPool(t, pool) {
  const ps = (t.players || []).filter((p) => p && p.id);
  const nPresent = ps.filter((p) => p.present).length;
  const mode = pool || t.draft?.pool || (nPresent >= 4 && nPresent * 2 >= ps.length ? 'present' : 'all');
  return { mode, players: mode === 'present' ? ps.filter((p) => p.present) : ps };
}

export function draftTeamCount(t, nPlayers) {
  if (nPlayers < 4) return 0;
  const nC = t.courts.filter((c) => c.active !== false).length || 1;
  const r = t.registration || {};
  let n = t.plan?.teams || planInternal(t, nPlayers)[0]?.teams || teamOptions(nPlayers, nC, Math.max(2, (+r.minPlayers || 4) - 1), +r.maxPlayers || 6)[0]?.teams || Math.floor(nPlayers / 4);
  return Math.max(2, Math.min(n, Math.floor(nPlayers / 2), 24));
}

export function syncDraft(t, over = {}) {
  const prev = { ...(t.draft || {}), ...over };
  const { mode, players } = draftPool(t, prev.pool);
  const mixed = prev.mixed !== false;
  const lv = (p) => +p.level || 2;
  const isF = (p) => p.gender === 'F';
  const byId = new Map(players.map((p) => [p.id, p]));
  const nAuto = draftTeamCount(t, players.length);
  const n = prev.n ? Math.max(2, Math.min(+prev.n, Math.floor(players.length / 2), 24)) : nAuto;
  const pins = prev.pins && typeof prev.pins === 'object' ? { ...prev.pins } : {};
  const nameAt = (i) => TEAM_NAMES[i] || `Équipe ${i + 1}`;
  let teams = (Array.isArray(prev.teams) ? prev.teams : []).filter((x) => x && typeof x === 'object').map((x, i) => ({ name: typeof x.name === 'string' && x.name ? x.name.slice(0, 40) : nameAt(i), ids: Array.isArray(x.ids) ? x.ids.filter((id) => typeof id === 'string') : [] }));
  if (players.length < 4 || n < 2) {
    return { teams: [], n: 0, nAuto, pool: mode, mixed, players, stored: { ...prev, pool: prev.pool || null, mixed, pins, teams: prev.teams || [] } };
  }
  // retirer les absents, les désinscrits et les doublons
  const seen = new Set();
  for (const x of teams) x.ids = x.ids.filter((id) => byId.has(id) && !seen.has(id) && seen.add(id));
  if (!teams.some((x) => x.ids.length)) {
    teams = balanceTeams(players, n, { mixed, seed: prev.seed || 1 }).map((x) => ({ name: x.name, ids: x.members.map((p) => p.id) }));
  }
  {
    // nombre d'équipes changé : les dernières équipes sont dissoutes, ou de nouvelles équipes vides sont créées
    while (teams.length > n) { const x = teams.pop(); for (const id of x.ids) { seen.delete(id); delete pins[id]; } }
    while (teams.length < n) teams.push({ name: nameAt(teams.length), ids: [] });
    const used = new Set(teams.map((x) => x.name));
    teams.forEach((x, i) => { if (teams.findIndex((y) => y.name === x.name) !== i) { let k = i; while (used.has(nameAt(k))) k++; x.name = nameAt(k); used.add(x.name); } });
    const placed = new Set(teams.flatMap((x) => x.ids));
    const fresh = players.filter((p) => !placed.has(p.id)).sort((a, b) => lv(b) - lv(a) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || a.id.localeCompare(b.id));
    const stats = () => teams.map((x) => { const m = x.ids.map((id) => byId.get(id)); return { size: m.length, total: m.reduce((s, p) => s + lv(p), 0), women: m.filter(isF).length }; });
    for (const p of fresh) {
      const st = stats();
      let best = 0;
      for (let i = 1; i < teams.length; i++) {
        const a = st[i], b = st[best];
        const c = a.size - b.size || (mixed && isF(p) ? a.women - b.women : 0) || a.total - b.total;
        if (c < 0) best = i;
      }
      teams[best].ids.push(p.id);
    }
    // tailles : jamais plus d'un joueur d'écart (on déplace un joueur non épinglé)
    for (let it = 0; it < 60; it++) {
      const st = stats();
      const sizes = st.map((x) => x.size);
      const hi = sizes.indexOf(Math.max(...sizes)), lo = sizes.indexOf(Math.min(...sizes));
      if (sizes[hi] - sizes[lo] <= 1) break;
      const avg = st.reduce((s, x) => s + x.total, 0) / teams.length;
      const wAvg = st.reduce((s, x) => s + x.women, 0) / teams.length;
      let pick = null, cost = Infinity;
      for (const id of teams[hi].ids) {
        if (pins[id]) continue;
        const p = byId.get(id), l = lv(p), f = isF(p) ? 1 : 0;
        const c = Math.abs(st[hi].total - l - avg) + Math.abs(st[lo].total + l - avg) + (mixed ? 2 * (Math.abs(st[hi].women - f - wAvg) + Math.abs(st[lo].women + f - wAvg)) : 0);
        if (c < cost) { cost = c; pick = id; }
      }
      if (!pick) break;
      teams[hi].ids.splice(teams[hi].ids.indexOf(pick), 1);
      teams[lo].ids.push(pick);
    }
    // niveaux : échanges entre l'équipe la plus forte et la plus faible, à taille comparable
    // (une équipe qui a un joueur de plus n'est pas « trop forte » pour autant)
    const mean = players.reduce((s, p) => s + lv(p), 0) / players.length;
    for (let it = 0; it < 60; it++) {
      const ex = stats().map((x) => x.total - x.size * mean);
      const hi = ex.indexOf(Math.max(...ex)), lo = ex.indexOf(Math.min(...ex));
      const gap = ex[hi] - ex[lo];
      if (gap <= 1.5) break;
      let swap = null, bestGap = gap;
      for (const a of teams[hi].ids) for (const b of teams[lo].ids) {
        if (pins[a] || pins[b]) continue;
        const pa = byId.get(a), pb = byId.get(b);
        if (mixed && isF(pa) !== isF(pb)) continue;
        const d = lv(pa) - lv(pb);
        if (d <= 0) continue;
        const g = Math.abs(gap - 2 * d);
        if (g < bestGap - 0.01) { bestGap = g; swap = [a, b]; }
      }
      if (!swap) break;
      const [a, b] = swap;
      teams[hi].ids[teams[hi].ids.indexOf(a)] = b;
      teams[lo].ids[teams[lo].ids.indexOf(b)] = a;
    }
  }
  for (const id of Object.keys(pins)) if (!byId.has(id)) delete pins[id];
  const out = teams.map((x) => {
    const members = x.ids.map((id) => byId.get(id));
    const total = members.reduce((s, p) => s + lv(p), 0);
    return { name: x.name, ids: x.ids, members, total, avg: members.length ? total / members.length : 0, women: members.filter(isF).length };
  });
  return { teams: out, n, nAuto, pool: mode, mixed, players, stored: { n: prev.n || null, pool: prev.pool || null, mixed, seed: prev.seed || 1, pins, teams: teams.map((x) => ({ name: x.name, ids: x.ids })), appliedAt: prev.appliedAt || null } };
}

export function newPlayer(name, over = {}) {
  return { id: uid(6), name, level: 2, gender: '', present: false, paid: false, source: 'admin', createdAt: new Date().toISOString(), ...over };
}

export { toMin };
