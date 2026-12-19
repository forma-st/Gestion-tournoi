// Mails automatiques : modèles, rappels sans doublon, envoi réel vers un faux service (format Resend).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildDemo } from '../public/js/demo.js';
import { renderMail, dueReminders, mailer } from '../server/mail.js';

const demo = () => { const t = buildDemo('multisport'); t.modules = { mail: { on: true } }; return t; };

test('modèles : contenu échappé, liens, formule expliquée', () => {
  const t = demo();
  const x = { id: 'a', name: '<b>Les Pirates</b>', captain: 'Léa Dupont', ref: 'TES-1', key: 'k1', pin: '4321', status: 'hold', holdUntil: new Date().toISOString(), payment: 'unpaid', players: ['Léa', 'Max'], email: 'a@b.fr' };
  const m = renderMail(t, x, 'registered', 'https://exemple.fr');
  assert.match(m.subject, /place est bloquée/);
  assert.ok(!m.html.includes('<b>Les Pirates</b>'), 'nom échappé');
  assert.ok(m.html.includes('https://exemple.fr/#/suivi/'), 'lien de suivi');
  assert.match(m.html, /Comment se passe le tournoi/);
  assert.match(m.text, /Bonjour Léa/);
  assert.ok(renderMail(t, { ...x, status: 'waitlist' }, 'registered', '').html.indexOf('4321') < 0, 'pas de PIN en liste d’attente');
});

test('rappels : le bon rappel au bon moment, une seule fois, pas pour les inscrits de la dernière heure', () => {
  const t = demo();
  t.date = '2027-03-20';
  const ev = Date.parse('2027-03-20T12:00:00+01:00'), D = 86400000;
  t.teams = [
    { id: 'a', status: 'confirmed', email: 'a@x.fr', createdAt: '2027-01-01T00:00:00Z' },
    { id: 'b', status: 'hold', email: 'b@x.fr', createdAt: '2027-03-10T00:00:00Z' },
    { id: 'c', status: 'waitlist', email: 'c@x.fr', createdAt: '2027-01-01T00:00:00Z' },
    { id: 'd', status: 'confirmed', email: '', createdAt: '2027-01-01T00:00:00Z' },
  ];
  assert.deepEqual(dueReminders(t, ev - 20 * D), []);
  assert.deepEqual(dueReminders(t, ev - 14.5 * D).map((m) => `${m.team}:${m.kind}`), ['a:remind15']);
  assert.deepEqual(dueReminders(t, ev - 6.5 * D).map((m) => `${m.team}:${m.kind}`), ['a:remind7', 'b:remind7']);
  t.mailLog = [{ team: 'a', kind: 'remind7', ok: true }];
  assert.deepEqual(dueReminders(t, ev - 6 * D).map((m) => m.team), ['b'], 'déjà envoyé : pas de doublon');
  t.mailLog.push({ team: 'b', kind: 'remind2', ok: true });
  assert.deepEqual(dueReminders(t, ev - 5 * D).map((m) => m.team), [], 'un rappel dépassé n’est pas rattrapé');
  assert.deepEqual(dueReminders(t, ev + 1 * D).map((m) => `${m.team}:${m.kind}`), ['a:thanks']);
  assert.deepEqual(dueReminders(t, ev + 5 * D), []);
  t.modules.mail.kinds = { remind7: false };
  assert.deepEqual(dueReminders(t, ev - 6.5 * D).filter((m) => m.kind === 'remind7'), [], 'rappel désactivé');
});

test('fournisseur : rien sans expéditeur ; Resend ou Brevo selon la clé', () => {
  assert.equal(mailer({ RESEND_API_KEY: 'x' }), null);
  assert.equal(mailer({ MAIL_FROM: 'a@b.fr', RESEND_API_KEY: 'x' }).name, 'Resend');
  assert.equal(mailer({ MAIL_FROM: 'Club <a@b.fr>', BREVO_API_KEY: 'x' }).name, 'Brevo');
});

// ------------------------------------------------------------------ parcours complet avec un faux service d'envoi
const inbox = [];
let fake, srv;
const PORT = 24000 + Math.floor(Math.random() * 1000);
const B = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'rotation-mail-'));
before(async () => {
  fake = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { inbox.push({ path: req.url, auth: req.headers.authorization, ...JSON.parse(b) }); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"id":"1"}'); }); }).listen(0, '127.0.0.1');
  await new Promise((r) => fake.once('listening', r));
  srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, HOST: '127.0.0.1', NO_CAFFEINATE: '1', ADMIN_KEY: '', MAIL_FROM: 'Club <tournoi@club.fr>', RESEND_API_KEY: 're_test', MAIL_API_URL: `http://127.0.0.1:${fake.address().port}`, CRON_SECRET: 'secret-du-matin' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(`${B}/api/ping`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('serveur injoignable');
});
after(async () => { await new Promise((ok) => { srv.once('exit', ok); srv.kill(); }); fake.close(); fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 5 }); });
let ip = 1;
const post = (p, body, h = {}) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.5.0.${ip++}`, ...h }, body: JSON.stringify(body) });

test('serveur : confirmation, place libérée par un désistement, journal privé, tâche du matin protégée', async () => {
  const t = buildDemo('multisport');
  t.id = 'ml-1'; t.teams = []; t.matches = [];
  t.registration = { ...t.registration, open: true, maxTeams: 1, fee: 10, deadline: '' };
  t.modules = { signup: { on: true }, mail: { on: true, replyTo: 'contact@club.fr' } };
  assert.equal((await post('tournaments', t)).status, 201);
  assert.equal((await (await fetch(`${B}/api/ping`)).json()).mail, 'Resend');
  const reg = async (name, email) => (await (await post(`t/${t.id}/register`, { name, captain: 'Cap', email, phone: '0600000000', players: ['a', 'b', 'c', 'd'] })).json()).team;
  const a = await reg('Les Aigles', 'aigles@x.fr');
  const b = await reg('Les Bisons', 'bisons@x.fr');
  assert.equal(inbox.length, 2);
  assert.equal(inbox[0].path, '/emails');
  assert.equal(inbox[0].auth, 'Bearer re_test');
  assert.deepEqual(inbox[0].to, ['aigles@x.fr']);
  assert.equal(inbox[0].reply_to, 'contact@club.fr');
  assert.match(inbox[0].subject, /place est bloquée/);
  assert.match(inbox[1].subject, /liste d’attente/);
  // désistement des Aigles : les Bisons reçoivent « une place s'est libérée »
  await post(`t/${t.id}/signup/${a.ref}`, { k: a.key, op: 'withdraw' });
  assert.equal(inbox.length, 3);
  assert.deepEqual(inbox[2].to, ['bisons@x.fr']);
  assert.match(inbox[2].subject, /place s’est libérée/);
  // journal : visible de l'organisation, jamais du public
  const pub = await (await fetch(`${B}/api/t/${t.id}`)).json();
  assert.equal(pub.mailLog, undefined);
  const adm = await (await fetch(`${B}/api/t/${t.id}`, { headers: { 'x-admin-pin': t.adminPin } })).json();
  assert.equal(adm.mailLog.filter((l) => l.ok).length, 3);
  // aperçu pour l'organisation
  const pv = await (await post(`t/${t.id}/mail`, { op: 'preview', kind: 'remind2' }, { 'x-admin-pin': t.adminPin })).json();
  assert.match(pv.subject, /J-2/);
  assert.equal((await post(`t/${t.id}/mail`, { op: 'preview' })).status, 401);
  // tâche du matin : refusée sans le secret
  assert.equal((await fetch(`${B}/api/cron`, { headers: { 'x-forwarded-for': '10.5.9.9' } })).status, 401);
  const run = await fetch(`${B}/api/cron`, { headers: { authorization: 'Bearer secret-du-matin' } });
  assert.equal(run.status, 200);
  assert.ok(Array.isArray((await run.json()).run));
  assert.equal(b.status, 'waitlist');
});
