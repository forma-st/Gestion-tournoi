import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import * as E from '../public/js/engine.js';
import { buildDemo } from '../public/js/demo.js';
import { pollCounts, cleanText, hasLink, publicFunParts } from '../public/js/modules/fun/logic.js';

test('animations : textes nettoyés, liens repérés', () => {
  assert.equal(cleanText('  Allez\n\n les   Aigles\u0000 ', 140), 'Allez les Aigles');
  assert.ok(hasLink('va sur www.truc.fr'));
  assert.ok(hasLink('https://x.y'));
  assert.ok(hasLink('promo sur arnaque.com'));
  assert.ok(!hasLink('Allez les bleus !'));
});

test('animations : totaux du pronostic, identiques avec les données complètes ou publiques', () => {
  const t = { teams: [{ id: 'a', status: 'confirmed' }, { id: 'b', status: 'confirmed' }], fun: { poll: { votes: { x1: 'a', x2: 'a', x3: 'b', x4: 'zz' } } } };
  const c = pollCounts(t);
  assert.equal(c.total, 4);
  assert.deepEqual(c.rows.map((r) => [r.team, r.n]), [['a', 2], ['b', 1]]);
  const pub = publicFunParts(t);
  assert.equal(pub.poll.votes, undefined, 'les empreintes des téléphones restent privées');
  assert.deepEqual(pollCounts({ ...t, fun: pub }).rows.map((r) => r.n), [2, 1]);
});

const PORT = 26000 + Math.floor(Math.random() * 1000);
const B = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'rotation-fun-'));
let srv;
before(async () => {
  srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, HOST: '127.0.0.1', NO_CAFFEINATE: '1', ADMIN_KEY: '' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(`${B}/api/ping`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('serveur injoignable');
});
after(async () => { await new Promise((ok) => { srv.once('exit', ok); srv.kill(); }); fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 5 }); });

test('serveur : mur des supporters relu, pronostic un vote par téléphone', async () => {
  const t = E.buildSchedule(buildDemo('multisport'));
  t.id = 'fun-1';
  const json = { 'content-type': 'application/json' };
  assert.equal((await fetch(`${B}/api/tournaments`, { method: 'POST', headers: json, body: JSON.stringify(t) })).status, 201);
  const admin = { ...json, 'x-admin-pin': t.adminPin };
  const fun = (body, ip = '10.0.0.1') => fetch(`${B}/api/t/${t.id}/fun`, { method: 'POST', headers: { ...json, 'x-forwarded-for': ip }, body: JSON.stringify(body) });
  const pub = async () => (await fetch(`${B}/api/t/${t.id}`)).json();
  assert.equal((await fun({ kind: 'cheer', text: 'Allez !' })).status, 403, 'module éteint');
  let doc = await (await fetch(`${B}/api/t/${t.id}`, { headers: admin })).json();
  doc.modules = { ...(doc.modules || {}), fun: { on: true } };
  assert.equal((await fetch(`${B}/api/t/${t.id}`, { method: 'PUT', headers: admin, body: JSON.stringify({ baseVersion: doc.version, doc }) })).status, 200);

  const r1 = await fun({ kind: 'cheer', name: 'Léa', text: 'Allez les bleus !', team: doc.teams[0].id });
  assert.equal(r1.status, 201);
  assert.equal((await r1.json()).status, 'wait');
  assert.equal((await fun({ kind: 'cheer', text: 'Gagnez sur www.arnaque.fr' })).status, 400);
  assert.equal((await pub()).fun.wall.length, 0, 'en attente : invisible du public');
  doc = await (await fetch(`${B}/api/t/${t.id}`, { headers: admin })).json();
  doc.fun.wall[0].status = 'ok';
  const put = await (await fetch(`${B}/api/t/${t.id}`, { method: 'PUT', headers: admin, body: JSON.stringify({ baseVersion: doc.version, doc }) })).json();
  assert.ok(put.rev.fun >= 1);
  assert.equal((await pub()).fun.wall[0].text, 'Allez les bleus !');

  const [a, b] = doc.teams.filter((x) => x.status === 'confirmed');
  const dev1 = 'a'.repeat(24), dev2 = 'b'.repeat(24);
  assert.equal((await fun({ kind: 'vote', team: a.id, device: dev1 })).status, 200);
  assert.equal((await fun({ kind: 'vote', team: b.id, device: dev1 })).status, 200, 'il peut changer d’avis');
  assert.equal((await fun({ kind: 'vote', team: b.id, device: dev2 }, '10.0.0.2')).status, 200);
  assert.equal((await fun({ kind: 'vote', team: 'inconnue', device: dev2 })).status, 400);
  assert.equal((await fun({ kind: 'vote', team: a.id, device: 'pas-hex' })).status, 400);
  let p = await pub();
  assert.deepEqual(p.fun.poll.counts, { [b.id]: 2 }, 'un vote par téléphone');
  assert.equal(p.fun.poll.votes, undefined);
  doc = await (await fetch(`${B}/api/t/${t.id}`, { headers: admin })).json();
  doc.fun.poll.closed = true;
  assert.equal((await fetch(`${B}/api/t/${t.id}`, { method: 'PUT', headers: admin, body: JSON.stringify({ baseVersion: doc.version, doc }) })).status, 200);
  assert.equal((await fun({ kind: 'vote', team: a.id, device: 'c'.repeat(24) }, '10.0.0.3')).status, 409);
});
