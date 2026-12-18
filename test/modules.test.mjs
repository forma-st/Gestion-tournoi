// Modules optionnels : état par défaut rétrocompatible, activation, dépendances, onglets masqués.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODULES, moduleOn, setModule, hiddenTabs } from '../public/js/modules/index.js';
import { liveOffers } from '../public/js/views/overlays.js';

test('un ancien tournoi garde sa buvette et sa cagnotte telles quelles', () => {
  assert.equal(moduleOn({}, 'buvette'), true, 'buvette allumée par défaut');
  assert.equal(moduleOn({ charity: { enabled: true } }, 'cagnotte'), true);
  assert.equal(moduleOn({ charity: { enabled: false } }, 'cagnotte'), false);
  assert.equal(hiddenTabs({ charity: { enabled: true } }).size, 0);
});

test('activer, éteindre ; un module « bientôt » reste éteint ; les dépendances sont respectées', () => {
  const t = {};
  setModule(t, 'buvette', false);
  assert.equal(moduleOn(t, 'buvette'), false);
  assert.ok(hiddenTabs(t).has('buvette'));
  setModule(t, 'cagnotte', true);
  assert.equal(t.charity.enabled, true, 'la cagnotte garde son réglage historique');
  setModule(t, 'photos', true);
  assert.equal(moduleOn(t, 'photos'), false, 'pas encore disponible');
  assert.equal(t.modules.photos, undefined, 'rien n’est écrit pour un module indisponible');
  for (const m of MODULES) for (const r of m.requires || []) assert.ok(MODULES.some((x) => x.id === r), `${m.id} dépend d’un module inconnu`);
});

test('bandeaux : rien si le module est éteint ou l’offre terminée', () => {
  const soon = new Date(Date.now() + 60000).toISOString(), past = new Date(Date.now() - 1000).toISOString();
  const t = { promo: { offers: [{ id: 'a', kind: 'happy', until: soon }, { id: 'b', kind: 'flash', until: past }] } };
  assert.deepEqual(liveOffers(t), [], 'module buvette animée pas encore disponible');
});
