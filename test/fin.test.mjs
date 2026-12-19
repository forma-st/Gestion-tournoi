import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import * as E from '../public/js/engine.js';
import { buildDemo } from '../public/js/demo.js';

const teams = (n) => Array.from({ length: n }, (_, i) => E.makeTeam(`Équipe ${i + 1}`, { seed: i + 1 }));
const courts = (n) => Array.from({ length: n }, (_, i) => ({ id: `c${i + 1}`, name: `T${i + 1}`, sport: 'volley', color: '#000' }));
// la meilleure tête de série gagne toujours, 25-20 par set
function play(t, m) {
  const R = E.resolve(t).resolved[m.id];
  const ord = Object.fromEntries(t.teams.map((x, i) => [x.id, i]));
  const aWins = ord[R.a] < ord[R.b];
  const sc = E.scoringFor(t, m);
  m.sets = Array.from({ length: sc.setsToWin || 1 }, () => (aWins ? [25, 20] : [20, 25]));
  m.status = 'done';
}

test('terminer maintenant : matchs restants annulés, classement arrêté, podium, reprise possible', () => {
  const t = E.buildSchedule(E.newTournament({ teams: teams(8), courts: courts(2), format: { type: 'pools', pools: 2, qualifiers: 2, finals: 'single', thirdPlace: true } }));
  assert.equal(E.canFinishNow(t), false, 'rien de joué : pas d’arrêt');
  const pool = t.matches.filter((m) => m.phase === 'pool').sort((a, b) => a.slot - b.slot);
  // on joue les 2/3 des poules, un match est en cours au moment de l'arrêt
  const cut = Math.floor((pool.length * 2) / 3);
  pool.slice(0, cut).forEach((m) => play(t, m));
  pool[cut].status = 'live'; pool[cut].sets = [[12, 8]]; pool[cut].timer = { running: true, elapsed: 1000, since: 1_000 };
  assert.equal(E.canFinishNow(t), true);
  const before = JSON.stringify(t.matches.filter((m) => m.status === 'done'));
  const n = E.finishNow(t, 5_000);
  assert.equal(n, t.matches.filter((m) => m.status === 'cancelled').length);
  assert.ok(n > 0);
  assert.equal(JSON.stringify(t.matches.filter((m) => m.status === 'done')), before, 'les matchs joués ne bougent pas');
  assert.ok(!t.matches.some((m) => m.status === 'scheduled' || m.status === 'live'));
  assert.equal(pool[cut].timer.running, false);
  assert.equal(pool[cut].timer.elapsed, 5_000, 'chrono figé au moment de l’arrêt');
  assert.equal(E.currentSlot(t), null);
  assert.equal(E.canFinishNow(t), false);

  const rows = E.earlyRanking(t);
  assert.equal(rows.length, 8);
  assert.deepEqual(rows.map((r) => r.rank), [1, 2, 3, 4, 5, 6, 7, 8]);
  // les têtes de série 1 et 2 (premières de chaque poule, invaincues) sont devant
  assert.deepEqual(new Set(rows.slice(0, 2).map((r) => r.team)), new Set([t.teams[0].id, t.teams[1].id]));
  assert.deepEqual(E.finalPodium(t, E.resolve(t).resolved), rows.slice(0, 3).map((r) => r.team));

  E.resumeTournament(t);
  assert.ok(!t.endedEarly);
  assert.equal(pool[cut].status, 'live');
  assert.deepEqual(pool[cut].sets, [[12, 8]], 'score du match en cours conservé');
  assert.ok(!t.matches.some((m) => m.status === 'cancelled'));
  assert.equal(E.currentSlot(t) != null, true);
});

test('classement arrêté : moyenne par match, et le tour atteint en phase finale passe avant', () => {
  const t = E.buildSchedule(E.newTournament({ teams: teams(8), courts: courts(4), format: { type: 'pools', pools: 2, qualifiers: 2, finals: 'single', thirdPlace: true } }));
  for (const m of t.matches.filter((x) => x.phase === 'pool')) play(t, m);
  // demi-finales jouées, l'outsider (3e tête de série) gagne la sienne
  const R = E.resolve(t).resolved;
  const semis = t.matches.filter((m) => m.phase === 'bracket' && m.bracketId === 'main' && R[m.id].a && R[m.id].b && !m.id.endsWith('3P'));
  assert.equal(semis.length, 2);
  for (const m of semis) play(t, m);
  const surprise = semis[0];
  const r0 = E.resolve(t).resolved[surprise.id];
  const ord = Object.fromEntries(t.teams.map((x, i) => [x.id, i]));
  const loserFav = ord[r0.a] < ord[r0.b];
  surprise.sets = surprise.sets.map(() => (loserFav ? [20, 25] : [25, 20])); // le moins bien classé gagne
  E.finishNow(t, Date.now());
  const rows = E.earlyRanking(t);
  const finalists = rows.slice(0, 2).map((r) => r.team);
  const R2 = E.resolve(t).resolved;
  assert.deepEqual(new Set(finalists), new Set(semis.map((m) => R2[m.id].winner)), 'les vainqueurs des demies sont 1er et 2e');
  assert.ok(rows.slice(0, 2).every((r) => r.stage === 2) && rows.slice(2, 4).every((r) => r.stage === 1));
  // les non qualifiés suivent, classés à la moyenne
  for (const r of rows.slice(4)) assert.equal(r.stage, 0);
});

test('classement arrêté : une équipe avec des matchs de moins n’est pas pénalisée', () => {
  const t = E.buildSchedule(E.newTournament({ teams: teams(6), courts: courts(3), format: { type: 'roundrobin', legs: 1 } }));
  const [a, b, c, d, e, f] = t.teams.map((x) => x.id);
  const find = (x, y) => t.matches.find((m) => (m.teamA === x && m.teamB === y) || (m.teamA === y && m.teamB === x));
  const win = (w, l) => { const m = find(w, l); m.sets = [m.teamA === w ? [25, 20] : [20, 25]]; m.status = 'done'; };
  // A : 2 matchs, 2 victoires. B : 4 matchs, 3 victoires (plus de points au total, moins par match)
  win(a, c); win(a, d);
  win(b, c); win(b, d); win(b, e); win(f, b); win(c, f);
  E.finishNow(t);
  const rows = E.earlyRanking(t);
  assert.equal(rows[0].team, a, 'A devant : 3 pts par match contre 2,25');
  assert.equal(rows[1].team, b);
  assert.ok(rows.find((r) => r.team === b).rankPts > rows.find((r) => r.team === a).rankPts);
});

// ------------------------------------------------------------------ par le serveur
const PORT = 24000 + Math.floor(Math.random() * 1000);
const B = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'rotation-fin-'));
let srv;
before(async () => {
  srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, HOST: '127.0.0.1', NO_CAFFEINATE: '1', ADMIN_KEY: '' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(`${B}/api/ping`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('serveur injoignable');
});
after(async () => { await new Promise((ok) => { srv.once('exit', ok); srv.kill(); }); fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 5 }); });

test('serveur : un match annulé par l’arrêt du tournoi refuse les scores, la reprise les accepte', async () => {
  const t = E.buildSchedule(buildDemo('multisport'));
  t.id = 'fin-1';
  const json = { 'content-type': 'application/json' };
  assert.equal((await fetch(`${B}/api/tournaments`, { method: 'POST', headers: json, body: JSON.stringify(t) })).status, 201);
  const admin = { ...json, 'x-admin-pin': t.adminPin };
  const get = async () => (await fetch(`${B}/api/t/${t.id}`, { headers: admin })).json();
  const put = async (doc) => fetch(`${B}/api/t/${t.id}`, { method: 'PUT', headers: admin, body: JSON.stringify({ baseVersion: doc.version, doc }) });
  let doc = await get();
  const first = doc.matches.find((m) => m.status === 'scheduled' && m.teamA);
  first.sets = [[25, 20]]; first.status = 'done';
  E.finishNow(doc);
  assert.equal((await put(doc)).status, 200);
  doc = await get();
  assert.ok(doc.endedEarly);
  const victim = doc.matches.find((m) => m.status === 'cancelled');
  const score = (m) => fetch(`${B}/api/t/${t.id}/score`, { method: 'POST', headers: admin, body: JSON.stringify({ matchId: m.id, sets: [[3, 1]], status: 'live' }) });
  const r = await score(victim);
  assert.equal(r.status, 409);
  E.resumeTournament(doc);
  assert.equal((await put(doc)).status, 200);
  assert.equal((await score(victim)).status, 200);
});

test('serveur : ronde suisse, une équipe saisit son score avec son code, la ronde suivante attend', async () => {
  const t = E.buildSchedule(E.newTournament({ teams: teams(6), courts: courts(3), format: { type: 'swiss', rounds: 3 } }));
  t.id = 'sw-1'; t.adminPin = '4826';
  const json = { 'content-type': 'application/json' };
  assert.equal((await fetch(`${B}/api/tournaments`, { method: 'POST', headers: json, body: JSON.stringify(t) })).status, 201);
  const doc = await (await fetch(`${B}/api/t/${t.id}`, { headers: { 'x-admin-pin': '4826' } })).json();
  const R = E.resolve(doc).resolved;
  const r1 = doc.matches.find((m) => m.round === 1);
  const team = doc.teams.find((x) => x.id === R[r1.id].a);
  const score = (m, pin, ip) => fetch(`${B}/api/t/${t.id}/score`, { method: 'POST', headers: { ...json, 'x-forwarded-for': ip }, body: JSON.stringify({ matchId: m.id, pin, sets: [[25, 20]], status: 'done' }) });
  const r = await score(r1, team.pin, '10.9.0.1');
  assert.equal(r.status, 200, 'l’équipe du match peut saisir');
  const after = await (await fetch(`${B}/api/t/${t.id}`, { headers: { 'x-admin-pin': '4826' } })).json();
  const fixed = after.matches.filter((m) => m.round === 1);
  assert.ok(fixed.every((m) => m.teamA && m.teamB), 'ronde 1 figée');
  const r2 = after.matches.find((m) => m.round === 2);
  assert.equal((await score(r2, '4826', '10.9.0.2')).status, 409, 'ronde 2 pas encore connue');
});
