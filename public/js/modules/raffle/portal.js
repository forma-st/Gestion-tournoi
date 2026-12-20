// Tombola dans le portail des joueurs (onglet Infos) : les lots, les gagnants, « Vérifier mon ticket ».
import { html, euros } from '../../ui.js';
import { raffleOf, winnerName } from './logic.js';

export function card(t) {
  const r = raffleOf(t);
  if (!r.prizes.length) return '';
  const won = r.prizes.filter((p) => p.winner != null);
  return html`<section class="card stack" aria-labelledby="rfp-h">
    <h3 id="rfp-h" style="margin:0">Tombola</h3>
    ${r.open && won.length < r.prizes.length ? html`<p style="margin:0">Tickets à la table de marque : ${r.bundle ? `${euros(r.price)} le ticket, ${r.bundle.qty} pour ${euros(r.bundle.price)}` : `${euros(r.price)} le ticket`}.${won.length ? '' : ' Tirage en direct sur le grand écran.'}</p>` : ''}
    <ol class="rfp-lots">${r.prizes.map((p) => html`<li><span><b>${p.label || 'Lot surprise'}</b>${p.sponsor ? html`<br><span class="small muted">offert par ${p.sponsor}</span>` : ''}</span>
      ${p.winner != null ? html`<span style="text-align:right"><b class="num">n° ${p.winner}</b><br><span class="small">${winnerName(r, p)}</span></span>` : html`<span class="small muted">à tirer</span>`}</li>`)}</ol>
    ${won.length ? html`<form class="stack" data-form="rf-check" style="gap:.5rem"><div class="rfp-check"><label class="f" style="margin:0;flex:1">Vérifier mon ticket<input type="number" name="n" min="1" inputmode="numeric" required placeholder="Numéro du ticket"></label><button class="btn">Vérifier</button></div><div data-rfres aria-live="polite"></div></form>` : ''}
  </section>`;
}

/** Réponse à « Vérifier mon ticket ». */
export function check(t, form) {
  const r = raffleOf(t);
  const n = +form.n.value;
  const out = form.querySelector('[data-rfres]');
  const p = r.prizes.find((x) => x.winner != null && +x.winner === n);
  const left = r.prizes.filter((x) => x.winner == null).length;
  out.className = `rfp-res ${p ? 'win' : ''}`;
  out.textContent = p ? `Gagné ! Le n° ${n} remporte « ${p.label || 'un lot'} ». Présentez votre ticket à la table de marque.`
    : left ? `Le n° ${n} n’a pas encore gagné. Encore ${left} lot${left > 1 ? 's' : ''} à tirer : gardez votre ticket !`
      : `Le n° ${n} n’a pas gagné cette fois. Merci pour votre soutien au club !`;
}
