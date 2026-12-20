// Animations, côté organisation : réglages, messages à relire, pronostics.
import { store } from '../../store.js';
import { html, raw, toast, confirmBox, teamName } from '../../ui.js';
import { funSettings, wallOf, pollCounts, pollPossible } from './logic.js';

const hhmm = (iso) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

export function panel(ctx) {
  const { t } = ctx;
  const set = funSettings(t);
  const wall = wallOf(t);
  const wait = wall.filter((m) => m.status === 'wait').slice().reverse();
  const shown = wall.filter((m) => m.status === 'ok').slice().reverse();
  const c = pollCounts(t);
  const item = (m, pending) => html`<li class="funadm-msg ${pending ? 'wait' : ''}"><p>${m.text}</p><span class="small muted">${m.name}${m.team ? ` pour ${teamName(t, m.team)}` : ''} · ${hhmm(m.at)}</span>
    <span class="row" style="gap:.3rem">${pending ? html`<button class="btn sm" data-act="fn-ok" data-id="${m.id}">Afficher</button><button class="btn ghost sm" data-act="fn-del" data-id="${m.id}">Refuser</button>`
      : html`<button class="btn ghost sm" data-act="fn-wait" data-id="${m.id}">Masquer</button><button class="btn danger sm" data-act="fn-del" data-id="${m.id}">Supprimer</button>`}</span></li>`;
  return html`<div class="stack">
    <div><h2 style="margin:0">Animations</h2><p class="hint" style="margin:.25rem 0 0">Les spectateurs écrivent sur le mur des supporters et donnent leur pronostic depuis le portail (onglet Ambiance). Le grand écran affiche les deux à tour de rôle.</p></div>
    <div class="wizard">
      <div class="stack">
        ${set.wall !== false ? html`<section class="card stack" aria-labelledby="fn-wait-h">
          <div class="row between"><h3 id="fn-wait-h" style="margin:0">Messages à relire${wait.length ? html` <span class="badge">${wait.length}</span>` : ''}</h3>${wait.length > 1 ? html`<button class="btn sm" data-act="fn-okall">Tout afficher</button>` : ''}</div>
          ${wait.length ? html`<ul class="funadm-list">${wait.map((m) => item(m, true))}</ul>` : html`<p class="hint" style="margin:0">${set.moderation === 'auto' ? 'Affichage immédiat : les messages passent directement sur le grand écran.' : 'Aucun message en attente. Les nouveaux apparaissent ici tout seuls.'}</p>`}
        </section>
        <section class="card stack" aria-labelledby="fn-ok-h"><h3 id="fn-ok-h" style="margin:0">Sur le grand écran (${shown.length})</h3>
          ${shown.length ? html`<ul class="funadm-list">${shown.slice(0, 40).map((m) => item(m, false))}</ul>` : html`<p class="hint" style="margin:0">Pas encore de message affiché.</p>`}
        </section>` : ''}
        ${set.poll !== false && pollPossible(t) ? html`<section class="card stack" aria-labelledby="fn-poll-h"><div class="row between"><h3 id="fn-poll-h" style="margin:0">Pronostics (${c.total})</h3>
            ${c.total ? html`<button class="btn ghost sm" data-act="fn-poll-reset">Remettre à zéro</button>` : ''}</div>
          ${c.total ? html`<ol class="pollbars">${c.rows.map((r) => html`<li><span class="pb-n">${teamName(t, r.team)}</span><span class="pb-bar"><i style="width:${Math.max(2, r.pct)}%"></i></span><span class="pb-p num">${r.n}</span></li>`)}</ol>` : html`<p class="hint" style="margin:0">Aucun pronostic pour l’instant.</p>`}
        </section>` : ''}
      </div>
      <aside class="stack">
        <form class="card stack" data-nosubmit><h3 style="margin:0">Réglages</h3>
          <label class="check"><input type="checkbox" data-path="modules.fun.wall" ${set.wall !== false ? raw('checked') : ''}> Mur des supporters</label>
          <label class="f">Messages<select data-path="modules.fun.moderation">
            <option value="manual" ${set.moderation !== 'auto' ? raw('selected') : ''}>Je relis chaque message avant l’affichage</option>
            <option value="auto" ${set.moderation === 'auto' ? raw('selected') : ''}>Affichage immédiat (je retire après coup)</option></select></label>
          <p class="hint" style="margin:0">Les liens sont refusés d’office. Un message fait 140 caractères au plus.</p>
          <label class="check"><input type="checkbox" data-path="modules.fun.poll" ${set.poll !== false ? raw('checked') : ''}> Pronostic « Qui va gagner le tournoi ? »</label>
          ${pollPossible(t) ? html`<label class="check"><input type="checkbox" data-path="fun.poll.closed" ${c.closed ? raw('checked') : ''}> Pronostics fermés</label>
            <p class="hint" style="margin:0">Fermez-les au début des phases finales : la réponse tombe avec le podium.</p>` : html`<p class="hint" style="margin:0">${t.format?.type === 'melee' ? 'En mêlée, les équipes changent à chaque rotation : pas de pronostic.' : 'Le pronostic s’ouvre dès deux équipes confirmées.'}</p>`}
        </form>
      </aside>
    </div>
  </div>`;
}

const mutate = (t, fn) => store.mutate(t.id, (d) => { d.fun ??= {}; fn(d.fun, d); });

/** Actions de l'onglet (data-act="fn-…"). Renvoie true si l'action a été traitée. */
export async function onAction(ctx, act, b) {
  const { t } = ctx;
  const id = b.dataset.id;
  try {
    if (act === 'fn-ok' || act === 'fn-wait') await mutate(t, (f) => { const m = (f.wall || []).find((x) => x.id === id); if (m) m.status = act.slice(3); });
    else if (act === 'fn-okall') await mutate(t, (f) => { for (const m of f.wall || []) if (m.status === 'wait') m.status = 'ok'; });
    else if (act === 'fn-del') await mutate(t, (f) => { f.wall = (f.wall || []).filter((x) => x.id !== id); });
    else if (act === 'fn-poll-reset') {
      if (!(await confirmBox('Remettre les pronostics à zéro ?', 'Tous les votes sont effacés ; chacun pourra voter à nouveau.', 'Remettre à zéro'))) return true;
      await mutate(t, (f) => { f.poll = { closed: !!f.poll?.closed, votes: {} }; });
      toast('Pronostics remis à zéro', 'ok');
    } else return false;
  } catch (e) { toast(e.message, 'err'); return true; }
  ctx.rerender();
  return true;
}

export const funBadge = (t) => wallOf(t).filter((m) => m.status === 'wait').length;
