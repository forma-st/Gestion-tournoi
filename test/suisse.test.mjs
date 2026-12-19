import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/js/engine.js';

const teams = (n) => Array.from({ length: n }, (_, i) => E.makeTeam(`Équipe ${i + 1}`, { seed: i + 1 }));
const courts = (n) => Array.from({ length: n }, (_, i) => ({ id: `c${i + 1}`, name: `T${i + 1}`, sport: 'volley', color: '#000' }));
const swiss = (n, c = 3, over = {}) => E.buildSchedule(E.newTournament({ teams: teams(n), courts: courts(c), format: { type: 'swiss', ...over } }));
// joue une ronde : la meilleure tête de série gagne (ou l'inverse si upset)
function playRound(t, r, upset = () => false) {
  E.fixSwiss(t);
  const { resolved } = E.resolve(t);
  const ord = Object.fromEntries(t.teams.map((x, i) => [x.id, i]));
  for (const m of t.matches.filter((x) => x.phase === 'swiss' && x.round === r)) {
    const { a, b } = resolved[m.id];
    assert.ok(a && b, `ronde ${r} : affiche connue`);
    m.teamA = a; m.teamB = b;
    const fav = ord[a] < ord[b];
    m.sets = [(fav !== upset(m)) ? [25, 20] : [20, 25]];
    m.status = 'done';
  }
}

test('ronde suisse 8 équipes : 4 rondes, ronde 1 en pli, jamais de revanche, rondes jamais mélangées', () => {
  const t = swiss(8, 3);
  assert.equal(E.swissRounds(t.format, 8), 4);
  const sw = t.matches.filter((m) => m.phase === 'swiss');
  assert.equal(sw.length, 16);
  // une rotation ne contient qu'une seule ronde
  const bySlot = {};
  for (const m of sw) (bySlot[m.slot] ??= new Set()).add(m.round);
  assert.ok(Object.values(bySlot).every((s) => s.size === 1));
  let R = E.resolve(t);
  const id = (k) => t.teams[k - 1].id;
  assert.deepEqual(R.swiss.pairs[1], [[id(1), id(5)], [id(2), id(6)], [id(3), id(7)], [id(4), id(8)]]);
  assert.equal(R.swiss.pairs[2], undefined, 'ronde 2 inconnue tant que la 1 n’est pas finie');
  const met = new Set();
  for (let r = 1; r <= 4; r++) {
    playRound(t, r, (m) => m.round === 2 && m.memA === 0);
    R = E.resolve(t);
    for (const [a, b] of R.swiss.pairs[r]) { assert.ok(!met.has(`${a}|${b}`), `revanche ronde ${r}`); met.add(`${a}|${b}`); met.add(`${b}|${a}`); }
  }
  // chacun a joué 4 matchs ; classement complet
  assert.ok(R.standings.A.every((row) => row.played === 4));
  assert.equal(R.poolDone.A, true);
  // ronde 2 : les gagnants de la ronde 1 entre eux
  const winners1 = new Set([1, 2, 3, 4].map(id));
  for (const [a, b] of R.swiss.pairs[2]) assert.equal(winners1.has(a), winners1.has(b));
  assert.equal(E.finalPodium(t, R.resolved).length, 3);
});

test('ronde suisse impaire : une équipe exemptée par ronde, jamais deux fois, avec les points d’une victoire', () => {
  const t = swiss(7, 3, { rounds: 4 });
  const byes = [];
  for (let r = 1; r <= 4; r++) { playRound(t, r); byes.push(E.resolve(t).swiss.byes[r]); }
  assert.equal(new Set(byes).size, 4);
  const rows = E.resolve(t).standings.A;
  for (const id of byes) {
    const row = rows.find((x) => x.team === id);
    assert.equal(row.byes, 1);
    assert.equal(row.played, 3);
    assert.equal(row.rankPts, row.won * 3 + 3);
  }
  assert.equal(E.scheduleStats(t).perTeam[t.teams[0].id], 4);
});

test('ronde suisse : une ronde lancée est figée, corriger un score d’avant ne change plus ses affiches', () => {
  const t = swiss(6, 3);
  playRound(t, 1);
  const r2 = t.matches.filter((m) => m.round === 2);
  r2[0].status = 'live';
  assert.equal(E.fixSwiss(t), r2.length);
  const before = r2.map((m) => [m.teamA, m.teamB]);
  // on inverse tous les résultats de la ronde 1
  for (const m of t.matches.filter((x) => x.round === 1)) m.sets = [[m.sets[0][1], m.sets[0][0]]];
  const { resolved } = E.resolve(t);
  assert.deepEqual(r2.map((m) => [resolved[m.id].a, resolved[m.id].b]), before);
});

test('ronde suisse + phase finale : les 4 premiers en demi-finales, après la dernière ronde', () => {
  const t = swiss(10, 4, { finalsTop: 4, thirdPlace: true });
  const last = Math.max(...t.matches.filter((m) => m.phase === 'swiss').map((m) => m.slot));
  const br = t.matches.filter((m) => m.phase === 'bracket');
  assert.ok(br.length >= 3 && br.every((m) => m.slot > last));
  const R0 = E.resolve(t);
  assert.ok(br.every((m) => !R0.resolved[m.id].a));
  for (let r = 1; r <= E.swissRounds(t.format, 10); r++) playRound(t, r);
  const R = E.resolve(t);
  const semi = br.filter((m) => R.resolved[m.id].a && R.resolved[m.id].b);
  assert.equal(semi.length, 2);
  assert.equal(R.resolved[semi[0].id].a, R.standings.A[0].team);
});

test('appariement : retour en arrière quand le glouton mènerait à une revanche forcée', () => {
  // A-B et C-D déjà joués ; ordre A B C D : glouton A-C puis B-D, possible ; on interdit aussi A-C
  const met = new Set(['A|B', 'B|A', 'C|D', 'D|C', 'A|C', 'C|A']);
  const { pairs } = E.pairSwiss(['A', 'B', 'C', 'D'], met);
  assert.deepEqual(pairs, [['A', 'D'], ['B', 'C']]);
});
