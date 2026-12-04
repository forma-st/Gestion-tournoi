// Règles du jeu par sport : modèle par défaut, choix d'un autre modèle, texte réécrit par le club.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAME_RULES, gameRulesFor, playedSports } from '../public/js/rules.js';
import { SPORTS } from '../public/js/engine.js';

test('chaque sport a au moins un modèle de règles, sans ligne vide', () => {
  for (const sp of Object.keys(SPORTS)) {
    const r = gameRulesFor({}, sp);
    assert.ok(r.lines.length >= 1, sp);
    assert.ok(r.lines.every((l) => l.trim().length > 5), sp);
  }
});

test('par défaut : tournante sans vie au ping-pong, élimination totale au dodgeball', () => {
  const pp = gameRulesFor({}, 'tennistable');
  assert.equal(pp.preset, 'tournante');
  assert.ok(pp.lines.some((l) => /Pas de vie/.test(l)));
  assert.match(pp.score, /finale/);
  const db = gameRulesFor({}, 'dodgeball');
  assert.equal(db.preset, 'elimination');
  assert.ok(db.lines.some((l) => /Même nombre de joueurs/.test(l)));
  assert.ok(!db.lines.some((l) => /revient en jeu/.test(l)));
});

test('modèle choisi, puis texte du club (lignes vides ignorées), puis retour au modèle', () => {
  const t = { gameRules: { dodgeball: { preset: 'retour', text: '' } } };
  assert.ok(gameRulesFor(t, 'dodgeball').lines.some((l) => /revient en jeu/.test(l)));
  t.gameRules.volley = { text: 'Règle 1\n\n  Règle 2  \n' };
  const v = gameRulesFor(t, 'volley');
  assert.deepEqual(v.lines, ['Règle 1', 'Règle 2']);
  assert.equal(v.custom, true);
  t.gameRules.volley.text = '';
  assert.equal(gameRulesFor(t, 'volley').lines, GAME_RULES.volley[0].lines);
});

test('sports joués : terrains utilisés seulement, sans doublon', () => {
  const t = { courts: [{ sport: 'volley' }, { sport: 'dodgeball' }, { sport: 'volley' }, { sport: 'foot', active: false }] };
  assert.deepEqual(playedSports(t), ['volley', 'dodgeball']);
});
