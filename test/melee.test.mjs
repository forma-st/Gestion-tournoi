import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/js/engine.js';
import * as M from '../public/js/formats/melee.js';
import { newPlayer } from '../public/js/club.js';

const courts = (n) => Array.from({ length: n }, (_, i) => ({ id: `c${i + 1}`, name: `T${i + 1}`, sport: 'volley', color: '#000' }));
function melee(nPlayers, nCourts, format = {}) {
  const t = E.newTournament({ entry: 'players', courts: courts(nCourts), format: { type: 'melee', ...format }, startTime: '19:00', endTime: '22:00', slotMinutes: 20 });
  t.players = Array.from({ length: nPlayers }, (_, i) => newPlayer(`Joueur${i + 1} Nom`, { level: 1 + (i % 4), gender: i % 3 === 0 ? 'F' : 'H', present: true }));
  return t;
}
const mateCounts = (t) => { const c = {}; for (const ids of Object.values(t.melee.teams)) for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) { const k = [ids[i], ids[j]].sort().join(); c[k] = (c[k] || 0) + 1; } return c; };

test('mêlée 26 joueurs / 3 terrains : 6 équipes par rotation, tout le monde joue, horaire respecté', () => {
  const t0 = melee(26, 3);
  const p = M.meleePlan(t0);
  assert.deepEqual([p.size, p.courts, p.teams, p.extra, p.resting, p.rounds], [4, 3, 6, 2, 0, 9]);
  const t = E.buildSchedule(t0, { seed: 7 });
  assert.equal(t.matches.length, 27);
  for (let r = 1; r <= 9; r++) {
    const ms = t.matches.filter((m) => m.round === r);
    assert.equal(ms.length, 3);
    assert.ok(ms.every((m) => m.slot === r - 1));
    const ids = ms.flatMap((m) => [...t.melee.teams[m.teamA], ...t.melee.teams[m.teamB]]);
    assert.equal(ids.length, 26, 'chaque joueur une fois par rotation');
    assert.equal(new Set(ids).size, 26);
    assert.ok(new Set(ms.map((m) => m.courtId)).size === 3);
  }
  assert.ok(Math.max(...Object.values(mateCounts(t))) <= 2, 'jamais plus de 2 fois avec le même coéquipier');
  // mixité : chaque équipe a au moins une fille (9 filles pour 6 équipes)
  const isF = Object.fromEntries(t.players.map((p) => [p.id, p.gender === 'F']));
  assert.ok(Object.values(t.melee.teams).every((ids) => ids.some((id) => isF[id])));
  // noms d'équipe = prénoms
  assert.match(M.meleeTeamName(t, t.matches[0].teamA), /^Joueur\d+( · Joueur\d+){3,4}$/);
});

test('mêlée avec repos : les joueurs en trop se reposent à tour de rôle, équitablement', () => {
  const t = E.buildSchedule(melee(19, 2, { teamSize: 4, extras: 'rest', rounds: 6 }), { seed: 3 });
  assert.equal(t.melee.plan.resting, 3);
  const rests = {};
  for (const ids of Object.values(t.melee.rest)) { assert.equal(ids.length, 3); for (const id of ids) rests[id] = (rests[id] || 0) + 1; }
  const counts = t.players.map((p) => rests[p.id] || 0);
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, 'repos répartis');
  const prog = M.meleeScheduleOf(t, t.players[0].id);
  assert.equal(prog.length, 6);
  assert.equal(prog.filter((x) => x.rest).length, rests[t.players[0].id] || 0);
  const m = prog.find((x) => x.match);
  assert.equal(m.mates.length, 3); assert.equal(m.foes.length, 4);
});

test('mêlée : classement individuel à la moyenne, le repos ne pénalise pas', () => {
  const t = E.buildSchedule(melee(10, 1, { teamSize: 4, extras: 'rest', rounds: 5 }), { seed: 11 });
  for (const m of t.matches) { m.sets = [[25, 18]]; m.status = 'done'; }
  const rows = M.meleeStandings(t);
  assert.equal(rows.length, 10);
  // tous les gagnants (équipe A) ont 3 pts par match
  for (const r of rows) assert.equal(r.rankPts, r.won * 3);
  const top = rows[0];
  assert.equal(top.avg, top.played ? (top.won * 3) / top.played : 0);
  assert.ok(rows.every((r, i) => i === 0 || rows[i - 1].avg >= r.avg));
  // le moteur résout les matchs (feuille de match, grand écran) et le podium par équipe est vide
  const { resolved } = E.resolve(t);
  assert.equal(resolved[t.matches[0].id].a, t.matches[0].teamA);
  assert.deepEqual(E.finalPodium(t, resolved), []);
});

test('mêlée : pas assez de joueurs, aucun match ; tirage reproductible avec la même graine', () => {
  const few = E.buildSchedule(melee(3, 2), { seed: 1 });
  assert.equal(few.matches.length, 0);
  const a = E.buildSchedule(melee(16, 2), { seed: 5 }), b = E.buildSchedule(melee(16, 2), { seed: 5 });
  // mêmes ids de joueurs ? non (aléatoires) : on compare la forme
  assert.equal(a.matches.length, b.matches.length);
  assert.deepEqual(Object.values(a.melee.teams).map((x) => x.length), Object.values(b.melee.teams).map((x) => x.length));
});
