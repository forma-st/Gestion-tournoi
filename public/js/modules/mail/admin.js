// Mails automatiques, côté organisation : réglages, aperçu de chaque mail, envoi d'essai, journal des envois.
// Chargé seulement à l'ouverture de l'onglet Mails.
import { store } from '../../store.js';
import { html, raw, toast, $ } from '../../ui.js';
import { MAIL_KINDS, mailSettings } from './kinds.js';

const STATUS = { hold: 'place bloquée', confirmed: 'confirmée', waitlist: 'liste d’attente', pending: 'à valider' };
let previewKind = 'registered', previewStatus = 'hold';

export function panel(ctx) {
  const { t } = ctx;
  const set = mailSettings(t);
  const prov = store.mailProvider;
  const log = (Array.isArray(t.mailLog) ? t.mailLog : []).slice(-40).reverse();
  const name = (id) => t.teams.find((x) => x.id === id)?.name || '—';
  const noEmail = t.teams.filter((x) => ['confirmed', 'hold', 'pending', 'waitlist'].includes(x.status) && !/@/.test(x.email || '')).length;
  return html`<div class="stack">
    <div><h2 style="margin:0">Mails automatiques</h2><p class="hint" style="margin:.25rem 0 0">Chaque équipe reçoit les mails au bon moment, au nom du club. Les réponses arrivent à l’adresse de réponse indiquée.</p></div>
    ${prov ? '' : html`<div class="next-step"><div class="stack" style="gap:.4rem;flex:1"><b>Aucun service d’envoi n’est configuré : les mails ne partent pas encore.</b>
      <span class="small">Dans Vercel, onglet Settings puis Environment Variables, ajoutez :</span>
      <ul class="small" style="margin:0;padding-left:1.2rem">
        <li><code>MAIL_FROM</code> : l’expéditeur, par exemple <code>Rambouillet Volley &lt;tournoi@rambouillet-volleyball.fr&gt;</code></li>
        <li><code>RESEND_API_KEY</code> (Resend) ou <code>BREVO_API_KEY</code> (Brevo) : la clé du service d’envoi</li>
        <li><code>CRON_SECRET</code> : un mot de passe au hasard, pour la tâche du matin (rappels, places expirées)</li>
      </ul>
      <span class="small">Le domaine de l’expéditeur doit être vérifié chez Resend ou Brevo (deux ou trois lignes à ajouter dans les DNS du domaine du club), sinon les mails arrivent en indésirables. Redéployez ensuite.</span></div></div>`}
    <div class="wizard">
      <div class="stack">
        <form class="card stack" data-nosubmit><h3 style="margin:0">Les mails envoyés</h3>
          ${Object.entries(MAIL_KINDS).map(([k, m]) => html`<label class="check"><input type="checkbox" data-path="modules.mail.kinds.${k}" ${set.kinds[k] !== false ? raw('checked') : ''}> <span><b>${m.label}</b><br><span class="hint">${m.when}</span></span></label>`)}
          <label class="f">Adresse de réponse<input type="email" data-path="modules.mail.replyTo" value="${set.replyTo}" placeholder="contact@rambouillet-volleyball.fr"></label>
          <label class="f">Message ajouté à chaque mail <span class="hint">Facultatif : parking, vestiaires, tenue…</span><textarea data-path="modules.mail.extra" rows="3" maxlength="600">${set.extra}</textarea></label>
          ${noEmail ? html`<p class="hint" style="margin:0">${noEmail} équipe${noEmail > 1 ? 's n’ont' : ' n’a'} pas d’adresse mail : elle${noEmail > 1 ? 's' : ''} ne recevr${noEmail > 1 ? 'ont' : 'a'} rien.</p>` : ''}
        </form>
        <section class="card stack" aria-labelledby="ml-prev-h"><div class="row between"><h3 id="ml-prev-h" style="margin:0">Aperçu</h3>
          <div class="row"><select id="ml-kind" aria-label="Mail à afficher">${Object.entries(MAIL_KINDS).map(([k, m]) => html`<option value="${k}" ${k === previewKind ? raw('selected') : ''}>${m.label}</option>`)}</select>
          ${previewKind === 'registered' ? html`<select id="ml-status" aria-label="Situation de l’équipe">${Object.entries(STATUS).map(([k, l]) => html`<option value="${k}" ${k === previewStatus ? raw('selected') : ''}>${l}</option>`)}</select>` : ''}</div></div>
          <div id="ml-preview" class="mailprev" aria-live="polite"><p class="hint">Chargement…</p></div>
          <div class="row"><input type="email" id="ml-to" placeholder="votre@adresse.fr" aria-label="Adresse pour l’essai" style="flex:1;min-width:200px"><button class="btn ghost sm" data-act="ml-test" ${prov ? '' : 'disabled'}>Envoyer cet essai</button></div>
        </section>
      </div>
      <aside class="stack">
        <div class="card stack"><h3 style="margin:0">Envoi</h3>
          <p class="small" style="margin:0">${prov ? html`Les mails partent par <b>${prov}</b>.` : 'Pas de service d’envoi configuré.'}</p>
          <p class="hint" style="margin:0">Les confirmations partent aussitôt. Les rappels et les places expirées sont traités chaque matin ; vous pouvez aussi lancer ce passage maintenant.</p>
          <button class="btn ghost sm" data-act="ml-run" ${prov ? '' : 'disabled'}>Envoyer les rappels dus maintenant</button></div>
        <div class="card stack"><h3 style="margin:0">Journal</h3>
          ${log.length ? html`<ul class="mllog">${log.map((l) => html`<li class="${l.ok ? '' : 'ko'}"><span>${new Date(l.at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span><b>${name(l.team)}</b> ${MAIL_KINDS[l.kind]?.label || l.kind}${l.ok ? '' : html`<br><span class="hint">Non envoyé : ${l.err || 'erreur'}</span>`}</li>`)}</ul>` : html`<p class="hint" style="margin:0">Aucun mail envoyé pour l’instant.</p>`}
        </div>
      </aside>
    </div>
  </div>`;
}

/** Aperçu : appelé après l'affichage de l'onglet (le mail est mis en forme par le serveur). */
export async function mountPanel(ctx, root) {
  const box = $('#ml-preview', root);
  if (!box) return;
  const kind = $('#ml-kind', root), st = $('#ml-status', root);
  kind?.addEventListener('change', () => { previewKind = kind.value; ctx.rerender(); });
  st?.addEventListener('change', () => { previewStatus = st.value; mountPanel(ctx, root); });
  try {
    const m = await store.mailAction(ctx.t.id, { op: 'preview', kind: previewKind, status: previewKind === 'registered' ? previewStatus : undefined });
    box.innerHTML = '';
    const subj = document.createElement('p');
    subj.className = 'small';
    subj.innerHTML = '<b>Objet :</b> ';
    subj.append(document.createTextNode(m.subject || ''));
    const body = document.createElement('div');
    body.className = 'mailprev-body';
    body.innerHTML = m.html || ''; // mis en forme et échappé par le serveur
    box.append(subj, body);
  } catch (e) { box.innerHTML = ''; box.append(Object.assign(document.createElement('p'), { className: 'hint', textContent: e.message })); }
}

export async function onAction(ctx, act, b) {
  const { t } = ctx;
  try {
    if (act === 'ml-test') {
      const to = $('#ml-to')?.value.trim();
      if (!to) { toast('Indiquez une adresse mail', 'err'); return true; }
      b.disabled = true;
      await store.mailAction(t.id, { op: 'test', kind: previewKind, status: previewStatus, to });
      toast(`Essai envoyé à ${to}`, 'ok');
    } else if (act === 'ml-run') {
      b.disabled = true;
      const r = await store.mailAction(t.id, { op: 'run' });
      const x = r.run?.[0] || { mails: 0, events: 0 };
      toast(x.mails || x.events ? `${x.mails} mail${x.mails > 1 ? 's' : ''} envoyé${x.mails > 1 ? 's' : ''}${x.events ? `, ${x.events} inscription${x.events > 1 ? 's' : ''} mise${x.events > 1 ? 's' : ''} à jour` : ''}` : 'Rien à envoyer aujourd’hui', 'ok');
      ctx.rerender();
    } else return false;
  } catch (e) { toast(e.message, 'err'); }
  b.disabled = false;
  return true;
}
