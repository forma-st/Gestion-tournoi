// Cagnotte solidaire, côté public : widget du portail et des affiches, page « Faire un don », signalement d'un don.
// À part de la buvette pour que le portail des joueurs ne charge pas toute la caisse.
import { store } from '../store.js';
import { html, toast, modal, euros, safeUrl } from '../ui.js';
import { charityTotals } from '../money.js';

export const charityOf = (t) => t._charity || charityTotals(t);
/** Cagnotte visible du public (portail, grand écran, affiches) : active et pas masquée par l'organisation. */
export const charityShown = (t) => !!t.charity?.enabled && !t.charity.hidden;

// ------------------------------------------------------------------ widget cagnotte (portail, promo)
export function charityCard(t, { donate = true } = {}) {
  const c = t.charity;
  if (!charityShown(t)) return '';
  const x = charityOf(t);
  return html`<div class="card stack dark" style="background:var(--night);color:#fff">
    <h3 style="color:var(--ball);margin:0">${c.label || 'Cagnotte solidaire'}</h3>
    <div class="num" style="font-size:2.6rem;line-height:1">${euros(x.total)} ${x.goal ? html`<span style="font-size:1.1rem;opacity:.7">sur ${euros(x.goal)}</span>` : ''}</div>
    ${x.goal ? html`<div class="places"><i style="width:${x.pct}%"></i></div>` : ''}
    ${x.pledgeOn ? html`<p style="margin:0">Chaque point marqué rapporte ${euros(c.pointPledge)}${c.pledgeSponsor ? ` grâce à ${c.pledgeSponsor}` : ''} : <b>${x.points} points</b> marqués, soit <b>${euros(x.pledge)}</b>.</p>` : ''}
    ${x.next ? html`<p style="margin:0">Prochain palier : <b>${euros(x.next.amount)}</b> → ${x.next.label}</p>` : ''}
    ${x.reached.length ? html`<p style="margin:0;opacity:.85">Défis débloqués : ${x.reached.map((m) => m.label).join(' · ')}</p>` : ''}
    ${donate ? html`<div class="row"><a class="btn ball" href="#/don/${t.id}">Faire un don</a><button class="btn ghost" style="color:#fff;border-color:rgba(255,255,255,.35)" data-act="declare-don">J’ai donné, je le signale</button></div>` : ''}
  </div>`;
}

/** Page publique « Faire un don » : paiement au club (lien, Wero/Lydia, sur place) puis signalement du don. */
export async function donView(ctx) {
  const { t } = ctx;
  const c = t.charity || {};
  if (!c.enabled) return { title: 'Dons', html: html`<main class="sheet"><div class="empty">Pas de cagnotte pour ce tournoi.</div></main>` };
  const payee = c.payee || t.organizer || 'le club';
  return {
    title: `Faire un don · ${t.name}`,
    html: html`<main class="sheet" style="max-width:520px"><h1 class="sr">Faire un don · ${t.name}</h1>
      ${charityCard(t, { donate: false })}
      <div class="card stack"><h2 style="margin:0">Faire un don</h2>
        <p style="margin:0">Les dons sont collectés par <b>${payee}</b>, qui reverse l’intégralité au ${c.label || 'profit de la cause'}.</p>
        ${safeUrl(c.payUrl) ? html`<a class="btn ball block" style="min-height:54px;font-size:1.1rem" href="${safeUrl(c.payUrl)}" target="_blank" rel="noopener noreferrer">Donner en ligne (carte bancaire)</a>` : ''}
        ${c.payPhone ? html`<div class="card flat stack" style="gap:.4rem"><b>Par Wero ou Lydia</b><span>Envoyez votre don au <b class="num" style="font-size:1.4rem">${c.payPhone}</b> (${payee}), avec « ${c.label || 'Don'} » en message.</span><div><button class="btn ghost sm" data-copy="${c.payPhone.replace(/\s/g, '')}">Copier le numéro</button></div></div>` : ''}
        <div class="card flat stack" style="gap:.4rem"><b>Sur place</b><span>En espèces ou par carte, à l’accueil ou à la buvette.</span></div>
        <button class="btn ghost block" data-act="declare-don">J’ai donné : je le signale pour l’afficher à l’écran</button>
        <p class="hint" style="margin:0">Votre don apparaît sur le grand écran après vérification par l’organisation.</p>
      </div>
      <p class="small muted" style="text-align:center"><a href="#/t/${t.id}">Matchs et classements</a></p>
    </main>`,
    mount(root) {
      root.addEventListener('click', async (e) => {
        if (e.target.closest('[data-act=declare-don]')) declareDonation(t);
        const cp = e.target.closest('[data-copy]');
        if (cp) { try { await navigator.clipboard.writeText(cp.dataset.copy); toast('Numéro copié', 'ok'); } catch { toast(cp.dataset.copy); } }
      });
    },
  };
}

export async function declareDonation(t) {
  const r = await modal({
    title: `Signaler un don au ${t.charity.label || 'profit de la cause'}`,
    body: html`<p class="hint" style="margin:0">Vous avez donné en ligne, dans l’urne ou à la buvette ? Signalez-le : après vérification, votre don s’affiche sur le grand écran.</p>
      <div class="grid2"><label class="f">Prénom ou équipe<input type="text" name="name" maxlength="60" required></label><label class="f">Montant (€)<input type="number" name="amount" min="1" step="1" required></label></div>
      <label class="f">Comment ?<select name="method"><option value="online">En ligne</option><option value="cash">Espèces (urne)</option><option value="card">Carte</option><option value="lydia">Lydia / Wero</option></select></label>
      <label class="f">Un petit mot <span class="hint">Facultatif, affiché sur l’écran</span><input type="text" name="message" maxlength="140"></label>
      <label class="check"><input type="checkbox" name="anonymous"> Rester anonyme à l’écran</label>`,
    ok: 'Signaler mon don',
  });
  if (!r) return;
  try { await store.donate(t.id, { name: r.name, amount: +r.amount, method: r.method, message: r.message, anonymous: r.anonymous }); toast('Merci ! Votre don sera affiché après vérification', 'ok'); }
  catch (e) { toast(e.message, 'err'); }
}

