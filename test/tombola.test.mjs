import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import * as E from '../public/js/engine.js';
import { buildDemo } from '../public/js/demo.js';
import { raffleOf, priceFor, nextNumber, validNumbers, drawFor, stats, shortName, publicRaffle, liveDraw, winnerName, ROLL_MS, SHOW_MS } from '../public/js/modules/raffle/logic.js';
import { moduleOn } from '../public/js/modules/index.js';

const sample = () => ({
  modules: { partners: { on: true } },
  fun: { raffle: {
    price: 2, bundle: { qty: 5, price: 8 },
    prizes: [{ id: 'p1', label: 'Ballon', sponsor: 'Boulangerie' }, { id: 'p2', label: 'Maillot' }, { id: 'p3', label: 'Repas' }],
    sales: [
      { id: 's1', from: 1, to: 5, name: 'Julie Martin', phone: '0600000000', method: 'cash', amount: 8 },
      { id: 's2', from: 6, to: 6, name: 'Paul', method: 'card', amount: 2 },
      { id: 's3', from: 7, to: 9, name: 'Annulé Dupont', method: 'cash', amount: 6, cancelled: true },
    ],
  } },
});

test('tombola : prix au ticket et par lot', () => {
  const r = raffleOf(sample());
  assert.equal(priceFor(r, 1), 2);
  assert.equal(priceFor(r, 5), 8);
  assert.equal(priceFor(r, 7), 12);
  assert.equal(priceFor(r, 10), 16);
  assert.equal(priceFor(raffleOf({ fun: { raffle: { price: 1.5 } } }), 3), 4.5);
});

test('tombola : numéros, vente annulée, bilan', () => {
  const r = raffleOf(sample());
  assert.equal(nextNumber(r), 10, 'les numéros annulés ne sont pas réutilisés');
  assert.deepEqual(validNumbers(r), [1, 2, 3, 4, 5, 6]);
  const s = stats(r);
  assert.equal(s.tickets, 6);
  assert.equal(s.revenue, 10);
  assert.deepEqual(s.by, { cash: 8, card: 2 });
  assert.equal(shortName('julie de la Fontaine'), 'julie F.');
  assert.equal(shortName('Paul'), 'Paul');
});

test('tombola : un numéro ne gagne qu’une fois, un absent ne regagne pas le même lot', () => {
  const t = sample();
  const x = t.fun.raffle;
  const seen = new Set();
  for (const p of x.prizes) {
    const n = drawFor(raffleOf(t), p.id, Math.random);
    assert.ok(n >= 1 && n <= 6, 'jamais un numéro annulé');
    assert.ok(!seen.has(n), 'jamais deux lots pour le même numéro');
    seen.add(n); p.winner = n;
  }
  // il reste 3 numéros pour 3 lots de plus ; un absent ne peut plus gagner le lot qu'il a manqué
  const left = [1, 2, 3, 4, 5, 6].filter((n) => !seen.has(n));
  x.prizes.push({ id: 'p4', label: 'Bonus', skipped: [left[0]] }, { id: 'p5', label: 'Bonus 2' }, { id: 'p6', label: 'Bonus 3' }, { id: 'p7', label: 'Bonus 4' });
  for (let i = 0; i < 50; i++) assert.notEqual(drawFor(raffleOf(t), 'p4', Math.random), left[0]);
  assert.equal(drawFor(raffleOf(t), 'p4', () => 0), left[1]);
  assert.equal(drawFor(raffleOf(t), 'p4', () => 0.9999), left[2]);
  x.prizes[3].winner = left[1]; x.prizes[4].winner = left[0]; x.prizes[5].winner = left[2];
  assert.throws(() => drawFor(raffleOf(t), 'p7', Math.random), /Plus aucun ticket/);
});

test('tombola : la vue publique ne montre ni les acheteurs ni les téléphones', () => {
  const t = sample();
  t.fun.raffle.prizes[0].winner = 3;
  const pub = publicRaffle(t);
  const txt = JSON.stringify(pub);
  assert.ok(!txt.includes('0600000000'));
  assert.ok(!txt.includes('Martin'));
  assert.equal(pub.sales, undefined);
  assert.equal(pub.sold, 6);
  assert.equal(pub.prizes[0].who, 'Julie M.');
  // le grand écran et le portail retrouvent le prénom et le nombre vendu à partir de la vue publique
  const r = raffleOf({ fun: { raffle: pub } });
  assert.equal(r.sold, 6);
  assert.equal(winnerName(r, r.prizes[0]), 'Julie M.');
});

test('tombola : l’annonce du grand écran dure le temps du roulement puis de l’affichage', () => {
  const t = sample();
  const at = new Date('2026-12-20T22:00:00Z');
  t.fun.raffle.prizes[1].winner = 2;
  t.fun.raffle.live = { prizeId: 'p2', at: at.toISOString() };
  assert.equal(liveDraw(t, at.getTime() + 1000).prize.id, 'p2');
  assert.ok(liveDraw(t, at.getTime() + ROLL_MS + SHOW_MS - 100));
  assert.equal(liveDraw(t, at.getTime() + ROLL_MS + SHOW_MS + 100), null);
  t.fun.raffle.prizes[1].winner = null;
  assert.equal(liveDraw(t, at.getTime() + 1000), null, 'lot remis à tirer : plus d’annonce');
  assert.ok(moduleOn(t, 'partners'));
});

// ------------------------------------------------------------------ par le serveur
const PORT = 25000 + Math.floor(Math.random() * 1000);
const B = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'rotation-tombola-'));
let srv;
before(async () => {
  srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, HOST: '127.0.0.1', NO_CAFFEINATE: '1', ADMIN_KEY: '' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(`${B}/api/ping`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('serveur injoignable');
});
after(async () => { await new Promise((ok) => { srv.once('exit', ok); srv.kill(); }); fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 5 }); });

test('serveur : la tombola passe par le canal fun, la vue publique est nettoyée', async () => {
  const t = E.buildSchedule(buildDemo('multisport'));
  t.id = 'tombola-1';
  const json = { 'content-type': 'application/json' };
  assert.equal((await fetch(`${B}/api/tournaments`, { method: 'POST', headers: json, body: JSON.stringify(t) })).status, 201);
  const admin = { ...json, 'x-admin-pin': t.adminPin };
  let doc = await (await fetch(`${B}/api/t/${t.id}`, { headers: admin })).json();
  const s = sample();
  doc.modules = s.modules; doc.fun = s.fun;
  doc.fun.raffle.prizes[0].winner = 1;
  const res = await fetch(`${B}/api/t/${t.id}`, { method: 'PUT', headers: admin, body: JSON.stringify({ baseVersion: doc.version, doc }) });
  assert.equal(res.status, 200);
  const full = await (await fetch(`${B}/api/t/${t.id}`, { headers: admin })).json();
  assert.equal(full.fun.raffle.sales.length, 3, 'l’organisation garde la liste complète');
  const pub = await (await fetch(`${B}/api/t/${t.id}`)).json();
  assert.equal(pub.fun.raffle.sales, undefined);
  assert.ok(!JSON.stringify(pub).includes('0600000000'));
  assert.equal(pub.fun.raffle.prizes[0].who, 'Julie M.');
  full.fun.raffle.sales.push({ id: 's4', from: 10, to: 10, name: 'Zoé', method: 'cash', amount: 2 });
  const r2 = await fetch(`${B}/api/t/${t.id}`, { method: 'PUT', headers: admin, body: JSON.stringify({ baseVersion: full.version, doc: full }) });
  const after2 = await r2.json();
  assert.equal(after2.rev.fun, (full.rev.fun || 0) + 1);
  assert.equal(after2.rev.core || 0, full.rev.core || 0, 'une vente ne fait pas recharger les terrains');
});
