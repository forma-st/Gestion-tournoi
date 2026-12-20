// Modules optionnels : état par défaut rétrocompatible, activation, dépendances, onglets masqués.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODULES, moduleOn, setModule, hiddenTabs } from '../public/js/modules/index.js';
import { liveOffers } from '../public/js/views/overlays.js';

test('un ancien tournoi garde sa buvette et sa cagnotte telles quelles', () => {
  assert.equal(moduleOn({}, 'buvette'), true, 'buvette allumée par défaut');
  assert.equal(moduleOn({ charity: { enabled: true } }, 'cagnotte'), true);
  assert.equal(moduleOn({ charity: { enabled: false } }, 'cagnotte'), false);
  const off = hiddenTabs({ charity: { enabled: true } });
  assert.ok(!off.has('buvette') && !off.has('cagnotte'));
  assert.ok(off.has('photos'), 'le mur photo est éteint tant qu’on ne l’active pas');
});

test('activer, éteindre ; un module « bientôt » reste éteint ; les dépendances sont respectées', () => {
  const t = {};
  setModule(t, 'buvette', false);
  assert.equal(moduleOn(t, 'buvette'), false);
  assert.ok(hiddenTabs(t).has('buvette'));
  setModule(t, 'cagnotte', true);
  assert.equal(t.charity.enabled, true, 'la cagnotte garde son réglage historique');
  // un module « bientôt » (il n'en reste plus dans le registre : on en simule un)
  const soon = { id: 'bientot', label: 'Bientôt', ready: false };
  MODULES.push(soon);
  try {
    setModule(t, 'bientot', true);
    assert.equal(moduleOn(t, 'bientot'), false, 'pas encore disponible');
    assert.equal(t.modules?.bientot, undefined, 'rien n’est écrit pour un module indisponible');
  } finally { MODULES.pop(); }
  for (const m of MODULES) for (const r of m.requires || []) assert.ok(MODULES.some((x) => x.id === r), `${m.id} dépend d’un module inconnu`);
});

test('bandeaux : rien si le module est éteint ou l’offre terminée', () => {
  const soon = new Date(Date.now() + 60000).toISOString(), past = new Date(Date.now() - 1000).toISOString();
  const t = { promo: { offers: [{ id: 'a', kind: 'happy', until: soon }, { id: 'b', kind: 'flash', until: past }] } };
  assert.deepEqual(liveOffers(t), [], 'module éteint par défaut');
  setModule(t, 'animbar', true);
  assert.deepEqual(liveOffers(t).map((o) => o.id), ['a'], 'seule l’offre en cours');
  setModule(t, 'buvette', false);
  assert.deepEqual(liveOffers(t), [], 'sans buvette, pas de buvette animée');
});

test('happy hour et vente flash : le prix baisse pendant l’offre seulement, la meilleure offre gagne', async () => {
  const { promoPrice, saleLine } = await import('../public/js/money.js');
  const now = Date.now(), soon = new Date(now + 600000).toISOString();
  const t = { modules: { animbar: { on: true } }, buvette: [{ id: 'b', name: 'Bière', price: 3, category: 'Boissons' }, { id: 'c', name: 'Crêpe', price: 2, category: 'Sucré' }], sales: [],
    promo: { offers: [{ id: 'h', kind: 'happy', pct: 50, cats: ['Boissons'], until: soon }, { id: 'f', kind: 'flash', pid: 'c', price: 1, qty: 2, until: soon }] } };
  assert.equal(promoPrice(t, t.buvette[0]).price, 1.5);
  assert.equal(promoPrice(t, t.buvette[1]).price, 1);
  assert.equal(saleLine(t, { pid: 'b', qty: 2 }).offer, 'h', 'la vente garde la trace de l’offre');
  assert.equal(saleLine(t, { pid: 'b', qty: 1 }, now + 3600000).price, 3, 'après la fin : prix normal');
  t.sales.push({ id: 's', items: [{ pid: 'c', qty: 2, price: 1, offer: 'f' }] });
  assert.equal(promoPrice(t, t.buvette[1]).price, 2, 'vente flash épuisée');
  t.modules.animbar.on = false;
  assert.equal(promoPrice(t, t.buvette[0]).price, 3, 'module éteint : aucun effet');
});
