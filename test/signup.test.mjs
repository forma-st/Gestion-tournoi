// Inscriptions avancées : place bloquée, paiement, expiration, liste d'attente avec priorités, désistement.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildDemo } from '../public/js/demo.js';
import { entryStatus, sweep, waitlist, placesLeft, teamStatus } from '../public/js/modules/signup/logic.js';

const H = 3600000;
const base = (on = true) => ({ id: 'x', registration: { open: true, maxTeams: 2, fee: 10 }, modules: on ? { signup: { on: true } } : {}, teams: [], matches: [] });
const add = (t, id, now, extra = {}) => { const x = { id, name: id, payment: 'unpaid', createdAt: new Date(now).toISOString(), ...extra }; Object.assign(x, entryStatus(t, x, now)); t.teams.push(x); return x; };

test('place bloquée, liste d’attente, priorité, expiration et paiement', () => {
  const t = base();
  const t0 = Date.parse('2027-02-01T10:00:00Z');
  const a = add(t, 'A', t0), b = add(t, 'B', t0 + 1000);
  assert.equal(a.status, 'hold'); assert.equal(b.status, 'hold');
  assert.equal(Date.parse(a.holdUntil) - t0, 48 * H);
  const c = add(t, 'C', t0 + 2000), d = add(t, 'D', t0 + 3000, { priority: 1 });
  assert.equal(c.status, 'waitlist');
  assert.deepEqual(waitlist(t).map((x) => x.id), ['D', 'C'], 'la priorité passe devant l’ordre d’inscription');
  // A paie : confirmée
  a.payment = 'paid';
  assert.deepEqual(sweep(t, t0 + H).map((e) => e.what), ['confirmed']);
  assert.equal(a.status, 'confirmed');
  // B ne paie pas : à l'échéance sa place va à D (prioritaire), qui a 48 h à son tour
  const ev = sweep(t, t0 + 49 * H);
  assert.deepEqual(ev.map((e) => `${e.team}:${e.what}`), ['B:expired', 'D:offered']);
  assert.equal(d.status, 'hold');
  assert.equal(Date.parse(d.holdUntil), t0 + 49 * H + 48 * H);
  assert.equal(placesLeft(t), 0);
  assert.equal(teamStatus(t, c, t0 + 49 * H).rank, 1, 'C devient 1re de la liste');
  assert.equal(teamStatus(t, c).pin, undefined, 'pas de code PIN en liste d’attente');
  assert.equal(sweep(t, t0 + 50 * H).length, 0, 'rien de plus à faire');
});

test('le tournoi commencé : plus d’expiration ni de promotion', () => {
  const t = base();
  const t0 = Date.now();
  add(t, 'A', t0); add(t, 'B', t0); add(t, 'C', t0);
  t.matches = [{ status: 'live' }];
  assert.equal(sweep(t, t0 + 100 * H).length, 0);
});

test('sans le module, rien ne change : inscription confirmée, pas de place bloquée', () => {
  const t = base(false);
  const a = add(t, 'A', Date.now());
  assert.equal(a.status, 'confirmed');
  assert.equal(sweep(t).length, 0);
});

// ------------------------------------------------------------------ parcours complet par le serveur
const PORT = 23000 + Math.floor(Math.random() * 1000);
const B = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'rotation-signup-'));
let srv;
before(async () => {
  srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, HOST: '127.0.0.1', NO_CAFFEINATE: '1', ADMIN_KEY: '' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(`${B}/api/ping`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('serveur injoignable');
});
after(async () => { await new Promise((ok) => { srv.once('exit', ok); srv.kill(); }); fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 5 }); });
let ip = 1;
const post = (p, body, h = {}) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.4.0.${ip++}`, ...h }, body: JSON.stringify(body) });

test('serveur : inscription, page de suivi secrète, désistement qui libère la place', async () => {
  const t = buildDemo('multisport');
  t.id = 'sg-1'; t.teams = []; t.matches = [];
  t.registration = { ...t.registration, open: true, maxTeams: 1, fee: 12, deadline: '' };
  t.modules = { signup: { on: true } };
  assert.equal((await post('tournaments', t)).status, 201);
  const reg = async (name) => (await (await post(`t/${t.id}/register`, { name, captain: 'Cap', email: 'a@b.fr', phone: '0600000000', players: ['a', 'b', 'c', 'd'] })).json()).team;
  const a = await reg('Les Aigles'), b = await reg('Les Bisons');
  assert.equal(a.status, 'hold'); assert.ok(a.holdUntil); assert.ok(a.key);
  assert.equal(b.status, 'waitlist'); assert.equal(b.rank, 1); assert.equal(b.pin, undefined);
  // la clé du lien de suivi n'est jamais publique
  const pub = await (await fetch(`${B}/api/t/${t.id}`)).json();
  assert.ok(pub.teams.every((x) => x.key === undefined));
  assert.equal((await fetch(`${B}/api/t/${t.id}/signup/${a.ref}?k=faux`)).status, 404);
  const sa = await (await fetch(`${B}/api/t/${t.id}/signup/${a.ref}?k=${a.key}`)).json();
  assert.equal(sa.status, 'hold');
  // A se désiste : B obtient la place, bloquée à son tour
  const w = await post(`t/${t.id}/signup/${a.ref}`, { k: a.key, op: 'withdraw' });
  assert.equal(w.status, 200);
  assert.equal((await w.json()).status, 'withdrawn');
  const sb = await (await fetch(`${B}/api/t/${t.id}/signup/${b.ref}?k=${b.key}`)).json();
  assert.equal(sb.status, 'hold');
  assert.ok(sb.pin, 'le code PIN arrive avec la place');
  // l'organisation coche « payé » : confirmée aussitôt
  const doc = await (await fetch(`${B}/api/t/${t.id}`, { headers: { 'x-admin-pin': t.adminPin } })).json();
  doc.teams.find((x) => x.ref === b.ref).payment = 'paid';
  const r = await fetch(`${B}/api/t/${t.id}`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-admin-pin': t.adminPin }, body: JSON.stringify({ baseVersion: doc.version, doc }) });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).teams.find((x) => x.ref === b.ref).status, 'confirmed');
});
