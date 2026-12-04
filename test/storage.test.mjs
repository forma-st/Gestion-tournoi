// Stockage fichiers : une écriture ratée ne doit jamais passer pour réussie.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileStorage } from '../storage.js';
import { freshPin, dedupePins } from '../public/js/engine.js';

test('écriture impossible (dossier disparu) : erreur 507, et la lecture repart du disque', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rotation-sto-'));
  const s = fileStorage(dir);
  const t = { id: 'abc', version: 1, teams: [], matches: [], courts: [] };
  assert.equal(await s.put(t, 0), true);
  fs.rmSync(dir, { recursive: true, force: true });
  const next = { ...t, version: 2 };
  await assert.rejects(s.put(next, 1), (e) => e.code === 507);
  assert.equal(await s.get('abc'), null, 'rien de faux gardé en mémoire');
});

test('lecture : seul un fichier absent veut dire « pas de tournoi »', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rotation-sto-'));
  const s = fileStorage(dir);
  assert.equal(await s.get('absent'), null);
  fs.writeFileSync(path.join(dir, 'abime.json'), '{oups');
  await assert.rejects(s.get('abime'), (e) => e.code === 500);
  assert.deepEqual(await s.list(), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('codes : un nouveau code évite tous ceux déjà pris, les doublons sont redonnés', () => {
  const t = { volunteerPin: '1234', buvettePin: '5555', teams: [{ id: 'a', pin: '1234' }, { id: 'b', pin: '2000' }, { id: 'c', pin: '2000' }, { id: 'd', pin: '5555' }] };
  const changed = dedupePins(t);
  assert.deepEqual(changed.map((c) => c.id), ['a', 'c', 'd']);
  assert.equal(t.teams[1].pin, '2000');
  const all = [t.volunteerPin, t.buvettePin, ...t.teams.map((x) => x.pin)];
  assert.equal(new Set(all).size, all.length);
  const full = new Set(Array.from({ length: 9000 }, (_, i) => String(1000 + i)));
  assert.match(freshPin({ teams: [] }, full), /^\d{6}$/, '4 chiffres épuisés : on passe à 6');
});
