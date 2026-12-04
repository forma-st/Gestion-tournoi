// Tests de sécurité : force brute des codes, médias piégés, requêtes d'un autre site, scores falsifiés.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildDemo } from '../public/js/demo.js';
import { buildSchedule } from '../public/js/engine.js';

const PORT = 19000 + Math.floor(Math.random() * 1000);
const B = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'rotation-secu-'));
let srv;

before(async () => {
  srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, HOST: '127.0.0.1', NO_CAFFEINATE: '1', ADMIN_KEY: '' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(`${B}/api/ping`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('serveur injoignable');
});
after(async () => { await new Promise((ok) => { srv.once('exit', ok); srv.kill(); }); fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 5 }); });

const JSON_H = { 'content-type': 'application/json' };
const post = (p, body, headers = {}) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { ...JSON_H, ...headers }, body: JSON.stringify(body) });
let n = 0;
async function create(over = {}) {
  const t = buildSchedule(buildDemo('multisport'));
  t.id = `secu-${++n}`;
  Object.assign(t, over);
  const r = await post('tournaments', t);
  assert.equal(r.status, 201, await r.clone().text());
  return t;
}
// Chaque test simule un visiteur différent (adresse transmise par le relais local)
const from = (ip) => ({ 'x-forwarded-for': ip });

test('en-têtes de sécurité sur la page et sur l’API', async () => {
  const r = await fetch(`${B}/`);
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  const a = await fetch(`${B}/api/ping`);
  assert.equal(a.headers.get('x-content-type-options'), 'nosniff');
});

test('un média HTML ou JavaScript est refusé (pas de page piégée servie depuis l’application)', async () => {
  const t = buildSchedule(buildDemo('multisport'));
  t.id = 'secu-media';
  t.sponsors = [{ name: 'X', logo: 'data:text/html;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64') }];
  const r = await post('tournaments', t);
  assert.equal(r.status, 415);
});

test('un tournoi abîmé est refusé et la liste des tournois reste lisible', async () => {
  const r = await post('tournaments', { id: 'secu-vide', name: 'Vide' });
  assert.equal(r.status, 400);
  const l = await fetch(`${B}/api/tournaments`);
  assert.equal(l.status, 200);
});

test('écriture envoyée par un autre site (formulaire, texte brut) : refusée', async () => {
  const t = await create();
  const r = await fetch(`${B}/api/t/${t.id}/message`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ text: 'coucou' }) });
  assert.equal(r.status, 415);
});

test('force brute du code équipe : bloquée après une série de codes faux, même ensuite avec le bon', async () => {
  const t = await create();
  const good = t.teams[0].pin;
  const ip = from('203.0.113.10');
  let last;
  for (let i = 0; i < 40; i++) {
    const pin = String(1000 + i);
    if (t.teams.some((x) => x.pin === pin) || pin === t.volunteerPin) continue;
    last = await post(`t/${t.id}/pin`, { pin }, ip);
  }
  assert.equal(last.status, 429);
  assert.equal((await post(`t/${t.id}/pin`, { pin: good }, ip)).status, 429);
  // un autre visiteur n'est pas gêné
  assert.equal((await post(`t/${t.id}/pin`, { pin: good }, from('203.0.113.11'))).status, 200);
});

test('force brute du code organisateur par simple lecture : plus aucun code vérifié', async () => {
  const t = await create();
  const ip = from('203.0.113.20');
  for (let i = 0; i < 30; i++) {
    const pin = String(2000 + i);
    if (pin === t.adminPin) continue;
    await fetch(`${B}/api/t/${t.id}`, { headers: { 'x-admin-pin': pin, ...ip } });
  }
  const doc = await (await fetch(`${B}/api/t/${t.id}`, { headers: { 'x-admin-pin': t.adminPin, ...ip } })).json();
  assert.equal(doc.adminPin, undefined, 'le bon code n’est plus vérifié pendant le blocage');
  const ok = await (await fetch(`${B}/api/t/${t.id}`, { headers: { 'x-admin-pin': t.adminPin, ...from('203.0.113.21') } })).json();
  assert.equal(ok.adminPin, t.adminPin);
});

test('un ancien code resté dans le navigateur ne bloque pas (il ne compte qu’une fois)', async () => {
  const t = await create();
  const ip = from('203.0.113.30');
  for (let i = 0; i < 60; i++) await fetch(`${B}/api/t/${t.id}`, { headers: { 'x-admin-pin': '0000', ...ip } });
  const doc = await (await fetch(`${B}/api/t/${t.id}`, { headers: { 'x-admin-pin': t.adminPin, ...ip } })).json();
  assert.equal(doc.adminPin, t.adminPin);
});

test('tournoi sans code organisateur : le texte « undefined » n’ouvre rien', async () => {
  const t = await create({ adminPin: null });
  const doc = await (await fetch(`${B}/api/t/${t.id}`, { headers: { 'x-admin-pin': 'undefined', ...from('203.0.113.40') } })).json();
  assert.equal(doc.messages, undefined);
  assert.equal(doc.matches[0].token, undefined);
});

test('code d’une équipe : impossible de saisir le score d’un match où elle ne joue pas', async () => {
  const t = await create({ openScoring: false });
  const m = t.matches.find((x) => x.phase === 'pool' && x.teamA && x.teamB);
  const other = t.teams.find((x) => ![m.teamA, m.teamB, m.referee].includes(x.id));
  const r = await post(`t/${t.id}/score`, { matchId: m.id, pin: other.pin, teamA: other.id, teamB: other.id, sets: [[25, 0]], status: 'done' }, from('203.0.113.50'));
  assert.equal(r.status, 403);
  const own = t.teams.find((x) => x.id === m.teamA);
  const ok = await post(`t/${t.id}/score`, { matchId: m.id, pin: own.pin, sets: [[1, 0]], status: 'live' }, from('203.0.113.50'));
  assert.equal(ok.status, 200);
});

test('identifiant de tournoi bizarre : simple « introuvable »', async () => {
  const r = await fetch(`${B}/api/t/..%2f..%2fetc/`);
  assert.equal(r.status, 404);
  const s = await fetch(`${B}/%E0%A4%A`);
  assert.equal(s.status, 400);
});

test('deux rôles ne partagent jamais un code : une équipe au code du bénévole en reçoit un autre', async () => {
  const t = buildSchedule(buildDemo('multisport'));
  t.id = 'secu-pins';
  t.teams[1].pin = t.teams[0].pin;
  t.teams[2].pin = t.volunteerPin;
  const r = await post('tournaments', t);
  assert.equal(r.status, 201);
  const saved = await r.json();
  const pins = saved.teams.map((x) => x.pin);
  assert.equal(new Set(pins).size, pins.length, 'codes d’équipe tous différents');
  assert.ok(!pins.includes(saved.volunteerPin), 'aucune équipe n’a le code bénévole');
  assert.equal(saved.teams[0].pin, t.teams[0].pin, 'le premier détenteur garde son code');
});

test('ancien tournoi enregistré avec des codes en double : corrigé dès la première lecture', async () => {
  const t = buildSchedule(buildDemo('multisport'));
  t.id = 'secu-legacy';
  t.version = 3;
  t.teams[3].pin = t.volunteerPin;
  fs.writeFileSync(path.join(DATA, `${t.id}.json`), JSON.stringify(t));
  // l'équipe qui avait le code bénévole n'a plus que le rôle bénévole avec ce code… car elle a reçu un autre code
  const who = await (await post(`t/${t.id}/pin`, { pin: t.volunteerPin }, from('203.0.113.60'))).json();
  assert.equal(who.role, 'volunteer');
  const doc = await (await fetch(`${B}/api/t/${t.id}`, { headers: { 'x-admin-pin': t.adminPin, ...from('203.0.113.60') } })).json();
  assert.notEqual(doc.teams[3].pin, t.volunteerPin);
  assert.equal(new Set([doc.volunteerPin, ...doc.teams.map((x) => x.pin)]).size, doc.teams.length + 1);
});

test('code organisateur essayé depuis beaucoup d’adresses : le tournoi se verrouille, l’ordinateur du serveur garde la main', async () => {
  const t = await create({ adminPin: '482913' });
  let n = 0;
  for (let ip = 0; ip < 9; ip++) {
    for (let i = 0; i < 25; i++) {
      await fetch(`${B}/api/t/${t.id}`, { headers: { 'x-admin-pin': String(100000 + n++), ...from(`198.51.100.${ip + 1}`) } });
    }
  }
  const doc = await (await fetch(`${B}/api/t/${t.id}`, { headers: { 'x-admin-pin': '482913', ...from('198.51.100.200') } })).json();
  assert.equal(doc.adminPin, undefined, 'même le bon code n’ouvre plus rien pendant le verrouillage');
  const local = await (await fetch(`${B}/api/t/${t.id}`, { headers: { 'x-admin-pin': '482913' } })).json();
  assert.equal(local.adminPin, '482913', 'sur l’ordinateur du serveur, l’organisation garde la main');
});

test('nouveau tournoi : code organisateur à 6 chiffres', () => {
  const t = buildSchedule(buildDemo('multisport'));
  assert.match(String(t.adminPin), /^\d{6}$/);
});

test('suppression d’un tournoi : une copie est mise de côté sur le disque', async () => {
  const t = await create();
  const r = await fetch(`${B}/api/t/${t.id}`, { method: 'DELETE', headers: { ...JSON_H, 'x-admin-pin': t.adminPin } });
  assert.equal(r.status, 200);
  assert.ok(fs.readdirSync(DATA).some((f) => f.startsWith(`${t.id}.supprime-`) && f.endsWith('.json.bak')));
  assert.equal((await fetch(`${B}/api/t/${t.id}`)).status, 404);
});

test('fichier de tournoi abîmé : erreur claire, jamais recréé par-dessus, la liste reste lisible', async () => {
  fs.writeFileSync(path.join(DATA, 'secu-abime.json'), '{"id":"secu-abime","teams":[');
  assert.equal((await fetch(`${B}/api/t/secu-abime`)).status, 500);
  const t = buildSchedule(buildDemo('multisport'));
  t.id = 'secu-abime';
  assert.equal((await post('tournaments', t)).status, 500, 'pas de nouveau tournoi par-dessus le fichier abîmé');
  assert.equal(fs.readFileSync(path.join(DATA, 'secu-abime.json'), 'utf8'), '{"id":"secu-abime","teams":[');
  assert.equal((await fetch(`${B}/api/tournaments`)).status, 200);
});

test('contrôle de santé : vérifie le stockage', async () => {
  const r = await fetch(`${B}/api/health`);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, storage: 'file' });
  assert.ok(r.headers.get('x-request-id'));
});
