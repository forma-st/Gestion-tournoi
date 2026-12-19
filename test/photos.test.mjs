// Mur photo : envoi public, modération, vue publique, l'organisation ne peut pas inventer d'adresse.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildDemo } from '../public/js/demo.js';
import { buildSchedule } from '../public/js/engine.js';
import { readImage, mergeAdminPhotos, okPhotoUrl } from '../server/photos.js';
import { makeZip } from '../public/js/modules/photos/zip.js';

const PORT = 22000 + Math.floor(Math.random() * 1000);
const B = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'rotation-photos-'));
let srv;

before(async () => {
  srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, HOST: '127.0.0.1', NO_CAFFEINATE: '1', ADMIN_KEY: '', BLOB_READ_WRITE_TOKEN: '' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(`${B}/api/ping`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('serveur injoignable');
});
after(async () => { await new Promise((ok) => { srv.once('exit', ok); srv.kill(); }); fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 5 }); });

let ipN = 1;
const post = (p, body, h = {}) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.3.0.${ipN++}`, ...h }, body: JSON.stringify(body) });
const stamp = async (id) => (await fetch(`${B}/api/t/${id}/v`)).json();
const pub = async (id) => (await fetch(`${B}/api/t/${id}`)).json();
const read = async (id, pin) => (await fetch(`${B}/api/t/${id}`, { headers: { 'x-admin-pin': pin } })).json();
const put = (id, pin, doc) => fetch(`${B}/api/t/${id}`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-admin-pin': pin }, body: JSON.stringify({ baseVersion: doc.version, doc }) });
// petite image JPEG « valide » pour le serveur (signature JPEG, taille réaliste)
const jpeg = (n = 0) => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, n)]).toString('base64')}`;

async function create(id, photos) {
  const t = buildSchedule(buildDemo('multisport'));
  t.id = id;
  if (photos) t.modules = { photos };
  assert.equal((await post('tournaments', t)).status, 201);
  return t;
}

test('module éteint : aucun envoi possible', async () => {
  const t = await create('ph-off');
  assert.equal((await post(`t/${t.id}/photo`, { image: jpeg() })).status, 403);
  assert.equal((await fetch(`${B}/api/t/${t.id}/photos`)).status, 404);
});

test('photo d’un spectateur : en attente, invisible du public, aucun grand écran ne recharge', async () => {
  const t = await create('ph-wait', { on: true });
  const s0 = await stamp(t.id);
  const r = await post(`t/${t.id}/photo`, { image: jpeg(1), w: 1600, h: 1200, by: 'Léa', caption: 'Le smash' });
  assert.equal(r.status, 201);
  assert.equal((await r.json()).status, 'wait');
  const s1 = await stamp(t.id);
  assert.equal(s1.rev.photos ?? 0, s0.rev?.photos ?? 0, 'canal photos inchangé');
  assert.equal(s1.rev.core ?? 0, s0.rev?.core ?? 0, 'canal tournoi inchangé');
  assert.deepEqual((await pub(t.id)).photos, [], 'rien de public avant validation');
  // pas une photo
  assert.equal((await post(`t/${t.id}/photo`, { image: `data:image/jpeg;base64,${Buffer.from('<html>'.repeat(200)).toString('base64')}` })).status, 415);
  assert.equal((await post(`t/${t.id}/photo`, { image: 'data:image/png;base64,AAAA' })).status, 413);
  // modération sans code : refusée
  const doc = await read(t.id, t.adminPin);
  const p = doc.photos[0];
  assert.match(p.url, /^api\/media\/[0-9a-f]{32}$/);
  assert.equal((await post(`t/${t.id}/photo`, { op: 'ok', id: p.id })).status, 403);
  // validation par l'organisation : le mur et l'album la montrent, le canal photos change, pas le tournoi
  assert.equal((await post(`t/${t.id}/photo`, { op: 'ok', id: p.id }, { 'x-admin-pin': t.adminPin })).status, 200);
  const s2 = await stamp(t.id);
  assert.ok(s2.rev.photos > (s1.rev.photos ?? 0));
  assert.equal(s2.rev.core ?? 0, s1.rev.core ?? 0);
  const shown = (await pub(t.id)).photos;
  assert.equal(shown.length, 1);
  assert.equal(shown[0].by, 'Léa');
  assert.equal(shown[0].status, undefined, 'pas d’informations internes');
  const album = await (await fetch(`${B}/api/t/${t.id}/photos`)).json();
  assert.equal(album.photos.length, 1);
  const img = await fetch(`${B}/${p.url}`);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/jpeg');
  // suppression : le fichier est effacé
  assert.equal((await post(`t/${t.id}/photo`, { op: 'del', id: p.id }, { 'x-admin-pin': t.adminPin })).status, 200);
  assert.equal((await fetch(`${B}/${p.url}`)).status, 404);
  assert.deepEqual((await pub(t.id)).photos, []);
});

test('validation automatique ; le bénévole envoie sans attente', async () => {
  const t = await create('ph-auto', { on: true, moderation: 'auto' });
  assert.equal((await (await post(`t/${t.id}/photo`, { image: jpeg(2) })).json()).status, 'ok');
  assert.equal((await pub(t.id)).photos.length, 1);
  const t2 = await create('ph-vol', { on: true });
  const vol = (await read(t2.id, t2.adminPin)).volunteerPin;
  assert.equal((await (await post(`t/${t2.id}/photo`, { image: jpeg(3), pin: vol })).json()).status, 'ok');
});

test('enregistrement de l’organisation : pas d’adresse inventée, une photo retirée est effacée', async () => {
  const t = await create('ph-put', { on: true, moderation: 'auto' });
  await post(`t/${t.id}/photo`, { image: jpeg(4) });
  await post(`t/${t.id}/photo`, { image: jpeg(5) });
  const doc = await read(t.id, t.adminPin);
  const [a, b] = doc.photos;
  doc.photos = [{ ...a, url: 'https://evil.example/x.jpg', caption: 'Légende' }, { id: 'zz', url: 'https://evil.example/y.jpg', status: 'ok' }];
  assert.equal((await put(t.id, t.adminPin, doc)).status, 200);
  const after = await read(t.id, t.adminPin);
  assert.equal(after.photos.length, 1);
  assert.equal(after.photos[0].url, a.url, 'adresse d’origine conservée');
  assert.equal(after.photos[0].caption, 'Légende');
  assert.equal((await fetch(`${B}/${b.url}`)).status, 404, 'fichier de la photo retirée effacé');
});

test('contrôles unitaires : signature des images, fusion, archive ZIP', () => {
  assert.throws(() => readImage('data:image/jpeg;base64,' + Buffer.alloc(3000).toString('base64')), /pas une photo/);
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(1000)]);
  assert.equal(readImage(`data:image/webp;base64,${webp.toString('base64')}`).type, 'image/webp');
  assert.ok(okPhotoUrl('https://abc123.public.blob.vercel-storage.com/photos/t1/0a1b.jpg'));
  assert.ok(!okPhotoUrl('https://abc.public.blob.vercel-storage.com.evil.com/photos/t1/a.jpg'));
  assert.ok(!okPhotoUrl('javascript:alert(1)'));
  const r = mergeAdminPhotos([{ id: 'a', url: 'api/media/' + '0'.repeat(32), status: 'wait' }], [{ id: 'a', status: 'ok', url: 'x' }]);
  assert.equal(r.photos[0].status, 'ok');
  assert.equal(r.photos[0].url, 'api/media/' + '0'.repeat(32));
  assert.deepEqual(r.dropped, []);
  return makeZip([{ name: 'é.jpg', data: new Uint8Array([1, 2, 3]) }]).arrayBuffer().then((buf) => {
    const v = new DataView(buf);
    assert.equal(v.getUint32(0, true), 0x04034b50);
    assert.equal(v.getUint32(buf.byteLength - 22, true), 0x06054b50);
  });
});
