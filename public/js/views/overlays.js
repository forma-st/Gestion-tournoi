// Bandeaux posés par les modules au-dessus des écrans publics (grand écran, écran de la buvette) :
// happy hour, vente flash… Ils ne remplacent jamais les terrains ni les scores, et un module éteint n'affiche rien.
//
// Données (canal « promo ») : t.promo.offers = [{ id, kind: 'happy' | 'flash', label, detail, until }]
// until : heure de fin (ISO). Une offre terminée disparaît d'elle-même.
import { html } from '../ui.js';
import { moduleOn } from '../modules/index.js';

/** Offres en cours, de la plus proche de sa fin à la plus lointaine. */
export function liveOffers(t, now = Date.now()) {
  if (!moduleOn(t, 'animbar')) return [];
  return (t.promo?.offers || []).filter((o) => o && o.until && new Date(o.until).getTime() > now)
    .sort((a, b) => a.until.localeCompare(b.until));
}

/** Bandeau des offres en cours (vide s'il n'y en a pas). Le compte à rebours suit data-until. */
export function overlayBar(t) {
  const offers = liveOffers(t);
  if (!offers.length) return '';
  return html`<div class="ovbar" role="status" aria-live="polite">${offers.map((o) => html`<div class="ov ov-${o.kind || 'happy'}">
    <b>${o.label || (o.kind === 'flash' ? 'Vente flash' : 'Happy hour')}</b>${o.detail ? html`<span>${o.detail}</span>` : ''}
    <span class="ov-left num" data-until="${o.until}"></span></div>`)}</div>`;
}

/** Fait vivre les comptes à rebours d'un écran ; renvoie la fonction d'arrêt. */
export function tickOverlays(root, onEnd) {
  const tick = () => {
    let ended = false;
    for (const el of root.querySelectorAll('[data-until]')) {
      const left = Math.max(0, Math.round((new Date(el.dataset.until).getTime() - Date.now()) / 1000));
      el.textContent = left >= 3600 ? `${Math.floor(left / 3600)} h ${String(Math.floor((left % 3600) / 60)).padStart(2, '0')}` : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
      if (!left) ended = true;
    }
    if (ended) onEnd?.();
  };
  tick();
  const h = setInterval(tick, 1000);
  return () => clearInterval(h);
}
