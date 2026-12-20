import { test } from 'node:test';
import assert from 'node:assert/strict';
import { okLiveUrl, platform, diffSettings, overlayPath } from '../public/js/modules/diffusion/common.js';
import { MODULES } from '../public/js/modules/index.js';

test('diffusion : seul un lien https est repris (pas de javascript: dans le portail)', () => {
  assert.ok(okLiveUrl('https://www.youtube.com/live/abc'));
  assert.ok(!okLiveUrl('javascript:alert(1)'));
  assert.ok(!okLiveUrl('http://exemple.fr'));
  assert.ok(!okLiveUrl('https://a.fr/"><script>'));
  assert.equal(diffSettings({ modules: { diffusion: { liveUrl: 'javascript:x' } } }).liveUrl, '');
  assert.equal(platform('https://youtu.be/x'), 'YouTube');
  assert.equal(platform('https://www.facebook.com/club/live'), 'Facebook');
  assert.equal(overlayPath({ id: 'x' }, 'c 1'), '#/incrustation/x?terrain=c%201');
});

test('diffusion : chaque terrain a son adresse d’incrustation', () => {
  const m = MODULES.find((x) => x.id === 'diffusion');
  assert.ok(m.ready);
  const s = m.screens({ id: 't1', courts: [{ id: 'c1', name: 'Terrain 1' }, { id: 'c2', name: 'Terrain 2' }] });
  assert.deepEqual(s.map((x) => x.href), ['#/incrustation/t1?terrain=c1', '#/incrustation/t1?terrain=c2']);
});
