// Pictogrammes dessinés pour l'application (au lieu des emojis, rendus différemment sur chaque téléphone).
// Trait de 1,8 sur une grille de 24, couleur du texte : ils prennent la couleur du terrain ou du bouton.
import { raw } from './ui.js';
import { SPORTS } from './engine.js';

const P = {
  // sports
  volley: '<circle cx="12" cy="12" r="9"/><path d="M12 3c-1.5 3.5-1 7 1 9M3.6 9.2c3.6-.6 6.9.4 8.4 2.8M7 19.6c.6-3.8 2.6-6.4 5-7.6M12 12c3.8.2 6.5 2.1 8 5.2M13 12c2.4-2.7 3-5.9 2.5-8.5"/>',
  beach: '<circle cx="12" cy="10" r="6.5"/><path d="M12 3.5c-1 2.6-.7 5 .7 6.5M5.8 8.5c2.6-.4 5 .3 6.2 1.9M12 10c2.7.1 4.6 1.6 5.6 3.8"/><path d="M2.5 20c2.2-1.6 3.8-1.6 6 0s3.8 1.6 6 0 3.8-1.6 7 0"/>',
  foot: '<circle cx="12" cy="12" r="9"/><path d="m12 8.2 3.4 2.5-1.3 4h-4.2l-1.3-4z"/><path d="M12 8.2V3.4M15.4 10.7l4.3-1.4M14.1 14.7l2.7 3.7M9.9 14.7l-2.7 3.7M8.6 10.7 4.3 9.3"/>',
  hand: '<circle cx="12" cy="12" r="9"/><path d="M4.5 7.5c4 1.2 7 4.6 7.5 13.4M19.5 7.5c-4 1.2-7 4.6-7.5 13.4M3 12.6c3-.6 6.5-.4 9 .9 2.5-1.3 6-1.5 9-.9"/>',
  basket: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18M5.6 5.6c2.4 2.2 2.4 10.6 0 12.8M18.4 5.6c-2.4 2.2-2.4 10.6 0 12.8"/>',
  badminton: '<path d="M9.5 15.5 4 6.5l3-1.5 3.5 7M14.5 15.5 20 6.5 17 5l-3.5 7M12 15V4.5"/><path d="M7 5c3-1.3 7-1.3 10 0"/><circle cx="12" cy="17.8" r="2.7"/>',
  tennistable: '<circle cx="10" cy="9.5" r="6.5"/><path d="m14.6 14.1 5.2 5.2a1.4 1.4 0 0 1-2 2l-5.2-5.2"/><circle cx="19" cy="5" r="1.8"/>',
  ultimate: '<ellipse cx="12" cy="12.5" rx="9.5" ry="4.5"/><path d="M2.5 12.5c0-1.6 4.3-3 9.5-3s9.5 1.4 9.5 3"/><ellipse cx="12" cy="12.5" rx="4" ry="1.6"/>',
  dodgeball: '<circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity=".22"/><path d="M7.5 8.5a5.5 5.5 0 0 1 4-2.5"/>',
  petanque: '<circle cx="7.5" cy="14.5" r="4.5"/><circle cx="16.5" cy="14.5" r="4.5"/><circle cx="12" cy="6" r="1.8" fill="currentColor"/><path d="M4.6 12.5c1.6.8 4.1.8 5.8 0M13.6 12.5c1.6.8 4.1.8 5.8 0"/>',
  autre: '<circle cx="12" cy="14.5" r="5.5"/><path d="M8.5 3h7l-2 6.5h-3zM12 12v5"/>',
  // règles du tournoi
  format: '<path d="M4 5h4v5H4zM4 14h4v5H4zM16 9.5h4v5h-4zM8 7.5h4v9H8M12 12h4"/>',
  match: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V9.5M10 2.5h4M19 6.5l1.5-1.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  rank: '<path d="M3 20.5h18M5 20.5v-7h4.5v7M9.5 20.5V8h5v12.5M14.5 20.5V11H19v9.5"/>',
  ref: '<path d="M3 10.5a4.5 4.5 0 0 0 9 .5h5.5L21 7.5H8.4A4.5 4.5 0 0 0 3 10.5z"/><circle cx="7.5" cy="10.8" r="1.3" fill="currentColor"/><path d="M11 7.5V5.5"/>',
  bar: '<path d="M5 8.5h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3.5v2M11 3v2.5M14 3.5v2"/>',
  heart: '<path d="M12 20s-8-4.6-8-10.4A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 8 2.6C20 15.4 12 20 12 20z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/>',
  clipboard: '<path d="M8 4.5H6a1.5 1.5 0 0 0-1.5 1.5v14A1.5 1.5 0 0 0 6 21.5h12a1.5 1.5 0 0 0 1.5-1.5V6A1.5 1.5 0 0 0 18 4.5h-2"/><path d="M9 3h6v3H9zM8.5 11h7M8.5 15h5"/>',
  sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  card: '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M3 10h18M6.5 14.5h4"/>',
  pin: '<path d="M9 3.5h6M10 3.5v5.5l-3 3.5h10l-3-3.5V3.5M12 12.5V21"/>',
  camera: '<path d="M4 7.5h3.5L9 5h6l1.5 2.5H20a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
};

/** Pictogramme en SVG, à insérer dans un gabarit html`` (déjà sûr). */
export const glyph = (name, cls = '') => raw(`<svg class="ic${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[name] || P.autre}</svg>`);

/** Pictogramme du sport d'un terrain (ou d'une clé de sport). */
export const sportIcon = (courtOrKey) => {
  const k = typeof courtOrKey === 'string' ? courtOrKey : courtOrKey?.sport;
  return glyph(SPORTS[k] && P[k] ? k : 'autre', 'sport');
};

const RULE_ICONS = { 'Le format': 'format', 'Les matchs': 'match', 'Le déroulé': 'clock', 'Le classement': 'rank', 'L’arbitrage': 'ref', 'La buvette': 'bar', 'À savoir': 'info' };
/** Pictogramme d'une rubrique du règlement (tournamentRules). */
export const ruleIcon = (r) => glyph(RULE_ICONS[r.title] || (r.title?.startsWith('Pour le') ? 'heart' : 'info'));
