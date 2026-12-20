// Animations dans le portail (onglet Ambiance) : pronostic « Qui va gagner ? » et mur des supporters.
import { store } from '../../store.js';
import { html, raw, toast, teamName } from '../../ui.js';
import { finalPodium } from '../../engine.js';
import { funSettings, pollCounts, pollPossible, shownWall, deviceId, TEXT_MAX, NAME_MAX } from './logic.js';

const myVote = (t) => { try { return localStorage.getItem(`rot:vote:${t.id}`) || ''; } catch { return ''; } };
const myName = () => { try { return localStorage.getItem('rot:cheername') || ''; } catch { return ''; } };
const hhmm = (iso) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

export function view(ctx, role) {
  const { t } = ctx;
  const set = funSettings(t);
  const teams = t.teams.filter((x) => x.status === 'confirmed').sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const parts = [];
  if (set.poll !== false && pollPossible(t)) parts.push(pollCard(ctx, teams));
  if (set.wall !== false) parts.push(wallCard(ctx, teams, role));
  return parts.length ? html`<div class="stack">${parts}</div>` : html`<div class="empty"><p>Pas d’animation pour l’instant.</p></div>`;
}

function pollCard(ctx, teams) {
  const { t } = ctx;
  const c = pollCounts(t);
  const mine = myVote(t);
  const champ = finalPodium(t, ctx.resolved)?.[0];
  const show = mine || c.closed || champ;
  return html`<section class="card stack" aria-labelledby="poll-h">
    <h3 id="poll-h" style="margin:0">Qui va gagner le tournoi ?</h3>
    ${champ ? html`<p style="margin:0"><b>${teamName(t, champ)}</b> a gagné ! ${c.total ? `${c.rows.find((r) => r.team === champ)?.pct || 0} % des pronostics l’avaient vu venir.` : ''}${mine ? (mine === champ ? ' Bien joué, vous aviez vu juste !' : ' Pas cette fois pour votre pronostic.') : ''}</p>`
      : c.closed ? html`<p class="hint" style="margin:0">Les pronostics sont fermés : réponse à la fin du tournoi.</p>`
        : html`<p class="hint" style="margin:0">${mine ? 'Vous pouvez changer d’avis jusqu’à la fermeture des pronostics.' : 'Un pronostic par téléphone. Les résultats s’affichent sur le grand écran.'}</p>`}
    ${!c.closed && !champ ? html`<div class="pollpick" role="group" aria-label="Votre pronostic">${teams.map((x) => html`<button class="btn sm ${mine === x.id ? '' : 'ghost'}" data-act="fun-vote" data-team="${x.id}" ${mine === x.id ? raw('aria-pressed="true"') : raw('aria-pressed="false"')}>${x.name}</button>`)}</div>` : ''}
    ${show && c.total ? html`<ol class="pollbars">${c.rows.slice(0, 8).map((r) => html`<li class="${r.team === mine ? 'me' : ''} ${r.team === champ ? 'champ' : ''}"><span class="pb-n">${teamName(t, r.team)}</span><span class="pb-bar"><i style="width:${Math.max(2, r.pct)}%"></i></span><span class="pb-p num">${r.pct} %</span></li>`)}</ol><p class="small muted" style="margin:0">${c.total} pronostic${c.total > 1 ? 's' : ''}</p>` : ''}
  </section>`;
}

function wallCard(ctx, teams, role) {
  const { t } = ctx;
  const set = funSettings(t);
  const msgs = shownWall(t).slice(-15).reverse();
  const mineTeam = role?.teamId || '';
  return html`<section class="card stack" aria-labelledby="wall-h">
    <h3 id="wall-h" style="margin:0">Mur des supporters</h3>
    <p class="hint" style="margin:0">Encouragez une équipe : votre message passe sur le grand écran${set.moderation === 'auto' ? '' : ' après relecture par l’organisation'}.</p>
    <form class="stack" data-form="fun-cheer" style="gap:.6rem">
      <div class="grid2"><label class="f">Votre prénom<input type="text" name="name" maxlength="${NAME_MAX}" value="${myName()}" autocomplete="given-name" placeholder="Facultatif"></label>
        <label class="f">J’encourage<select name="team"><option value="">Tout le monde</option>${teams.map((x) => html`<option value="${x.id}" ${x.id === mineTeam ? raw('selected') : ''}>${x.name}</option>`)}</select></label></div>
      <label class="f">Message<textarea name="text" maxlength="${TEXT_MAX}" required rows="2" placeholder="Allez les Aigles, on lâche rien !"></textarea></label>
      <div class="row between"><span class="small muted" data-count>0/${TEXT_MAX}</span><button class="btn">Envoyer</button></div>
    </form>
    ${msgs.length ? html`<ul class="cheers">${msgs.map((m) => html`<li><p>${m.text}</p><span class="small muted">${m.name}${m.team ? ` pour ${teamName(t, m.team)}` : ''} · ${hhmm(m.at)}</span></li>`)}</ul>` : ''}
  </section>`;
}

/** Clics et envois de l'onglet. Renvoie true si l'évènement a été traité. */
export async function onClick(ctx, b) {
  if (b.dataset.act !== 'fun-vote') return false;
  const { t } = ctx;
  b.disabled = true;
  try {
    await store.funPost(t.id, { kind: 'vote', team: b.dataset.team, device: deviceId() });
    try { localStorage.setItem(`rot:vote:${t.id}`, b.dataset.team); } catch { /* */ }
    toast(`Pronostic enregistré : ${teamName(t, b.dataset.team)}`, 'ok');
    ctx.rerender();
  } catch (e) { toast(e.message, 'err'); b.disabled = false; }
  return true;
}

export async function onSubmit(ctx, form) {
  const { t } = ctx;
  const btn = form.querySelector('button');
  btn.disabled = true;
  try {
    const name = form.name.value.trim();
    try { localStorage.setItem('rot:cheername', name); } catch { /* */ }
    const r = await store.funPost(t.id, { kind: 'cheer', name, text: form.text.value, team: form.team.value });
    form.text.value = '';
    toast(r.status === 'ok' ? 'Message envoyé : il passe sur le grand écran' : 'Message envoyé : il passera sur le grand écran après relecture', 'ok');
    if (r.status === 'ok') { document.activeElement?.blur?.(); ctx.rerender(); }
  } catch (e) { toast(e.message, 'err'); }
  btn.disabled = false;
}

export function mount(root) {
  const ta = root.querySelector('form[data-form=fun-cheer] textarea');
  const out = root.querySelector('[data-count]');
  ta?.addEventListener('input', () => { out.textContent = `${ta.value.length}/${TEXT_MAX}`; });
}
