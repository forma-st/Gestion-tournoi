// Animations sur le grand écran : le mur des supporters et les pronostics, deux scènes du panneau latéral.
import { html, teamName } from '../../ui.js';
import { qrSvg } from '../../qr.js';
import { store } from '../../store.js';
import { finalPodium } from '../../engine.js';
import { funSettings, pollCounts, pollPossible, shownWall } from './logic.js';

const invite = (t, title, sub) => html`<div class="phtv-cta"><div class="phtv-qr">${qrSvg(`${store.baseUrl()}#/t/${t.id}/ambiance`)}</div><div><b>${title}</b><span>${sub}</span></div></div>`;
const colorOf = (t, id) => t.teams.find((x) => x.id === id)?.color || 'var(--ball)';

export function scenes(ctx) {
  const { t } = ctx;
  const set = funSettings(t);
  const out = [];
  if (set.wall !== false) {
    const all = shownWall(t);
    // à chaque passage, le plus récent puis trois autres pris au fil du mur
    const turn = Math.floor(Date.now() / 12000);
    const rest = all.slice(0, -1).reverse();
    const pick = all.length ? [all.at(-1), ...(rest.length <= 3 ? rest : [0, 1, 2].map((i) => rest[(turn * 3 + i) % rest.length]))] : [];
    out.push({
      title: 'Mur des supporters',
      body: html`<div class="funtv">${pick.length
        ? html`<ul class="funtv-wall">${pick.map((m, i) => html`<li class="${i ? '' : 'new'}" style="--c:${colorOf(t, m.team)};--i:${i}"><p>${m.text}</p><span>${m.name}${m.team ? html` pour <b>${teamName(t, m.team)}</b>` : ''}</span></li>`)}</ul>`
        : html`<p class="funtv-empty">Le mur attend vos encouragements !</p>`}
        ${invite(t, 'Encouragez une équipe', set.moderation === 'auto' ? 'Scannez : votre message s’affiche ici' : 'Scannez : votre message s’affiche ici après relecture')}</div>`,
    });
  }
  if (set.poll !== false && pollPossible(t)) {
    const c = pollCounts(t);
    const champ = finalPodium(t, ctx.resolved)?.[0];
    const right = champ ? c.rows.find((r) => r.team === champ)?.pct || 0 : 0;
    out.push({
      title: champ ? 'Pronostics : verdict' : 'Pronostics',
      body: html`<div class="funtv">
        ${champ ? html`<p class="funtv-verdict"><b>${teamName(t, champ)}</b> l’emporte : ${c.total ? `${right} % des pronostics l’avaient vu venir` : 'personne n’avait parié'}</p>` : html`<p class="funtv-q">Qui va gagner le tournoi ?</p>`}
        ${c.total ? html`<ol class="funtv-bars">${c.rows.slice(0, 6).map((r, i) => html`<li class="${r.team === champ ? 'champ' : ''}" style="--i:${i}"><span class="fb-n">${teamName(t, r.team)}</span><span class="fb-bar"><i style="width:${Math.max(3, r.pct)}%;background:${colorOf(t, r.team)}"></i></span><span class="fb-p num">${r.pct} %</span></li>`)}</ol>
          <p class="funtv-total">${c.total} pronostic${c.total > 1 ? 's' : ''}</p>` : html`<p class="funtv-empty">Aucun pronostic pour l’instant.</p>`}
        ${c.closed || champ ? '' : invite(t, 'Donnez votre pronostic', 'Scannez, onglet Ambiance : un vote par téléphone')}</div>`,
    });
  }
  return out;
}
