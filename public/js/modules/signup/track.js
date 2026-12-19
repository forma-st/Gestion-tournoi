// Page de suivi d'une inscription (lien secret donné à l'inscription) : statut, échéance de la place bloquée,
// rang en liste d'attente, paiement, désistement. Une équipe désistée libère sa place pour la suivante.
import { store } from '../../store.js';
import { html, toast, confirmBox, euros, fmtDate, clubMark, contrastInk, safeUrl } from '../../ui.js';
import { teamDue } from '../../money.js';
import { PROVIDERS } from '../../views/settings.js';
import { formatExplain } from '../../views/promo.js';

const fmtWhen = (iso) => new Date(iso).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const nth = (n) => (n === 1 ? '1re' : `${n}e`);

export async function view(ctx) {
  const { t, route } = ctx;
  const ref = route.params[1] || '', key = route.query.k || '';
  let s = null, err = '';
  try { s = await store.signupStatus(t.id, ref, key); } catch (e) { err = e.message; }
  const r = t.registration || {};
  const head = html`<header class="topbar" style="background:${t.theme || 'var(--ink)'}"><div class="in"><a class="brand" href="#/p/${t.id}" style="${contrastInk(t.theme || '#1B1D3A') ? 'color:var(--ink)' : ''}">${clubMark(t)}<span>${t.name}</span></a></div></header>`;
  if (!s) return { title: 'Mon inscription', html: html`${head}<main class="wrap narrow"><div class="empty"><h1 style="font-size:1.4rem">Inscription introuvable</h1><p>${err} Vérifiez le lien reçu à l’inscription, ou contactez l’organisation${t.contact ? ` : ${t.contact}` : ''}.</p></div></main>` };
  const due = teamDue(t, s);
  let pay = safeUrl(r.paymentUrl);
  if (pay && r.paymentProvider === 'stripe') { try { const u = new URL(pay); u.searchParams.set('client_reference_id', s.ref || s.id); pay = u.href; } catch { /* lien invalide */ } }
  const STATE = {
    confirmed: ['ok', 'Inscription confirmée', 'Votre équipe est inscrite. À bientôt sur les terrains !'],
    pending: ['wait', 'Inscription reçue', 'L’organisation va valider votre inscription.'],
    hold: ['wait', 'Place bloquée', s.holdUntil ? `Réglez l’inscription avant le ${fmtWhen(s.holdUntil)} (encore ${s.hoursLeft} h) : sinon la place est proposée à l’équipe suivante.` : 'Réglez l’inscription pour la confirmer.'],
    waitlist: ['wait', `Liste d’attente : ${nth(s.rank)} sur ${s.waitCount}`, 'Dès qu’une place se libère, elle est proposée à la première équipe de la liste. Revenez sur cette page ou surveillez vos mails.'],
    expired: ['off', 'Place expirée', 'Le paiement n’est pas arrivé à temps et la place a été proposée à une autre équipe. Contactez l’organisation si vous avez réglé.'],
    withdrawn: ['off', 'Inscription annulée', 'Votre équipe s’est désistée.'],
  }[s.status] || ['wait', s.status, ''];
  const canPay = ['hold', 'pending', 'confirmed'].includes(s.status) && s.payment === 'unpaid' && due > 0;
  return {
    title: `Mon inscription · ${t.name}`,
    html: html`${head}<main class="wrap narrow stack" style="gap:1rem">
      <div class="card stack signup-state ${STATE[0]}">
        <span class="muted small">${s.name} · réf. ${s.ref}</span>
        <h1 style="margin:0;font-size:1.8rem">${STATE[1]}</h1>
        <p style="margin:0">${STATE[2]}</p>
        <p class="small muted" style="margin:0">${fmtDate(t.date)} · ${t.startTime} · ${t.venue || ''}</p>
      </div>
      ${canPay ? html`<div class="card stack"><b>Paiement : ${euros(due)}</b>
        ${pay && r.paymentProvider !== 'onsite' ? html`<a class="btn ball block" href="${pay}" target="_blank" rel="noopener">Payer avec ${PROVIDERS[r.paymentProvider]?.label || 'le lien'}</a><span class="hint">Indiquez la référence ${s.ref} si elle est demandée. La confirmation peut prendre un peu de temps : l’organisation pointe les paiements.</span>` : html`<span>Le règlement se fait auprès de l’organisation${t.contact ? ` (${t.contact})` : ''}.</span>`}</div>` : ''}
      ${s.pin ? html`<div class="card flat"><span class="muted small">Code PIN de l’équipe</span><div class="num" style="font-size:1.8rem">${s.pin}</div><span class="hint">Pour saisir vos scores le jour J.</span></div>` : ''}
      ${s.players.length ? html`<div class="card"><b>Joueurs</b><p style="margin:.3rem 0 0">${s.players.join(', ')}</p></div>` : ''}
      ${formatExplain(t)}
      ${['confirmed', 'pending', 'hold', 'waitlist'].includes(s.status) ? html`<div class="card flat stack"><b>Vous ne pouvez plus venir ?</b><span class="hint">Prévenez-nous ici : votre place part tout de suite à l’équipe suivante.${r.fee && s.payment !== 'unpaid' ? ' Pour un remboursement, voyez avec l’organisation.' : ''}</span><div><button class="btn danger sm" data-act="withdraw">Désister mon équipe</button></div></div>` : ''}
      <p class="small" style="text-align:center"><a href="#/p/${t.id}">Page du tournoi</a></p>
    </main>`,
    mount(root) {
      root.addEventListener('click', async (e) => {
        if (!e.target.closest('[data-act=withdraw]')) return;
        if (!(await confirmBox('Désister l’équipe ?', `${s.name} ne participera pas au tournoi et sa place est proposée à l’équipe suivante. C’est définitif.`, 'Désister'))) return;
        try { await store.signupStatus(t.id, ref, key, 'withdraw'); toast('Désistement enregistré', 'ok'); ctx.rerender(); } catch (er) { toast(er.message, 'err'); }
      });
    },
  };
}
