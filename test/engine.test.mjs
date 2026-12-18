import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/js/engine.js';
import { buildDemo } from '../public/js/demo.js';

const teams = (n) => Array.from({ length: n }, (_, i) => E.makeTeam(`Équipe ${i + 1}`, { seed: i + 1 }));

test('round-robin 7 équipes : 21 matchs, chacun rencontre tout le monde une fois', () => {
  const ids = teams(7).map((t) => t.id);
  const rounds = E.roundRobin(ids);
  assert.equal(rounds.length, 7);
  const pairs = rounds.flat();
  assert.equal(pairs.length, 21);
  const seen = new Set(pairs.map(([a, b]) => [a, b].sort().join('|')));
  assert.equal(seen.size, 21);
  for (const r of rounds) assert.equal(r.length, 3);
});

test('multisport 7 équipes / 3 terrains : 7 créneaux, chaque équipe joue 2 fois par sport', () => {
  const base = buildDemo('multisport');
  base.format = { type: 'roundrobin', legs: 1 };
  const t = E.buildSchedule(base);
  const st = E.scheduleStats(t);
  assert.equal(st.matches, 21);
  assert.equal(st.slots, 7);
  // l'équipe au repos arbitre
  // une seule équipe au repos : elle arbitre les 3 terrains de la rotation
  for (let s = 0; s < 7; s++) {
    const refs = t.matches.filter((m) => m.slot === s).map((m) => m.referee);
    assert.equal(refs.filter(Boolean).length, 3);
    assert.equal(new Set(refs).size, 1);
  }
  for (const [team, byCourt] of Object.entries(st.courtPerTeam)) {
    const counts = t.courts.map((c) => byCourt[c.id] || 0);
    assert.deepEqual(counts, [2, 2, 2], `répartition ${team}`);
  }
  // une seule équipe au repos par créneau
  for (let s = 0; s < 7; s++) {
    const playing = t.matches.filter((m) => m.slot === s).flatMap((m) => [m.teamA, m.teamB]);
    assert.equal(new Set(playing).size, 6);
  }
});

test('18 équipes / 3 terrains : 3 poules de 6 + quarts avec les 2 meilleurs 3es (ou exempts si refusé)', () => {
  const t = E.buildSchedule(E.newTournament({ teams: teams(18), courts: [1, 2, 3].map((i) => ({ id: `c${i}`, name: `T${i}`, sport: 'volley', color: '#000' })), format: { type: 'pools', pools: 3, qualifiers: 2, finals: 'single', thirdPlace: true, consolation: true, pinPoolsToCourts: true } }));
  const pool = t.matches.filter((m) => m.phase === 'pool');
  assert.equal(pool.length, 45);
  const bracket = t.matches.filter((m) => m.phase === 'bracket' && m.bracketId === 'main');
  assert.ok(!bracket.some((m) => m.status === 'bye'));
  const t2 = E.buildSchedule(E.newTournament({ teams: teams(18), courts: courts3(), format: { type: 'pools', pools: 3, qualifiers: 2, finals: 'single', fillBest: false } }));
  assert.ok(t2.matches.some((m) => m.bracketId === 'main' && m.status === 'bye'));
  // aucune équipe deux fois dans le même créneau
  const bySlot = {};
  for (const m of pool) for (const id of [m.teamA, m.teamB]) {
    const k = `${m.slot}|${id}`;
    assert.ok(!bySlot[k], 'conflit de créneau'); bySlot[k] = 1;
  }
  // max 3 matchs par créneau
  const counts = {};
  for (const m of t.matches) if (m.slot != null) counts[m.slot] = (counts[m.slot] || 0) + 1;
  assert.ok(Object.values(counts).every((c) => c <= 3));
});

test('classement FIVB et résolution des phases finales', () => {
  let t = E.newTournament({ teams: teams(4), format: { type: 'pools', pools: 1, qualifiers: 2, finals: 'single', thirdPlace: false }, scoring: { ...E.SCORING_PRESETS['volley-3x25'] } });
  t = E.buildSchedule(t);
  // l'équipe 1 gagne tout, 2 gagne contre 3 et 4, 3 bat 4
  const rank = Object.fromEntries(t.teams.map((x, i) => [x.id, i]));
  for (const m of t.matches.filter((m) => m.phase === 'pool')) {
    const aWins = rank[m.teamA] < rank[m.teamB];
    m.sets = aWins ? [[25, 20], [25, 20], [25, 20]] : [[20, 25], [20, 25], [20, 25]];
    m.status = 'done';
  }
  let { standings, resolved } = E.resolve(t);
  assert.deepEqual(standings.A.map((r) => r.team), t.teams.map((x) => x.id));
  assert.equal(standings.A[0].rankPts, 9);
  const final = t.matches.find((m) => m.phase === 'bracket');
  assert.equal(resolved[final.id].a, t.teams[0].id);
  assert.equal(resolved[final.id].b, t.teams[1].id);
  final.sets = [[25, 23], [23, 25], [25, 20], [20, 25], [15, 13]];
  final.status = 'done';
  ({ resolved } = E.resolve(t));
  assert.equal(resolved[final.id].winner, t.teams[0].id);
  assert.deepEqual(E.matchResult(final, E.scoringFor(t, final)), { setsA: 3, setsB: 2, ptsA: 108, ptsB: 106, winner: 'A' });
});

test('points FIVB : 3-2 = 2 pts / 1 pt', () => {
  const t = E.newTournament({ teams: teams(2), format: { type: 'roundrobin' }, scoring: { ...E.SCORING_PRESETS['volley-3x25'] } });
  const s = E.buildSchedule(t);
  s.matches[0].sets = [[25, 20], [20, 25], [25, 20], [20, 25], [15, 10]];
  s.matches[0].status = 'done';
  const st = E.resolve(s).standings.A;
  assert.deepEqual(st.map((r) => r.rankPts), [2, 1]);
});

test('handicap au classement : points retirés, total négatif possible, ordre recalculé', () => {
  const t = E.newTournament({ teams: teams(2), format: { type: 'roundrobin' }, scoring: { ...E.SCORING_PRESETS['volley-3x25'] } });
  const s = E.buildSchedule(t);
  s.matches[0].sets = [[25, 20], [25, 20], [25, 20]];
  s.matches[0].status = 'done';
  const win = s.matches[0].teamA, lose = s.matches[0].teamB;
  s.teams.find((x) => x.id === win).handicap = -5;
  s.teams.find((x) => x.id === lose).handicap = '-2';
  const st = E.resolve(s).standings.A;
  assert.deepEqual(st.map((r) => [r.team, r.rankPts, r.handicap]), [[win, -2, -5], [lose, -2, -2]]);
  s.teams.find((x) => x.id === lose).handicap = 0;
  const st2 = E.resolve(s).standings.A;
  assert.deepEqual(st2.map((r) => [r.team, r.rankPts]), [[lose, 0], [win, -2]]);
  assert.equal(st2[0].handicap, undefined);
});

test('suspense : classement masqué pendant les 4 dernières rotations, jusqu’au dévoilement', () => {
  const t = E.buildSchedule(E.newTournament({ teams: teams(8), format: { type: 'roundrobin' } }));
  const slots = [...new Set(t.matches.map((m) => m.slot))].sort((a, b) => a - b);
  let st = E.rankingSuspense(t);
  assert.equal(st.from, slots.at(-4));
  assert.equal(st.hidden, false);
  for (const m of t.matches.filter((x) => x.slot < st.from)) m.status = 'done';
  assert.equal(E.rankingSuspense(t).hidden, false, 'pas encore lancée');
  t.matches.find((m) => m.slot === st.from).status = 'live';
  assert.equal(E.rankingSuspense(t).hidden, true);
  t.suspense = { revealed: true };
  assert.equal(E.rankingSuspense(t).hidden, false);
  t.suspense = { enabled: false };
  assert.equal(E.rankingSuspense(t).hidden, false);
  t.suspense = { slots: 2 };
  assert.equal(E.rankingSuspense(t).from, slots.at(-2));
  assert.equal(E.rankingSuspense(t).hidden, false);
});

test('ajout de rotations en cours de tournoi : existant intact, finales décalées, pas de conflit', () => {
  const t = E.buildSchedule(buildDemo('multisport'));
  const before = JSON.parse(JSON.stringify(t.matches.filter((m) => m.phase === 'pool')));
  const lastPool = Math.max(...before.map((m) => m.slot));
  const finals = t.matches.filter((m) => m.phase === 'bracket' && m.slot != null).map((m) => [m.id, m.slot]);
  for (const m of t.matches.filter((x) => x.slot <= 2)) { m.status = 'done'; m.sets = [[5, 3]]; }
  const r = E.addRotations(t, 2);
  assert.deepEqual(r.added, [lastPool + 1, lastPool + 2]);
  assert.equal(r.matches, 2 * t.courts.length);
  // les matchs existants n'ont pas bougé
  for (const o of before) { const m = t.matches.find((x) => x.id === o.id); assert.equal(m.slot, o.slot); assert.equal(m.teamA, o.teamA); assert.equal(m.courtId, o.courtId); }
  for (const [id, sl] of finals) assert.equal(t.matches.find((m) => m.id === id).slot, sl + 2);
  for (const s of r.added) {
    const ms = t.matches.filter((m) => m.slot === s);
    const teams = ms.flatMap((m) => [m.teamA, m.teamB]);
    assert.equal(new Set(teams).size, teams.length, 'une équipe joue deux fois dans la même rotation');
    assert.equal(new Set(ms.map((m) => m.courtId)).size, ms.length);
    for (const m of ms) { assert.equal(m.status, 'scheduled'); assert.ok(m.referee && !teams.includes(m.referee)); }
  }
  // l'équipe qui se reposait dans la 1re rotation ajoutée joue dans la 2e
  const rest1 = t.teams.map((x) => x.id).filter((id) => !t.matches.some((m) => m.slot === r.added[0] && (m.teamA === id || m.teamB === id)));
  assert.ok(rest1.every((id) => t.matches.some((m) => m.slot === r.added[1] && (m.teamA === id || m.teamB === id))));
  assert.equal(E.resolve(t).standings.A.length, 7);
  // impossible une fois les phases finales commencées
  t.matches.find((m) => m.phase === 'bracket').status = 'live';
  assert.ok(E.addRotations(t, 1).error);
});

test('variété des sports : nouveau planning multisport, rotations à venir réorganisées sans toucher au joué', () => {
  const sportsSeq = (t) => {
    const sp = Object.fromEntries(t.courts.map((c) => [c.id, c.sport]));
    let consec = 0; const last = {}, pairSp = new Set(); let dup = 0;
    for (const m of t.matches.filter((x) => x.phase === 'pool').sort((a, b) => a.slot - b.slot)) {
      for (const x of [m.teamA, m.teamB]) { if (last[x] === sp[m.courtId]) consec++; last[x] = sp[m.courtId]; }
      const k = [m.teamA, m.teamB].sort().join() + sp[m.courtId]; if (pairSp.has(k)) dup++; pairSp.add(k);
    }
    return { consec, dup };
  };
  const t = E.buildSchedule(buildDemo('multisport'));
  const q = sportsSeq(t);
  assert.equal(q.dup, 0);
  assert.ok(q.consec <= 6, `trop d'enchaînements dans le même sport : ${q.consec}`);
  // plan dégradé + 4 rotations jouées : l'optimisation améliore sans toucher au joué
  for (const m of t.matches.filter((x) => x.phase === 'pool' && x.slot % 2)) m.courtId = t.courts[(t.courts.findIndex((c) => c.id === m.courtId) + 1) % 3].id;
  for (const m of t.matches.filter((x) => x.slot < 4)) m.status = 'done';
  const before = structuredClone(t.matches), q0 = sportsSeq(t);
  E.optimizeSports(t);
  const q1 = sportsSeq(t);
  assert.ok(q1.consec < q0.consec && q1.dup <= q0.dup && q1.dup === 0);
  for (const m of t.matches.filter((x) => x.status === 'done')) { const b = before.find((x) => x.id === m.id); assert.equal(m.slot, b.slot); assert.equal(m.courtId, b.courtId); }
  for (const s of new Set(t.matches.map((m) => m.slot))) {
    const ms = t.matches.filter((m) => m.slot === s);
    const teams = ms.flatMap((m) => [m.teamA, m.teamB]).filter(Boolean);
    assert.equal(new Set(teams).size, teams.length);
    assert.equal(new Set(ms.map((m) => m.courtId)).size, ms.length);
  }
});

test('double élimination 6 équipes : repêchage et grande finale', () => {
  let t = E.newTournament({ teams: teams(6), format: { type: 'double' } });
  t = E.buildSchedule(t);
  const ids = new Set(t.matches.map((m) => m.id));
  assert.ok(ids.has('main-GF'));
  assert.ok(t.matches.some((m) => m.side === 'L'));
  // Jouer tout en faisant gagner la meilleure tête de série
  const strength = Object.fromEntries(t.teams.map((x, i) => [x.id, i]));
  for (let guard = 0; guard < 50; guard++) {
    const { resolved } = E.resolve(t);
    const next = t.matches.find((m) => m.status === 'scheduled' && resolved[m.id].a && resolved[m.id].b && resolved[m.id].a !== E.BYE && resolved[m.id].b !== E.BYE);
    if (!next) break;
    const r = resolved[next.id];
    next.sets = strength[r.a] < strength[r.b] ? [[25, 10]] : [[10, 25]];
    next.status = 'done';
  }
  const { resolved } = E.resolve(t);
  assert.equal(resolved['main-GF'].winner, t.teams[0].id);
  assert.equal(resolved['main-GF'].loser, t.teams[1].id);
  const podium = E.finalPodium(t, resolved);
  assert.deepEqual(podium, [t.teams[0].id, t.teams[1].id, t.teams[2].id]);
});

test('set terminé : écart de 2 et tie-break', () => {
  const sc = E.SCORING_PRESETS['volley-2x21'];
  assert.equal(E.setFinished(sc, 0, 21, 19), true);
  assert.equal(E.setFinished(sc, 0, 21, 20), false);
  assert.equal(E.setFinished(sc, 2, 15, 13), true);
  assert.equal(E.setFinished(sc, 2, 14, 12), false);
});

test('match au temps : nul possible, vainqueur désigné en phase finale', () => {
  const sc = E.SCORING_PRESETS['time-12'];
  assert.equal(E.matchResult({ sets: [[2, 2]] }, sc).winner, 'D');
  assert.equal(E.matchResult({ sets: [[2, 2]], tieWinner: 'B' }, sc).winner, 'B');
});

test('Téléthon : 7 équipes, 3 sports, manches 1/2/3 sans jamais rejouer le même sport contre la même équipe', () => {
  for (const legs of [1, 2, 3]) {
    const base = buildDemo('multisport');
    base.format = { type: 'roundrobin', legs };
    const t = E.buildSchedule(base);
    const st = E.scheduleStats(t);
    assert.equal(st.matches, 21 * legs);
    assert.equal(st.slots, 7 * legs);
    const seen = new Set();
    for (const m of t.matches) {
      const k = [m.teamA, m.teamB].sort().join('|') + '@' + m.courtId;
      assert.ok(!seen.has(k), `paire rejouée sur le même terrain (manches=${legs})`);
      seen.add(k);
    }
    for (const byCourt of Object.values(st.courtPerTeam)) assert.deepEqual(t.courts.map((c) => byCourt[c.id]), [2 * legs, 2 * legs, 2 * legs]);
    for (let s = 0; s < st.slots; s++) {
      const playing = t.matches.filter((m) => m.slot === s).flatMap((m) => [m.teamA, m.teamB]);
      assert.equal(new Set(playing).size, 6);
    }
  }
});

test('championnat + demi-finales (top 4)', () => {
  const base = buildDemo('multisport');
  base.format = { type: 'roundrobin', legs: 1, finalsTop: 4, thirdPlace: true };
  const t = E.buildSchedule(base);
  const st = E.scheduleStats(t);
  assert.equal(st.matches, 21 + 4);
  assert.equal(st.slots, 7 + 2);
});

test('Fluo : 18 équipes, poules de 3 → poules de niveau → matchs de classement (places 1 à 18)', () => {
  let t = E.newTournament({ teams: teams(18), courts: [1, 2, 3].map((i) => ({ id: `c${i}`, name: `T${i}`, sport: 'volley', color: '#000' })), format: { type: 'levels', poolSize: 3 }, referees: 'teams' });
  t = E.buildSchedule(t);
  const st = E.scheduleStats(t);
  const p1 = t.matches.filter((m) => m.phase === 'pool'), p2 = t.matches.filter((m) => m.phase === 'pool2'), pl = t.matches.filter((m) => m.bracketId === 'place');
  assert.equal(p1.length, 18); assert.equal(p2.length, 18); assert.equal(pl.length, 9);
  assert.equal(st.slots, 6 + 6 + 3);
  // l'arbitre en phase 1 est la 3e équipe de la poule
  for (const m of p1) assert.ok(t.pools[m.pool].includes(m.referee) && m.referee !== m.teamA && m.referee !== m.teamB);
  // jouer tout : l'équipe la mieux classée gagne toujours
  const strength = Object.fromEntries(t.teams.map((x, i) => [x.id, i]));
  for (let guard = 0; guard < 60; guard++) {
    const { resolved } = E.resolve(t);
    const next = t.matches.filter((m) => m.status === 'scheduled').sort((a, b) => a.slot - b.slot).find((m) => resolved[m.id].a && resolved[m.id].b);
    if (!next) break;
    const r = resolved[next.id];
    next.sets = strength[r.a] < strength[r.b] ? [[21, 15]] : [[15, 21]];
    next.status = 'done';
  }
  const { places, resolved } = E.resolve(t);
  assert.equal(places.filter(Boolean).length, 18);
  assert.deepEqual(places, t.teams.map((x) => x.id));
  // en phase 2, l'arbitre est le 3e membre de la poule de niveau
  for (const m of p2) assert.ok(resolved[m.id].referee && ![resolved[m.id].a, resolved[m.id].b].includes(resolved[m.id].referee));
});

test('Fluo : 15 équipes (5 poules) → la dernière poule de niveau donne directement ses places', () => {
  let t = E.newTournament({ teams: teams(15), courts: [1, 2, 3].map((i) => ({ id: `c${i}`, name: `T${i}`, sport: 'volley', color: '#000' })), format: { type: 'levels', poolSize: 3 } });
  t = E.buildSchedule(t);
  // 6+6 en poules jumelles, les 3 derniers en poule unique : places 13 à 15 directes
  assert.deepEqual(Object.values(t.pools2).map((p) => p.length), [3, 3, 3, 3, 3]);
  assert.deepEqual(t.directPlaces, { pool: 'N5', from: 13 });
});

test('équipe en retard : son prochain match est échangé avec un match plus tardif, sans conflit', () => {
  const base = buildDemo('multisport');
  base.format = { type: 'roundrobin', legs: 1 };
  const t = E.buildSchedule(base);
  const late = t.teams.find((x) => { const sl = t.matches.filter((m) => m.teamA === x.id || m.teamB === x.id).map((m) => m.slot); return !sl.includes(0) === false && [1,2,3,4,5,6].some((k) => !sl.includes(k)); }).id;
  const before = t.matches.filter((m) => m.teamA === late || m.teamB === late).map((m) => m.slot).sort((a, b) => a - b)[0];
  const r = E.postponeTeam(t, late);
  assert.ok(!r.error, r.error);
  const after = t.matches.filter((m) => m.teamA === late || m.teamB === late).map((m) => m.slot).sort((a, b) => a - b)[0];
  assert.ok(after > before);
  for (let s = 0; s < 7; s++) {
    const ids = t.matches.filter((m) => m.slot === s).flatMap((m) => [m.teamA, m.teamB]);
    assert.equal(new Set(ids).size, ids.length, `conflit au créneau ${s}`);
    const courts = t.matches.filter((m) => m.slot === s).map((m) => m.courtId);
    assert.equal(new Set(courts).size, courts.length);
  }
});

test('équipe en retard sans repos plus tard : son match part en fin de phase', () => {
  const base = buildDemo('multisport');
  base.format = { type: 'roundrobin', legs: 1 };
  const t = E.buildSchedule(base);
  const late = t.teams[0].id; // au repos à la 1re rotation, puis joue tout le temps
  const r = E.postponeTeam(t, late);
  assert.ok(!r.error && r.to > r.from);
  const slots = {};
  for (const m of t.matches) for (const x of [m.teamA, m.teamB]) { const k = m.slot + x; assert.ok(!slots[k]); slots[k] = 1; }
});

import * as C from '../public/js/club.js';
test('tournoi interne : 26 joueurs de niveaux 1 à 4 → équipes équilibrées, formule qui tient dans l’horaire', () => {
  const lv = [4, 4, 4, 3, 3, 3, 3, 3, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 4, 3, 2, 1];
  const players = lv.map((l, i) => C.newPlayer(`J${i}`, { level: l, gender: i % 3 ? 'H' : 'F', present: true }));
  const opts = C.teamOptions(players.length, 3, 4, 6);
  assert.equal(opts[0].teams, 6); // 6 équipes sur 3 terrains : tout le monde joue
  const split = C.balanceTeams(players, 6);
  assert.equal(split.flatMap((s) => s.members).length, 26);
  const totals = split.map((s) => s.total);
  assert.ok(Math.max(...totals) - Math.min(...totals) <= 2, totals.join(','));
  const women = split.map((s) => s.members.filter((p) => p.gender === 'F').length);
  assert.ok(Math.max(...women) - Math.min(...women) <= 1);
  const t = E.newTournament({ startTime: '19:30', endTime: '22:00', slotMinutes: 15, courts: [1, 2, 3].map((i) => ({ id: `c${i}`, name: `T${i}`, sport: 'volley', color: '#000' })) });
  C.applyTeams(t, split);
  const sug = C.suggestFormats(t);
  assert.ok(sug[0].fits);
  assert.ok(sug.every((s, i) => i === 0 || !s.fits || s.minPerTeam <= sug[0].minPerTeam));
});

test('rotation lancée par l’organisation : tous les matchs démarrent ensemble, pause et reprise', () => {
  const t = E.buildSchedule(buildDemo('multisport'));
  const slot = E.currentSlot(t);
  assert.equal(slot, 0);
  const started = E.startRotation(t, slot, 1000);
  assert.equal(started.length, 3);
  for (const m of t.matches.filter((x) => x.slot === 0)) { assert.equal(m.status, 'live'); assert.deepEqual(m.timer, { running: true, elapsed: 0, since: 1000 }); }
  E.toggleRotation(t, 0, 61000, false);
  assert.ok(t.matches.filter((x) => x.slot === 0).every((m) => !m.timer.running && m.timer.elapsed === 60000));
  E.toggleRotation(t, 0, 90000, true);
  assert.ok(t.matches.filter((x) => x.slot === 0).every((m) => m.timer.running && m.timer.since === 90000));
});

import * as M from '../public/js/money.js';
test('buvette : carte 10 € = 12 points, paiement en points, solde insuffisant refusé, recette comptée une seule fois', () => {
  const t = buildDemo('multisport');
  t.sales = [];
  const card = M.issueCard(t, { price: 10, points: 12, method: 'cash', name: 'Camille' });
  assert.match(card.code, /^\d{4}$/);
  assert.equal(card.balance, 12);
  // jambon-beurre 3,50 € = 4 pts ; café 1 € = 1 pt
  const r = M.cardSale(t, { code: card.code, items: [{ pid: 'jb', qty: 2 }, { pid: 'cafe', qty: 1 }] });
  assert.equal(r.pts, 9);
  assert.equal(M.findCard(t, card.code).balance, 3);
  assert.throws(() => M.cardSale(t, { code: card.code, items: [{ pid: 'jb', qty: 1 }] }), /Solde insuffisant/);
  // rejouer la même vente (file hors ligne) ne débite pas deux fois
  M.cardSale(t, { code: card.code, items: [{ pid: 'cafe', qty: 1 }], sid: 'x1' });
  M.cardSale(t, { code: card.code, items: [{ pid: 'cafe', qty: 1 }], sid: 'x1' });
  assert.equal(M.findCard(t, card.code).balance, 2);
  const st = M.buvetteStats(t);
  assert.equal(st.revenue, 10); // seulement l'achat de la carte
  assert.equal(st.top.find((p) => p.pid === 'jb').qty, 2); // le stock et les recettes suivent quand même
  const cs = M.cardsSummary(t);
  assert.deepEqual([cs.issued, cs.used, cs.left], [12, 10, 2]);
  // recharge d'une carte vierge pré-imprimée
  const [blank] = M.blankCards(t, 1);
  M.issueCard(t, { code: blank.code, price: 5, points: 6, method: 'card' });
  assert.equal(M.findCard(t, blank.code).balance, 6);
});

test('carte buvette en option à l’inscription : ajoutée au montant dû, créditée au paiement, comptée à la buvette', () => {
  const t = buildDemo('multisport');
  t.sales = []; t.cards = [];
  const team = t.teams.find((x) => x.barOption);
  const other = t.teams.find((x) => !x.barOption);
  // 5 joueurs × 5 € + carte 10 €
  assert.equal(M.teamFee(t, team), 25);
  assert.equal(M.teamDue(t, team), 35);
  assert.equal(M.teamDue(t, other), 25);
  assert.equal(M.issueTeamCard(t, other), null); // pas d'option, pas de carte
  const c = M.issueTeamCard(t, team, 'cash');
  assert.equal(c.balance, 12);
  assert.equal(team.barCard, c.code);
  assert.equal(M.issueTeamCard(t, team), null); // une seule fois
  team.payment = 'onsite';
  assert.equal(M.feesSummary(t).paid, 25); // l'option n'est pas comptée dans les inscriptions…
  assert.equal(M.buvetteStats(t).revenue, 10); // … mais à la buvette
  t.registration.barCard.per = 'player';
  team.barCard = null;
  assert.equal(M.barOption(t, team).points, 60); // 5 joueurs × 12 points
});

test('archivage : inscriptions fermées puis rétablies au désarchivage', () => {
  const t = buildDemo('multisport');
  assert.equal(t.registration.open, true);
  E.setArchived(t, true);
  assert.equal(t.archived, true); assert.equal(t.registration.open, false); assert.ok(t.archivedAt);
  E.setArchived(t, false);
  assert.equal(t.archived, false); assert.equal(t.registration.open, true); assert.equal(t.archivedAt, undefined);
});

test('titres des rotations : numéro en poules, nom du tour en phase finale', () => {
  let t = buildDemo('fluo');
  t.format = { type: 'pools', pools: 4, qualifiers: 2, finals: 'single', thirdPlace: true };
  t = E.buildSchedule(t);
  const slots = [...new Set(t.matches.map((m) => m.slot))].sort((a, b) => a - b);
  assert.equal(E.slotTitle(t, slots[0]), 'Rotation 1');
  const titles = slots.map((s) => E.slotTitle(t, s));
  assert.ok(titles.includes('1/4 de finale'));
  assert.ok(titles.includes('1/2 finale'));
  assert.match(titles.at(-1), /Finale/);
  assert.equal(E.isFinalsSlot(t, slots[0]), false);
  assert.equal(E.isFinalsSlot(t, slots.at(-1)), true);
  let f = E.buildSchedule(buildDemo('fluo'));
  const fs = [...new Set(f.matches.map((m) => m.slot))].sort((a, b) => a - b);
  assert.match(E.slotTitle(f, fs.at(-2)), /^Places \d+ à \d+$/);
});

test('lancer la rotation : un match où les joueurs ont déjà marqué démarre aussi son chrono, points gardés', async () => {
  const { buildDemo } = await import('../public/js/demo.js');
  const { buildSchedule, startRotation } = await import('../public/js/engine.js');
  const t = buildSchedule(buildDemo('multisport'));
  const first = t.matches.filter((m) => m.slot === 0);
  first[0].status = 'live'; first[0].sets = [[3, 1]];
  const started = startRotation(t, 0, 1_000_000);
  assert.ok(started.includes(first[0].id));
  assert.deepEqual(first[0].sets, [[3, 1]]);
  assert.equal(first[0].timer?.running, true);
});

test('jour J : la 1re rotation fixe l’heure de début réelle, les suivantes se recalent, l’heure se change à la main', async () => {
  const { slotTime, retimeAt, setStartTime, slotLateness, firstSlot } = await import('../public/js/engine.js');
  const t = { startTime: '20:30', slotMinutes: 12, breaks: [{ afterSlot: 1, minutes: 10 }], matches: [0, 1, 2, 3].map((slot) => ({ slot, status: 'scheduled' })) };
  const at = (h, m) => new Date(2026, 11, 4, h, m, 30).getTime();
  assert.equal(firstSlot(t), 0);
  assert.equal(retimeAt(t, 0, at(20, 47)), 17);
  assert.equal(t.startTime, '20:47');
  assert.equal(t.plannedStart, '20:30', 'heure annoncée gardée');
  assert.deepEqual([0, 1, 2, 3].map((s) => slotTime(t, s)), ['20:47', '20:59', '21:21', '21:33'], 'pause comprise');
  // rotation 3 lancée 5 min en retard : elle et les suivantes bougent, pas les précédentes
  assert.equal(slotLateness(t, 2, at(21, 26)), 5);
  retimeAt(t, 2, at(21, 26));
  assert.deepEqual([0, 1, 2, 3].map((s) => slotTime(t, s)), ['20:47', '20:59', '21:26', '21:38']);
  // changement à la main, en effaçant les recalages
  setStartTime(t, '20:40', { resetDelays: true });
  assert.deepEqual([0, 3].map((s) => slotTime(t, s)), ['20:40', '21:26']);
  assert.equal(t.plannedStart, '20:30');
  assert.equal(setStartTime(t, 'n’importe quoi'), false);
  // autour de minuit
  const n = { startTime: '23:50', slotMinutes: 20, breaks: [], matches: [{ slot: 0, status: 'scheduled' }] };
  assert.equal(retimeAt(n, 0, at(0, 5)), 15);
  assert.equal(n.startTime, '00:05');
});

test('suspense : ajouter des rotations ne refait pas apparaître un classement déjà masqué', () => {
  const t = E.buildSchedule(E.newTournament({ teams: teams(8), format: { type: 'roundrobin' } }));
  const { from } = E.rankingSuspense(t);
  for (const m of t.matches.filter((x) => x.slot < from)) m.status = 'done';
  t.matches.find((m) => m.slot === from).status = 'live';
  assert.equal(E.rankingSuspense(t).hidden, true);
  const r = E.addRotations(t, 2);
  assert.ok(!r.error, r.error);
  assert.equal(E.rankingSuspense(t).hidden, true, 'toujours masqué');
  assert.equal(E.rankingSuspense(t).from, from);
});

test('tournoi interne : nombre d’équipes et formule selon les inscrits', async () => {
  const { buildDemo } = await import('../public/js/demo.js');
  const { planInternal, planSteps } = await import('../public/js/club.js');
  const t = buildDemo('interne'); // 3 terrains, 19 h 30 – 22 h, équipes de 4 à 6
  const p24 = planInternal(t, 24);
  assert.equal(p24[0].teams, 6, '3 terrains : 6 équipes, tout le monde joue');
  assert.deepEqual(p24[0].sizes, [4, 4]);
  for (const n of [9, 14, 20, 26, 33, 40]) {
    const ps = planInternal(t, n);
    assert.ok(ps.length, `${n} inscrits : au moins une proposition`);
    for (const p of ps) {
      assert.ok(p.sizes[1] <= 6, 'jamais plus que la taille maximale');
      assert.equal(p.sizes[0] * p.teams + p.nBig, n, 'tous les inscrits ont une équipe');
      assert.ok(p.spare >= 0, 'tient dans l’horaire');
    }
    assert.ok(!ps[0].under || ps.every((p) => p.under), 'la taille prévue passe avant le petit format');
    assert.ok(ps.filter((p) => p.under).length <= 1 || ps.every((p) => p.under), 'un seul petit format proposé');
  }
  const st = planSteps(t, 22, planInternal(t, 22)[0]);
  assert.ok(st.some((s) => s.d > 0 && s.plan.teams === 6), 'palier : 6 équipes dès 24 inscrits');
});

test('tournoi interne : équipes provisoires formées au fil des inscriptions, stables et équilibrées', async () => {
  const { buildDemo } = await import('../public/js/demo.js');
  const { syncDraft, newPlayer } = await import('../public/js/club.js');
  const t = buildDemo('interne');
  const all = t.players.slice();
  t.players = []; t.teams = []; t.matches = []; delete t.plan; delete t.draft;
  all.forEach((p) => { p.present = false; });
  const where = (d) => Object.fromEntries(d.teams.flatMap((x, i) => x.ids.map((id) => [id, i])));
  let before = null, prevN = 0;
  for (const p of all) {
    t.players.push(p);
    const d = syncDraft(t);
    t.draft = d.stored;
    if (!d.teams.length) continue;
    const ids = d.teams.flatMap((x) => x.ids);
    assert.equal(ids.length, t.players.length, 'chaque inscrit a une équipe');
    assert.equal(new Set(ids).size, ids.length, 'personne dans deux équipes');
    const sizes = d.teams.map((x) => x.members.length);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, 'tailles à un joueur près');
    if (before && d.n === prevN) {
      const now = where(d);
      const moved = Object.keys(before).filter((id) => now[id] !== before[id]).length;
      assert.ok(moved <= 2, `une inscription ne chamboule pas les équipes (${moved} déplacés)`);
    }
    before = where(d); prevN = d.n;
  }
  const d = syncDraft(t);
  assert.deepEqual(syncDraft(t).stored, d.stored, 'même entrée, même résultat');
  const sums = d.teams.map((x) => x.total);
  assert.ok(Math.max(...sums) - Math.min(...sums) <= 3, 'niveaux équilibrés');
  // jour J : seuls les présents, un joueur placé à la main ne bouge plus
  t.players.forEach((p, i) => { p.present = i % 5 !== 0; });
  const st = structuredClone(t.draft);
  st.pool = 'present';
  const x = syncDraft({ ...t, draft: st });
  const pid = x.teams[0].ids[0];
  const s2 = structuredClone(x.stored);
  s2.teams[0].ids.shift(); s2.teams[1].ids.push(pid); s2.pins[pid] = true;
  t.draft = syncDraft({ ...t, draft: s2 }).stored;
  t.players.push(newPlayer('Nouvelle Arrivée', { level: 4, gender: 'F', present: true }));
  const y = syncDraft(t);
  assert.ok(y.teams[1].ids.includes(pid), 'le joueur épinglé reste dans son équipe');
  assert.equal(y.teams.flatMap((z) => z.ids).length, t.players.filter((p) => p.present).length, 'seuls les présents');
  const C = await import('../public/js/club.js');
  C.applyTeams(t, y.teams);
  assert.equal(t.teams.length, y.teams.length);
  assert.ok(t.teams.every((z) => z.playerIds.length >= 2));
});

const courts3 = () => [1, 2, 3].map((i) => ({ id: `c${i}`, name: `T${i}`, sport: 'volley', color: '#000' }));

test('composition des poules : échange avant puis après génération, refusé une fois joué', () => {
  let t = E.newTournament({ teams: teams(12), courts: courts3(), format: { type: 'pools', pools: 3, qualifiers: 2 } });
  const before = E.proposedPools(t);
  assert.equal(before.manual, false);
  const [a] = before.pools.A, [b] = before.pools.B;
  assert.ok(E.swapTeams(t, a, b).ok);
  const after = E.proposedPools(t);
  assert.equal(after.manual, true);
  assert.ok(after.pools.A.includes(b) && after.pools.B.includes(a));
  t = E.buildSchedule(t);
  assert.deepEqual(t.pools, after.pools);
  // après génération : simple permutation des identifiants, chaque équipe garde le même nombre de matchs
  const count = (id) => t.matches.filter((m) => m.teamA === id || m.teamB === id).length;
  const [c] = t.pools.A.slice(-1), [d] = t.pools.C.slice(-1);
  const nc = count(c), nd = count(d);
  assert.ok(E.swapTeams(t, c, d).ok);
  assert.ok(t.pools.A.includes(d) && t.pools.C.includes(c));
  assert.equal(count(c), nd); assert.equal(count(d), nc);
  for (const m of t.matches.filter((x) => x.phase === 'pool')) assert.ok(t.pools[m.pool].includes(m.teamA) && t.pools[m.pool].includes(m.teamB));
  // une équipe qui a joué ne bouge plus
  const m0 = t.matches.find((m) => m.teamA === c || m.teamB === c);
  m0.sets = [[25, 20]]; m0.status = 'done';
  assert.equal(E.swapTeams(t, c, t.pools.B[0]).ok, false);
});

test('brassage puis niveaux : on évite au maximum de retrouver un adversaire du brassage', () => {
  let t = E.newTournament({ teams: teams(12), courts: courts3(), format: { type: 'levels', poolSize: 3 } });
  t = E.buildSchedule(t);
  // résultats où le 1er de chaque poule de brassage est l'équipe la plus forte de la poule
  const strength = Object.fromEntries(t.teams.map((x, i) => [x.id, i]));
  for (const m of t.matches.filter((x) => x.phase === 'pool')) { m.sets = strength[m.teamA] < strength[m.teamB] ? [[21, 10]] : [[10, 21]]; m.status = 'done'; }
  const met = new Set(t.matches.filter((m) => m.phase === 'pool').flatMap((m) => [`${m.teamA}|${m.teamB}`, `${m.teamB}|${m.teamA}`]));
  const rematches = (mem) => Object.values(mem).reduce((s, l) => s + l.reduce((k, x, i) => k + l.slice(i + 1).filter((y) => met.has(`${x}|${y}`)).length, 0), 0);
  const { members2 } = E.resolve(t);
  // brut (sans échange) : on recalcule à partir des sources transversales
  const all = Object.values(members2).flat();
  assert.equal(new Set(all).size, 12);
  assert.ok(rematches(members2) <= rematches(E.resolve(t, { rawLevels: true }).members2));
  assert.equal(rematches(members2), 0);
  // et c'est stable : même résultat à chaque calcul
  assert.deepEqual(E.resolve(t).members2, members2);
});

test('tableaux de niveau : principale (1er-2e), consolante (3e), super-consolante (4e)', () => {
  let t = E.newTournament({ teams: teams(16), courts: courts3(), format: { type: 'pools', pools: 4, qualifiers: 2, tiers: 3 } });
  t = E.buildSchedule(t);
  const firstRound = (b) => t.matches.filter((m) => m.bracketId === b && m.round === 1 && m.side !== undefined && !m.id.endsWith('3P'));
  assert.equal(firstRound('main').length, 4);
  assert.equal(firstRound('cons').length, 2);
  assert.equal(firstRound('scons').length, 2);
  const ranks = (b) => [...new Set(firstRound(b).flatMap((m) => [m.srcA.rank, m.srcB.rank]))].sort();
  assert.deepEqual(ranks('main'), [1, 2]);
  assert.deepEqual(ranks('cons'), [3]);
  assert.deepEqual(ranks('scons'), [4]);
  assert.deepEqual(E.tierRanks({ tiers: 3 }, 1, 3), [[2, 2], [3, 3]]);
  assert.deepEqual(E.tierRanks({ consolation: true }, 2, 4), [[3, 4]]);
});

test('3 poules : les 1ers + le meilleur 2e en demi-finales, les autres 2es en consolante', () => {
  assert.equal(E.bestExtra({}, 3, 1), 1);
  assert.equal(E.bestExtra({}, 3, 2), 2);
  assert.equal(E.bestExtra({}, 4, 2), 0);
  assert.equal(E.bestExtra({ fillBest: false }, 3, 1), 0);
  let t = E.newTournament({ teams: teams(9), courts: courts3(), format: { type: 'pools', pools: 3, qualifiers: 1, finals: 'single', tiers: 2 } });
  t = E.buildSchedule(t);
  const main = t.matches.filter((m) => m.bracketId === 'main' && m.round === 1);
  assert.equal(main.length, 2);
  assert.ok(main.every((m) => m.srcA.type !== 'bye' && m.srcB.type !== 'bye'));
  assert.equal(main.flatMap((m) => [m.srcA, m.srcB]).filter((s) => s.type === 'cross').length, 1);
  const cons = t.matches.filter((m) => m.bracketId === 'cons').flatMap((m) => [m.srcA, m.srcB]).filter((s) => s.type === 'cross');
  assert.deepEqual(cons.map((s) => s.nth).sort(), [2, 3]);
  // on joue les poules : l'équipe A gagne tout, scores variés pour départager les 2es
  let k = 0;
  for (const m of t.matches.filter((x) => x.phase === 'pool')) { m.status = 'done'; m.sets = [[25, 10 + (k++ % 9)]]; }
  const r = E.resolve(t);
  const ids = main.flatMap((m) => [r.resolved[m.id].a, r.resolved[m.id].b]);
  const firsts = Object.values(r.standings).map((rows) => rows[0].team);
  const seconds = Object.values(r.standings).map((rows) => rows[1].team);
  assert.ok(firsts.every((id) => ids.includes(id)));
  assert.equal(ids.filter((id) => seconds.includes(id)).length, 1);
  const consIds = t.matches.filter((m) => m.bracketId === 'cons' && m.round === 1).flatMap((m) => [r.resolved[m.id].a, r.resolved[m.id].b]);
  assert.ok(!consIds.some((id) => ids.includes(id)), 'le repêché ne joue pas aussi la consolante');
});

test('niveau d’équipe : moyenne réelle de ses joueurs, sinon niveau déclaré', () => {
  const t = { players: [{ id: 'p1', level: 4 }, { id: 'p2', level: 3 }, { id: 'p3', level: 1 }], teams: [] };
  assert.equal(E.teamStrength(t, { playerIds: ['p1', 'p2'] }), 3.5);
  assert.equal(E.teamStrength(t, { level: 1 }), 3.5);
  assert.equal(E.teamStrength(t, { level: 3 }), 1.5);
  t.teams = [{ id: 'a', status: 'confirmed', level: 2, playerIds: ['p3'], seed: 1 }, { id: 'b', status: 'confirmed', level: 2, playerIds: ['p1'], seed: 2 }];
  assert.deepEqual(E.seededIds(t), ['b', 'a']);
});

test('feuille de match aux points : mener 1-0 dans un set unique ne termine pas le match', () => {
  const sc = { ...E.SCORING_PRESETS['volley-1x25'] };
  assert.equal(E.liveResult(sc, [[1, 0]]).setsA, 0);
  assert.equal(E.liveResult(sc, [[24, 20]]).setsA, 0);
  assert.equal(E.liveResult(sc, [[25, 20]]).setsA, 1);
  assert.equal(E.liveResult(sc, [[25, 24]]).setsA, 0, '2 points d’écart');
  const two = { ...E.SCORING_PRESETS['volley-2x21'] };
  assert.deepEqual([E.liveResult(two, [[21, 15], [3, 1]]).setsA, E.liveResult(two, [[21, 15], [3, 1]]).setsB], [1, 0]);
});

test('malus par set : une équipe sans fille démarre chaque set à −3', () => {
  const t = E.newTournament({ teams: ['A', 'B', 'C', 'D'].map((n, i) => E.makeTeam(n, { seed: i + 1 })), courts: [{ id: 'c1', name: 'T1', sport: 'volley', color: '#000' }, { id: 'c2', name: 'T2', sport: 'volley', color: '#000' }], format: { type: 'roundrobin', legs: 1 } });
  Object.assign(t, E.buildSchedule(t));
  const a = t.teams[0];
  a.setMalus = 3;
  assert.deepEqual(E.setStart(t, a.id, t.teams[1].id), [-3, 0]);
  assert.deepEqual(E.setStart(t, t.teams[1].id, a.id), [0, -3]);
  assert.deepEqual(E.setStart(t, t.teams[1].id, t.teams[2].id), [0, 0]);
  const slot = t.matches.find((m) => [m.teamA, m.teamB].includes(a.id)).slot;
  E.startRotation(t, slot, Date.now());
  const m = t.matches.find((x) => x.slot === slot && [x.teamA, x.teamB].includes(a.id));
  assert.equal(Math.min(...m.sets[0]), -3);
  a.setMalus = 99; // borné
  assert.equal(E.setMalusOf(t, a.id), 20);
});
