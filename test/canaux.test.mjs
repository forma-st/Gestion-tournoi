// Canaux : une vente à la buvette ne doit pas faire recharger les grands écrans ni les feuilles de match.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildDemo } from '../public/js/demo.js';
import { buildSchedule } from '../public/js/engine.js';

const PORT = 21000 + Math.floor(Math.random() * 1000);
const B = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'rotation-canaux-'));
let srv;

before(async () => {
  srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, HOST: '127.0.0.1', NO_CAFFEINATE: '1', ADMIN_KEY: '' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(`${B}/api/ping`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('serveur injoignable');
});
after(async () => { await new Promise((ok) => { srv.once('exit', ok); srv.kill(); }); fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 5 }); });

const post = (p, body, ip = '10.2.0.1') => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify(body) });
const stamp = async (id) => (await fetch(`${B}/api/t/${id}/v`)).json();
const read = async (id, pin) => (await fetch(`${B}/api/t/${id}`, { headers: { 'x-admin-pin': pin, 'x-forwarded-for': '10.2.0.9' } })).json();
const put = (id, pin, doc) => fetch(`${B}/api/t/${id}`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-admin-pin': pin, 'x-forwarded-for': '10.2.0.9' }, body: JSON.stringify({ baseVersion: doc.version, doc }) });

async function create(id) {
  const t = buildSchedule(buildDemo('multisport'));
  t.id = id; t.buvettePin = '7319';
  assert.equal((await post('tournaments', t)).status, 201);
  return t;
}

test('une vente ne change que le canal buvette ; un score ne change que le canal tournoi', async () => {
  const t = await create('ch-1');
  const s0 = await stamp(t.id);
  const pid = t.buvette.find((p) => p.active !== false).id;
  assert.equal((await post(`t/${t.id}/sale`, { pin: '7319', sid: 'v1', method: 'cash', items: [{ pid, qty: 1 }] })).status, 201);
  const s1 = await stamp(t.id);
  assert.ok(s1.version > s0.version);
  assert.equal(s1.rev.core || 0, s0.rev.core || 0, 'la vente ne touche pas au tournoi');
  assert.equal(s1.rev.bar, (s0.rev.bar || 0) + 1);
  const m = t.matches.find((x) => x.status === 'scheduled' && x.teamA && x.teamB);
  const court = t.courts.find((c) => c.id === m.courtId);
  const doc = await read(t.id, t.adminPin);
  const token = doc.courts.find((c) => c.id === court.id).token;
  const r = await post(`t/${t.id}/score`, { matchId: m.id, token, sets: [[1, 0]], status: 'live' });
  assert.ok(r.ok, await r.text());
  const s2 = await stamp(t.id);
  assert.equal(s2.rev.core, (s1.rev.core || 0) + 1);
  assert.equal(s2.rev.bar, s1.rev.bar, 'le score ne touche pas à la buvette');
});

test('modification par l’organisation : seuls les canaux réellement changés', async () => {
  const t = await create('ch-2');
  let doc = await read(t.id, t.adminPin);
  const s0 = await stamp(t.id);
  doc.buvette[0].price = +doc.buvette[0].price + 1;
  let r = await put(t.id, t.adminPin, doc); assert.equal(r.status, 200, await r.clone().text());
  const s1 = await stamp(t.id);
  assert.equal(s1.rev.bar, (s0.rev.bar || 0) + 1);
  assert.equal(s1.rev.core || 0, s0.rev.core || 0, 'changer un prix ne recharge pas les grands écrans');
  doc = await read(t.id, t.adminPin);
  doc.teams[0].name = 'Nouveau nom';
  r = await put(t.id, t.adminPin, doc); assert.equal(r.status, 200);
  const s2 = await stamp(t.id);
  assert.equal(s2.rev.core, (s1.rev.core || 0) + 1);
  doc = await read(t.id, t.adminPin);
  doc.messages = [{ id: 'm1', from: 'X', text: 'lu', at: new Date().toISOString(), read: true }]; // message lu : interne
  r = await put(t.id, t.adminPin, doc); assert.equal(r.status, 200);
  const s3 = await stamp(t.id);
  assert.equal(s3.rev.core, s2.rev.core, 'une donnée interne ne recharge pas les écrans publics');
  assert.equal(s3.rev.admin, (s2.rev.admin || 0) + 1);
});

test('message à l’organisation : canal organisation seulement', async () => {
  const t = await create('ch-3');
  const s0 = await stamp(t.id);
  assert.equal((await post(`t/${t.id}/message`, { from: 'Équipe', text: 'Bonjour' })).status, 201);
  const s1 = await stamp(t.id);
  assert.equal(s1.rev.core || 0, s0.rev.core || 0);
  assert.equal(s1.rev.admin, (s0.rev.admin || 0) + 1);
});

test('buvette animée : refusée si le module est éteint ; happy hour et vente flash appliquées aux ventes', async () => {
  const t = await create('ch-4');
  const offer = { kind: 'happy', minutes: 20, pct: 50, cats: [] };
  assert.equal((await post(`t/${t.id}/promo`, { pin: '7319', op: 'start', offer })).status, 403, 'module éteint');
  let doc = await read(t.id, t.adminPin);
  doc.modules = { animbar: { on: true } };
  assert.equal((await put(t.id, t.adminPin, doc)).status, 200);
  assert.equal((await post(`t/${t.id}/promo`, { pin: '0000', op: 'start', offer })).status, 403, 'mauvais code');
  const s0 = await stamp(t.id);
  const r = await post(`t/${t.id}/promo`, { pin: '7319', op: 'start', offer });
  assert.equal(r.status, 201);
  const s1 = await stamp(t.id);
  assert.equal(s1.rev.promo, (s0.rev.promo || 0) + 1, 'canal des animations');
  assert.equal(s1.rev.core || 0, s0.rev.core || 0);
  const p = doc.buvette.find((x) => x.active !== false && +x.price >= 1);
  assert.equal((await post(`t/${t.id}/sale`, { pin: '7319', sid: 'hh1', method: 'cash', items: [{ pid: p.id, qty: 2 }] })).status, 201);
  doc = await read(t.id, t.adminPin);
  assert.equal(doc.sales.at(-1).total, Math.round(p.price * 100) / 100, '2 articles à −50 %');
  // vente flash : prix plus bas obligatoire, quantité limitée visible dans la vue publique
  assert.equal((await post(`t/${t.id}/promo`, { pin: '7319', op: 'start', offer: { kind: 'flash', minutes: 10, pid: p.id, price: p.price + 1 } })).status, 400);
  const f = await (await post(`t/${t.id}/promo`, { pin: '7319', op: 'start', offer: { kind: 'flash', minutes: 10, pid: p.id, price: 0.1, qty: 3 } })).json();
  assert.equal((await post(`t/${t.id}/sale`, { pin: '7319', sid: 'fl1', method: 'cash', items: [{ pid: p.id, qty: 1 }] })).status, 201);
  const pub = await (await fetch(`${B}/api/t/${t.id}`)).json();
  assert.equal(pub.promo.offers.find((o) => o.id === f.offer.id).sold, 1);
  assert.equal(pub.sales, undefined, 'les ventes restent privées');
  // arrêt
  assert.equal((await post(`t/${t.id}/promo`, { pin: '7319', op: 'stop', id: f.offer.id })).status, 200);
  assert.equal((await post(`t/${t.id}/sale`, { pin: '7319', sid: 'fl2', method: 'cash', items: [{ pid: p.id, qty: 1 }] })).status, 201);
  doc = await read(t.id, t.adminPin);
  assert.equal(doc.sales.at(-1).total, Math.round(p.price * 50) / 100, 'flash arrêtée : la happy hour continue');
});
