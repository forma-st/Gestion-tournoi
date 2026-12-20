import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as E from '../public/js/engine.js';
import { myNight, nightStats, badgesOf } from '../public/js/modules/soiree/logic.js';
import { encrypt, dueNotifications, okSubscription } from '../server/push.js';

const tourney = () => {
  const T = ['Aigles', 'Bisons', 'Castors', 'Daims'].map((n, i) => E.makeTeam(n, { seed: i + 1 }));
  const t = E.buildSchedule(E.newTournament({ id: 'ms', name: 'Soirée', teams: T, courts: [1, 2].map((i) => ({ id: `c${i}`, name: `Terrain ${i}`, sport: 'volley', color: '#123456' })), format: { type: 'roundrobin', finals: 'none' } }));
  return t;
};

test('ma soirée : bilan et badges d’une équipe', () => {
  const t = tourney();
  const a = t.teams[0].id;
  const mine = t.matches.filter((m) => m.teamA === a || m.teamB === a);
  // trois victoires : une large, une serrée, une remontada en deux sets gagnants
  const win = (m, sets) => { m.sets = m.teamA === a ? sets : sets.map(([x, y]) => [y, x]); m.status = 'done'; };
  win(mine[0], [[25, 12]]);
  win(mine[1], [[26, 24]]);
  win(mine[2], [[20, 25], [25, 20], [15, 10]]);
  const { resolved } = E.resolve(t);
  const s = nightStats(t, resolved, { teamId: a });
  assert.equal(s.played, 3);
  assert.equal(s.won, 3);
  assert.equal(s.ptsFor, 25 + 26 + 60);
  const b = badgesOf(t, resolved, { teamId: a }, s);
  for (const k of ['first', 'unbeaten', 'crusher', 'thriller', 'comeback']) assert.ok(b.includes(k), k);
  assert.ok(!b.includes('marathon'));
  const n = myNight(t, { teamId: t.teams[3].id });
  assert.ok(n.stats.lost >= 1);
  assert.ok(!n.badges.includes('first'));
});

test('notifications : chiffrement conforme au vecteur de la RFC 8291', () => {
  const out = encrypt({ keys: { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' } }, 'When I grow up, I want to be a watermelon', { asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', salt: 'DGv6ra1nlYgDCS1FRnbzlw' });
  assert.equal(out.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('notifications : seuls les services de notification connus sont acceptés', () => {
  const keys = { p256dh: crypto.createECDH('prime256v1').generateKeys().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') };
  assert.ok(okSubscription({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys }));
  assert.ok(okSubscription({ endpoint: 'https://web.push.apple.com/abc', keys }));
  assert.ok(!okSubscription({ endpoint: 'https://evil.example/hook', keys }), 'jamais une adresse quelconque');
  assert.ok(!okSubscription({ endpoint: 'http://fcm.googleapis.com/x', keys }));
  assert.ok(!okSubscription({ endpoint: 'https://fcm.googleapis.com/x', keys: { ...keys, auth: 'xx' } }));
});

test('notifications : « juste après » au début du match d’avant, « à vous » à sa fin, jamais deux fois', () => {
  const t = tourney();
  const first = t.matches.filter((m) => m.courtId === 'c1').sort((a, b) => a.slot - b.slot);
  const [m1, m2] = first;
  const sub = (teamId) => ({ id: teamId, endpoint: 'https://fcm.googleapis.com/x', keys: {}, teamId, sent: [] });
  t.push = [sub(m2.teamA), sub(m2.teamB), sub('autre')];
  const prev = structuredClone(t);
  m1.status = 'live';
  let due = dueNotifications(prev, t);
  assert.equal(due.length, 2);
  assert.match(due[0].msg.body, /juste après sur le Terrain 1 contre/);
  const prev2 = structuredClone(t);
  m1.status = 'done';
  due = dueNotifications(prev2, t);
  assert.equal(due.length, 2);
  assert.match(due[0].msg.body, /C’est à vous sur le Terrain 1/);
  for (const d of due) d.sub.sent.push(d.key);
  assert.equal(dueNotifications(prev2, t).length, 0, 'déjà envoyée');
  assert.equal(dueNotifications(t, t).length, 0, 'rien n’a changé');
});

test('serveur : abonnement, notification chiffrée envoyée au service, puis notée', async () => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path'), http = await import('node:http');
  const { spawn } = await import('node:child_process');
  const { buildDemo } = await import('../public/js/demo.js');
  const got = [];
  const fake = http.createServer((req, res) => { let n = 0; req.on('data', (c) => { n += c.length; }); req.on('end', () => { got.push({ auth: req.headers.authorization, enc: req.headers['content-encoding'], n }); res.writeHead(201); res.end(); }); });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const fhost = `127.0.0.1:${fake.address().port}`;
  const PORT = 27000 + Math.floor(Math.random() * 1000), B = `http://127.0.0.1:${PORT}`;
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'rotation-push-'));
  const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, HOST: '127.0.0.1', NO_CAFFEINATE: '1', ADMIN_KEY: '', PUSH_TEST_HOST: fhost }, stdio: 'ignore' });
  try {
    for (let i = 0; i < 50; i++) { try { await fetch(`${B}/api/ping`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    const t = E.buildSchedule(buildDemo('multisport'));
    t.id = 'push-1';
    t.modules = { ...(t.modules || {}), notif: { on: true } };
    const json = { 'content-type': 'application/json' };
    assert.equal((await fetch(`${B}/api/tournaments`, { method: 'POST', headers: json, body: JSON.stringify(t) })).status, 201);
    const key = (await (await fetch(`${B}/api/push-key`)).json()).key;
    assert.equal(Buffer.from(key, 'base64url').length, 65);
    const admin = { ...json, 'x-admin-pin': t.adminPin };
    let doc = await (await fetch(`${B}/api/t/${t.id}`, { headers: admin })).json();
    const court = doc.courts[0].id;
    const [m1, m2] = doc.matches.filter((m) => m.courtId === court && m.status === 'scheduled' && m.teamA).sort((a, b) => a.slot - b.slot);
    const sub = { endpoint: `http://${fhost}/sub/1`, keys: { p256dh: crypto.createECDH('prime256v1').generateKeys().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } };
    const bad = await fetch(`${B}/api/t/${t.id}/push`, { method: 'POST', headers: json, body: JSON.stringify({ sub: { ...sub, endpoint: 'https://evil.example/x' }, teamId: m2.teamA }) });
    assert.equal(bad.status, 400);
    assert.equal((await fetch(`${B}/api/t/${t.id}/push`, { method: 'POST', headers: json, body: JSON.stringify({ sub, teamId: m2.teamA }) })).status, 200);
    assert.equal((await (await fetch(`${B}/api/t/${t.id}`)).json()).push, undefined, 'abonnements jamais publics');
    const score = (status) => fetch(`${B}/api/t/${t.id}/score`, { method: 'POST', headers: admin, body: JSON.stringify({ matchId: m1.id, sets: [[10, 8]], status }) });
    assert.equal((await score('live')).status, 200);
    assert.equal(got.length, 1, 'une notification « juste après »');
    assert.match(got[0].auth, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/);
    assert.equal(got[0].enc, 'aes128gcm');
    assert.equal((await score('live')).status, 200);
    assert.equal(got.length, 1, 'pas deux fois');
    assert.equal((await score('done')).status, 200);
    assert.equal(got.length, 2, 'puis « c’est à vous »');
    doc = await (await fetch(`${B}/api/t/${t.id}`, { headers: admin })).json();
    assert.equal(doc.push[0].sent.length, 2);
  } finally {
    await new Promise((ok) => { srv.once('exit', ok); srv.kill(); });
    fake.close();
    fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 5 });
  }
});
