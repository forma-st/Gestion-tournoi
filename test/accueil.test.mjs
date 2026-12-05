// Accueil sur tablette : pointage des arrivées et montant libre à la buvette, avec le code buvette.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildDemo } from '../public/js/demo.js';
import { buildSchedule } from '../public/js/engine.js';

const PORT = 20000 + Math.floor(Math.random() * 1000);
const B = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'rotation-accueil-'));
let srv;

before(async () => {
  srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, HOST: '127.0.0.1', NO_CAFFEINATE: '1', ADMIN_KEY: '' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(`${B}/api/ping`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('serveur injoignable');
});
after(async () => { await new Promise((ok) => { srv.once('exit', ok); srv.kill(); }); fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 5 }); });

const post = (p, body, ip = '10.1.0.1') => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify(body) });
const read = async (id, adminPin) => (await fetch(`${B}/api/t/${id}`, { headers: { 'x-admin-pin': adminPin, 'x-forwarded-for': '10.1.0.9' } })).json();

async function create(id) {
  const t = buildSchedule(buildDemo('multisport'));
  t.id = id;
  t.buvettePin = '7319';
  t.teams.forEach((x) => { x.checkedIn = false; x.late = x === t.teams[0]; });
  const r = await post('tournaments', t);
  assert.equal(r.status, 201, await r.clone().text());
  return t;
}

test('le code buvette pointe une arrivée (et l’annule) ; un mauvais code est refusé', async () => {
  const t = await create('acc-1');
  const team = t.teams.find((x) => x.status === 'confirmed');
  assert.equal((await post(`t/${t.id}/checkin`, { pin: '0000' })).status, 403);
  assert.equal((await post(`t/${t.id}/checkin`, { pin: '7319' })).status, 200, 'vérification du code seule');
  const r = await post(`t/${t.id}/checkin`, { pin: '7319', teamId: team.id, checkedIn: true });
  assert.equal(r.status, 200);
  assert.ok((await r.json()).version > t.version);
  let doc = await read(t.id, t.adminPin);
  let y = doc.teams.find((x) => x.id === team.id);
  assert.equal(y.checkedIn, true);
  assert.equal(y.late, false, 'une équipe arrivée n’est plus en retard');
  assert.ok(y.arrivedAt);
  // le code bénévole marche aussi ; on annule
  assert.equal((await post(`t/${t.id}/checkin`, { pin: t.volunteerPin, teamId: team.id, checkedIn: false })).status, 200);
  doc = await read(t.id, t.adminPin);
  y = doc.teams.find((x) => x.id === team.id);
  assert.equal(y.checkedIn, false);
  assert.equal((await post(`t/${t.id}/checkin`, { pin: '7319', teamId: 'inconnue', checkedIn: true })).status, 404);
});

test('montant libre à la buvette : enregistré au prix saisi, borné, compté une seule fois', async () => {
  const t = await create('acc-2');
  const sale = { pin: '7319', sid: 'libre-1', method: 'cash', items: [{ pid: 'libre', qty: 5, price: 12.345, name: 'Accueil · Équipe A' }] };
  assert.equal((await post(`t/${t.id}/sale`, sale)).status, 201);
  assert.equal((await post(`t/${t.id}/sale`, sale)).status, 200, 'renvoi du même encaissement : ignoré');
  assert.equal((await post(`t/${t.id}/sale`, { ...sale, sid: 'libre-2', items: [{ pid: 'libre', price: 5000 }] })).status, 400, 'montant trop élevé');
  assert.equal((await post(`t/${t.id}/sale`, { ...sale, sid: 'libre-3', items: [{ pid: 'libre', price: -3 }] })).status, 400);
  assert.equal((await post(`t/${t.id}/sale`, { ...sale, pin: '0000', sid: 'libre-4' })).status, 403);
  const doc = await read(t.id, t.adminPin);
  const s = doc.sales.filter((x) => x.id.startsWith('libre'));
  assert.equal(s.length, 1);
  assert.deepEqual(s[0].items, [{ pid: 'libre', name: 'Accueil · Équipe A', qty: 1, price: 12.35 }]);
  assert.equal(s[0].total, 12.35);
});

test('caisse : total encaissé et historique avec le code buvette, sans prix d’achat ni marge', async () => {
  const t = await create('acc-3');
  const pid = t.buvette[0].id, price = +t.buvette[0].price;
  assert.equal((await post(`t/${t.id}/sale`, { pin: '7319', sid: 'b1', method: 'cash', items: [{ pid, qty: 2 }] })).status, 201);
  assert.equal((await post(`t/${t.id}/sale`, { pin: '7319', sid: 'b2', method: 'card', items: [{ pid: 'libre', price: 10, name: 'Tombola' }] })).status, 201);
  assert.equal((await post(`t/${t.id}/sale`, { pin: '7319', sid: 'b3', method: 'cash', items: [{ pid, qty: 1 }] })).status, 201);
  assert.equal((await post(`t/${t.id}/sale`, { pin: '7319', cancel: 'b3', items: [] })).status, 200);
  assert.equal((await post(`t/${t.id}/barlog`, { pin: '0000' })).status, 403);
  const r = await post(`t/${t.id}/barlog`, { pin: '7319' });
  assert.equal(r.status, 200);
  const d = await r.json();
  const demo = (await read(t.id, t.adminPin)).sales.filter((s) => !s.cancelled && !['b1', 'b2', 'b3'].includes(s.id));
  const before = demo.filter((s) => s.method !== 'points' && s.method !== 'free').reduce((a, s) => a + s.total, 0);
  assert.equal(Math.round((d.total - before) * 100) / 100, Math.round((2 * price + 10) * 100) / 100, 'vente annulée non comptée');
  assert.equal(d.ops[0].id, 'b3', 'la plus récente d’abord');
  assert.equal(d.ops[0].cancelled, true);
  assert.equal(d.ops.find((o) => o.id === 'b2').label, 'Tombola');
  assert.ok(d.cashExpected >= d.cashFund);
  assert.equal(JSON.stringify(d).includes('margin'), false);
  assert.equal(JSON.stringify(d).includes('cost'), false);
});

test('caisse : corriger le moyen de paiement après encaissement (tracé, sans toucher aux cartes à points)', async () => {
  const t = await create('acc-fix');
  const pid = t.buvette[0].id;
  assert.equal((await post(`t/${t.id}/sale`, { pin: '7319', sid: 'f1', method: 'cash', items: [{ pid, qty: 1 }] })).status, 201);
  const cash0 = (await (await post(`t/${t.id}/barlog`, { pin: '7319' })).json()).byMethod.cash || 0;
  assert.equal((await post(`t/${t.id}/sale`, { pin: '0000', fix: 'f1', method: 'card', items: [] })).status, 403);
  assert.equal((await post(`t/${t.id}/sale`, { pin: '7319', fix: 'f1', method: 'card', by: 'Léa', items: [] })).status, 200);
  const d = await (await post(`t/${t.id}/barlog`, { pin: '7319' })).json();
  const op = d.ops.find((o) => o.id === 'f1');
  assert.equal(op.method, 'card');
  assert.equal(op.fixed, 'cash');
  assert.ok(Math.abs((d.byMethod.cash || 0) - (cash0 - +t.buvette[0].price)) < 0.01, 'les espèces attendues baissent');
  const s = (await read(t.id, t.adminPin)).sales.find((x) => x.id === 'f1');
  assert.equal(s.fixes[0].by, 'Léa');
  assert.equal((await post(`t/${t.id}/sale`, { pin: '7319', fix: 'f1', method: 'points', items: [] })).status, 400, 'pas vers la carte à points');
  assert.equal((await post(`t/${t.id}/sale`, { pin: '7319', fix: 'inconnu', method: 'cash', items: [] })).status, 404);
  assert.equal((await post(`t/${t.id}/sale`, { pin: '7319', cancel: 'f1', items: [] })).status, 200);
  assert.equal((await post(`t/${t.id}/sale`, { pin: '7319', fix: 'f1', method: 'cash', items: [] })).status, 409, 'vente annulée');
});

test('formule : prix de la formule, choix contrôlés, stock et coût de chaque produit choisi', async () => {
  const t0 = buildSchedule(buildDemo('multisport'));
  const [p1, p2, p3] = t0.buvette;
  t0.id = 'acc-form'; t0.buvettePin = '7319';
  p1.stock = 10; p2.stock = 10; t0.sales = [];
  t0.formulas = [{ id: 'menu', name: 'Menu', price: 5, active: true, steps: [{ label: 'Plat', pids: [p1.id] }, { label: 'Boisson', pids: [p2.id, p3.id] }] }];
  assert.equal((await post('tournaments', t0)).status, 201);
  const ok = { pin: '7319', method: 'cash', items: [{ formula: 'menu', parts: [p1.id, p2.id], qty: 2, price: 0.01 }] };
  assert.equal((await post(`t/${t0.id}/sale`, { ...ok, sid: 'f1' })).status, 201);
  assert.equal((await post(`t/${t0.id}/sale`, { ...ok, sid: 'f2', items: [{ formula: 'menu', parts: [p2.id, p2.id], qty: 1 }] })).status, 400, 'choix hors de l’étape');
  assert.equal((await post(`t/${t0.id}/sale`, { ...ok, sid: 'f3', items: [{ formula: 'menu', parts: [p1.id], qty: 1 }] })).status, 400, 'étape manquante');
  const doc = await read(t0.id, t0.adminPin);
  const s = doc.sales.find((x) => x.id === 'f1');
  assert.equal(s.total, 10, 'prix de la formule, pas celui envoyé');
  assert.deepEqual(s.items[0].parts.map((x) => x.pid), [p1.id, p2.id]);
  const { buvetteStats } = await import('../public/js/money.js');
  const st = buvetteStats(doc);
  assert.equal(st.stock.find((x) => x.id === p1.id).left, 8);
  assert.equal(st.stock.find((x) => x.id === p2.id).left, 8);
  assert.equal(st.revenue, 10);
  const pub = await (await fetch(`${B}/api/t/${t0.id}`)).json();
  assert.equal(pub.buvette.find((x) => x.id === p1.id).soldOut, false);
});

test('robustesse : corps null, article retiré de la carte, joueur sans nom', async () => {
  const t0 = buildSchedule(buildDemo('multisport'));
  t0.id = 'acc-rob'; t0.buvettePin = '7319'; t0.sales = [];
  t0.players = [{ id: 'p1' }, { id: 'p2', name: 'Jean Dupont' }];
  assert.equal((await post('tournaments', t0)).status, 201);
  for (const a of ['sale', 'checkin', 'pin', 'barlog']) {
    const r = await fetch(`${B}/api/t/${t0.id}/${a}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.1.0.7' }, body: 'null' });
    assert.ok(r.status < 500, `${a} : ${r.status}`);
  }
  const pid = t0.buvette[0].id;
  const r = await post(`t/${t0.id}/sale`, { pin: '7319', sid: 'part', method: 'cash', items: [{ pid, qty: 1 }, { pid: 'supprime', qty: 1 }] });
  assert.equal(r.status, 422, 'vente partielle refusée');
  const pub = await fetch(`${B}/api/t/${t0.id}`);
  assert.equal(pub.status, 200);
  assert.deepEqual((await pub.json()).players.map((p) => p.name), ['', 'Jean']);
});
