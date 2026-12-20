// Tombola et partenaires sur le grand écran : deux scènes du panneau latéral (les lots, les partenaires)
// et l'annonce plein écran d'un tirage (le numéro roule quelques secondes, puis le gagnant).
// Chargé seulement si le module est activé ; aucune requête réseau.
import { html, activeSponsors, euros } from '../../ui.js';
import { raffleOf, winnerName, liveDraw, ROLL_MS, SHOW_MS } from './logic.js';

const logoOf = (t, name) => (name ? (t.sponsors || []).find((s) => s.logo && s.name && s.name.trim().toLowerCase() === name.trim().toLowerCase())?.logo : '') || '';
const priceLine = (r) => (r.bundle ? `${euros(r.price)} le ticket · ${r.bundle.qty} pour ${euros(r.bundle.price)}` : `${euros(r.price)} le ticket`);

export function scenes(ctx) {
  const { t } = ctx;
  const r = raffleOf(t);
  const out = [];
  if (r.prizes.length) {
    const left = r.prizes.filter((p) => p.winner == null);
    const won = r.prizes.filter((p) => p.winner != null);
    const row = (p) => {
      const logo = logoOf(t, p.sponsor);
      return html`<li class="rftv-lot ${p.winner != null ? 'won' : ''}"><span class="rftv-n num">${r.prizes.indexOf(p) + 1}</span>
        <span class="rftv-l"><b>${p.label || 'Lot surprise'}</b>${p.sponsor ? html`<small>offert par ${p.sponsor}</small>` : ''}</span>
        ${p.winner != null ? html`<span class="rftv-w"><b class="num">n° ${p.winner}</b><small>${winnerName(r, p)}</small></span>` : logo ? html`<img src="${logo}" alt="${p.sponsor}">` : ''}</li>`;
    };
    // pendant les ventes : les lots à gagner d'abord ; une fois le tirage commencé : les gagnants
    const list = won.length ? [...won, ...left] : left;
    out.push({
      title: won.length ? `Tombola · ${won.length}/${r.prizes.length} lots tirés` : 'Tombola',
      body: html`<div class="rftv">
        ${r.open && left.length ? html`<div class="rftv-sell"><b>Tickets à la table de marque</b><span>${priceLine(r)}</span>${r.sold ? html`<span class="rftv-sold num">${r.sold} vendus</span>` : ''}</div>` : ''}
        <ol class="rftv-lots">${list.slice(0, 7).map(row)}</ol>
        ${list.length > 7 ? html`<p class="rftv-more">et ${list.length - 7} autres lots</p>` : ''}
      </div>`,
    });
  }
  const sp = activeSponsors(t);
  if (sp.length) {
    out.push({
      title: 'Merci à nos partenaires',
      body: html`<div class="sptv n${Math.min(sp.length, 9)}">${sp.slice(0, 9).map((s, i) => html`<div class="sptv-c" style="--i:${i}">${s.logo ? html`<img src="${s.logo}" alt="${s.name}">` : html`<b>${s.name}</b>`}</div>`)}</div>`,
    });
  }
  return out;
}

/** Annonce plein écran d'un tirage en cours (vide sinon). */
export function takeover(ctx) {
  const d = liveDraw(ctx.t);
  if (!d) return '';
  const { prize: p, r } = d;
  const logo = logoOf(ctx.t, p.sponsor);
  const done = d.age >= ROLL_MS;
  const digits = String(Math.max(r.sold || 0, +p.winner)).length;
  return html`<div class="rfdraw ${done ? 'is-done' : ''} ${d.age > ROLL_MS + 1500 ? 'no-anim' : ''}" role="dialog" aria-modal="true" aria-label="Tirage de la tombola" data-rfdraw data-at="${r.live.at}" data-win="${p.winner}" data-max="${Math.max(r.sold || 0, +p.winner)}">
    <div class="rfdraw-in">
      <p class="rfdraw-kicker">Tombola · lot ${d.index + 1} sur ${r.prizes.length}</p>
      <h2 class="rfdraw-lot">${p.label || 'Lot surprise'}</h2>
      ${p.sponsor ? html`<p class="rfdraw-by">${logo ? html`<img src="${logo}" alt="">` : ''}<span>offert par <b>${p.sponsor}</b></span></p>` : ''}
      <div class="rfdraw-ticket"><span class="rfdraw-no">n°</span><span class="rfdraw-num num" data-rfnum style="--d:${digits}">${done ? p.winner : '?'.repeat(digits)}</span></div>
      <p class="rfdraw-who">${done ? (winnerName(r, p) || 'Bravo !') : 'Vérifiez vos tickets…'}</p>
      ${done ? html`<p class="rfdraw-hint">Présentez votre ticket à la table de marque</p>` : ''}
    </div>
  </div>`;
}

/** Fait rouler le numéro jusqu'à l'heure de l'annonce, puis redessine l'écran. Renvoie la fonction d'arrêt. */
export function mountTakeover(root, repaint) {
  const el = root.querySelector('[data-rfdraw]');
  if (!el) return () => {};
  const at = new Date(el.dataset.at).getTime();
  const max = Math.max(1, +el.dataset.max || 1);
  const num = el.querySelector('[data-rfnum]');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let timer = null, stopped = false;
  const roll = () => {
    if (stopped) return;
    const left = at + ROLL_MS - Date.now();
    if (left <= 0) return repaint();
    if (!reduce) num.textContent = String(1 + Math.floor(Math.random() * max));
    // ralentit à l'approche du résultat, comme une roue qui s'arrête
    timer = setTimeout(roll, left < 1500 ? 260 : left < 3000 ? 130 : 60);
  };
  if (Date.now() < at + ROLL_MS) roll();
  else timer = setTimeout(repaint, Math.max(1000, at + ROLL_MS + SHOW_MS - Date.now()));
  return () => { stopped = true; clearTimeout(timer); };
}
