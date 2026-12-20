// « Ma soirée » dans le portail : le bilan de mon équipe (ou le mien en mêlée), mes badges, mes matchs,
// les photos de l'équipe, et la notification avant mes matchs.
import { html, teamName, matchTime, toast, plural } from '../../ui.js';
import { isMelee } from '../../formats/melee.js';
import { moduleOn } from '../index.js';
import { myNight, BADGES } from './logic.js';

const ord = (n) => (n === 1 ? '1er' : `${n}e`);

export function view(ctx, role, notif) {
  const { t } = ctx;
  const who = role?.playerId ? { playerId: role.playerId } : role?.teamId ? { teamId: role.teamId } : null;
  if (!who) {
    return html`<div class="empty stack" style="gap:.8rem"><p><b>Votre soirée, en un coup d’œil.</b></p><p>Bilan, badges, prochains matchs et photos de votre équipe.</p>
      <div><button class="btn ball" data-act="${isMelee(t) ? 'pick-player' : 'pick-team'}">${isMelee(t) ? 'Je suis un joueur' : 'Je suis une équipe'}</button></div></div>`;
  }
  const { stats: s, badges, upcoming } = myNight(t, who, ctx.resolved);
  const name = who.playerId ? (t.players || []).find((p) => p.id === who.playerId)?.name || '' : teamName(t, who.teamId);
  // rang dans sa poule (ou au classement général)
  let rank = '';
  if (who.teamId) for (const [L, rows] of Object.entries(ctx.standings || {})) {
    const i = rows.findIndex((r) => r.team === who.teamId);
    if (i >= 0 && rows.some((r) => r.played)) rank = `${ord(i + 1)} ${['roundrobin', 'swiss'].includes(t.format?.type) ? 'au classement' : `de la poule ${L}`}`;
  }
  const next = upcoming[0];
  const court = next && t.courts.find((c) => c.id === next.m.courtId);
  const foeName = (e) => (isMelee(t) ? teamName(t, e.foe) : e.foe ? teamName(t, e.foe) : 'adversaire à venir');
  const photos = (Array.isArray(t.photos) ? t.photos : []).filter((p) => who.teamId && p.team === who.teamId).slice(-6).reverse();
  const share = `${name} au ${t.name} : ${plural(s.won, 'victoire')} en ${plural(s.played, 'match', 'matchs')}${badges.length ? `, badges ${badges.map((b) => BADGES[b][0]).join(', ')}` : ''}.`;
  return html`<div class="stack">
    <section class="night-hero" aria-labelledby="night-h">
      <p class="night-k">Ma soirée</p>
      <h2 id="night-h">${name}</h2>
      ${s.played ? html`<div class="night-rec"><span><b class="num">${s.won}</b> victoire${s.won > 1 ? 's' : ''}</span><span><b class="num">${s.lost}</b> défaite${s.lost > 1 ? 's' : ''}</span>${s.drawn ? html`<span><b class="num">${s.drawn}</b> nul${s.drawn > 1 ? 's' : ''}</span>` : ''}</div>` : html`<p class="night-wait">Premier match à venir : le bilan se remplit au fil de la soirée.</p>`}
      ${rank ? html`<p class="night-rank">${rank}</p>` : ''}
      ${s.played ? html`<dl class="night-nums"><div><dt>Points marqués</dt><dd class="num">${s.ptsFor}</dd></div><div><dt>Encaissés</dt><dd class="num">${s.ptsAgainst}</dd></div>${s.setsFor + s.setsAgainst > s.played ? html`<div><dt>Sets</dt><dd class="num">${s.setsFor}-${s.setsAgainst}</dd></div>` : ''}${s.refs ? html`<div><dt>Arbitrés</dt><dd class="num">${s.refs}</dd></div>` : ''}</dl>` : ''}
    </section>
    ${next ? html`<a class="card night-next" href="#/t/${t.id}/matchs" style="--c:${court?.color || 'var(--court)'}"><span class="small muted">${next.m.status === 'live' ? 'En cours' : 'Prochain match'} · ${matchTime(t, next.m)} · ${court?.name || ''}</span><b>contre ${foeName(next)}</b></a>` : ''}
    ${notif && moduleOn(t, 'notif') ? notif.card(t, role) : ''}
    <section class="card stack" aria-labelledby="badges-h"><div class="row between"><h3 id="badges-h" style="margin:0">Badges</h3><span class="small muted">${badges.length} obtenu${badges.length > 1 ? "s" : ""}</span></div>
      ${(() => {
        const list = Object.entries(BADGES).filter(([k]) => !who.playerId || !['wall', 'fire', 'podium', 'referee'].includes(k));
        const li = ([k, [label, hint]]) => html`<li class="${badges.includes(k) ? 'got' : ''}"><span class="badge-medal" aria-hidden="true">${label[0]}</span><span><b>${label}</b><small>${hint}</small></span></li>`;
        const got = list.filter(([k]) => badges.includes(k)), left = list.filter(([k]) => !badges.includes(k));
        return html`${got.length ? html`<ul class="badges">${got.map(li)}</ul>` : html`<p class="hint" style="margin:0">Votre premier badge arrive avec votre première victoire.</p>`}
          ${left.length ? html`<details class="badges-more"><summary>${left.length} badge${left.length > 1 ? 's' : ''} à gagner</summary><ul class="badges">${left.map(li)}</ul></details>` : ''}`;
      })()}
    </section>
    ${s.history.length ? html`<section class="card stack" aria-labelledby="hist-h"><h3 id="hist-h" style="margin:0">Mes matchs</h3>
      <ol class="night-hist">${s.history.slice().reverse().map((h) => html`<li><span class="night-o o-${h.outcome}" aria-label="${h.outcome === 'V' ? 'Victoire' : h.outcome === 'D' ? 'Défaite' : 'Nul'}">${h.outcome}</span><span class="night-foe">${foeName(h)}</span><span class="num">${h.sets.map(([a, b]) => `${a}-${b}`).join(' · ')}</span></li>`)}</ol></section>` : ''}
    ${photos.length ? html`<section class="card stack" aria-labelledby="ph-h"><div class="row between"><h3 id="ph-h" style="margin:0">Photos de l’équipe</h3><a class="small" href="#/photos/${t.id}">Toutes les photos</a></div>
      <div class="night-ph">${photos.map((p) => html`<a href="${p.url}" target="_blank" rel="noopener"><img src="${p.url}" alt="${p.caption || 'Photo de l’équipe'}" loading="lazy" decoding="async"></a>`)}</div></section>` : ''}
    ${s.played ? html`<div><button class="btn ghost" data-act="night-share" data-text="${share}">Partager ma soirée</button></div>` : ''}
  </div>`;
}

export async function onClick(ctx, b) {
  if (b.dataset.act !== 'night-share') return false;
  const text = b.dataset.text;
  const url = `${location.origin}${location.pathname}#/p/${ctx.t.id}`;
  try {
    if (navigator.share) await navigator.share({ title: ctx.t.name, text, url });
    else { await navigator.clipboard.writeText(`${text} ${url}`); toast('Texte copié : collez-le où vous voulez', 'ok'); }
  } catch { /* partage annulé */ }
  return true;
}
