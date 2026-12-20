// Incrustation du score pour un direct (OBS, Streamlabs… : « source navigateur » de 1920 × 1080).
// Fond transparent : seul le bandeau du score s'affiche par-dessus la vidéo. Aucune vidéo ne passe ici.
import { html, sides, phaseLabel, clubMark } from '../../ui.js';
import { scoringFor, matchResult, liveResult } from '../../engine.js';
import { overlayPath } from './common.js';
import { store } from '../../store.js';

export async function view(ctx) {
  const { t, resolved } = ctx;
  const cid = ctx.route.query.terrain;
  const court = t.courts.find((c) => c.id === cid);
  if (!court) {
    return {
      title: `${t.name} · incrustation`,
      html: html`<main class="wrap stack" style="max-width:720px;padding:2rem 1rem"><h1>Incrustation du score</h1>
        <p>Choisissez le terrain filmé, puis copiez son adresse dans votre logiciel de direct (OBS : Sources, « Navigateur », 1920 × 1080).</p>
        <ul class="stack" style="list-style:none;padding:0">${t.courts.map((c) => html`<li class="card row between"><b>${c.name}</b><a class="btn sm" href="${overlayPath(t, c.id)}">Ouvrir</a></li>`)}</ul></main>`,
    };
  }
  const ms = t.matches.filter((m) => m.courtId === court.id && m.status !== 'bye' && m.status !== 'cancelled' && !resolved?.[m.id]?.skip).sort((a, b) => a.slot - b.slot);
  const live = ms.find((m) => m.status === 'live');
  const lastDone = ms.filter((m) => m.status === 'done' && m.finishedAt).sort((a, b) => b.finishedAt.localeCompare(a.finishedAt))[0];
  // un match fini reste affiché 90 s (le temps de voir le résultat), puis le prochain s'annonce
  const fresh = lastDone && Date.now() - new Date(lastDone.finishedAt).getTime() < 90000;
  const next = ms.find((m) => m.status === 'scheduled');
  const m = live || (fresh ? lastDone : null);
  let body;
  if (m) {
    const s = sides(t, m, resolved);
    const sc = scoringFor(t, m);
    const sets = m.sets || [];
    const cur = sets.at(-1) || [0, 0];
    const r = live ? liveResult(sc, sets) : matchResult(m, sc);
    const multi = sc.mode === 'points' && sc.setsToWin > 1;
    const row = (name, sA, pts, win) => html`<div class="ovs-row ${win ? 'win' : ''}"><span class="ovs-name">${name}</span>${multi ? html`<span class="ovs-sets num">${sA}</span>` : ''}<span class="ovs-pts num">${pts}</span></div>`;
    body = html`<div class="ovs ${live ? 'is-live' : 'is-done'}" role="img" aria-label="${s.nameA} ${cur[0]}, ${s.nameB} ${cur[1]}">
      <div class="ovs-head">${clubMark(t)}<span>${t.name}</span><span class="ovs-tag">${live ? 'En direct' : 'Terminé'}</span></div>
      ${row(s.nameA, r.setsA, live || !multi ? cur[0] : r.setsA, !live && r.winner === 'A')}
      ${row(s.nameB, r.setsB, live || !multi ? cur[1] : r.setsB, !live && r.winner === 'B')}
      <div class="ovs-foot">${court.name} · ${phaseLabel(t, m)}</div></div>`;
  } else if (next) {
    const s = sides(t, next, resolved);
    body = html`<div class="ovs is-next"><div class="ovs-head">${clubMark(t)}<span>${t.name}</span><span class="ovs-tag">À suivre</span></div>
      <div class="ovs-vs"><b>${s.nameA}</b><span>contre</span><b>${s.nameB}</b></div><div class="ovs-foot">${court.name} · ${phaseLabel(t, next)}</div></div>`;
  } else body = '';
  return {
    title: `${court.name} · incrustation`,
    bodyClass: 'overlay',
    html: html`<div class="ovs-wrap ${ctx.route.query.pos === 'haut' ? 'top' : ''}">${body}</div>`,
    mount() {
      // un résultat affiché disparaît de lui-même : on redessine sans attendre de nouvelle donnée
      const h = !live && fresh ? setTimeout(() => ctx.repaint?.(), 90500 - (Date.now() - new Date(lastDone.finishedAt).getTime())) : null;
      this.cleanup = () => clearTimeout(h);
      if (store.mode === 'local') { const p = setInterval(() => ctx.rerender(), 3000); const c = this.cleanup; this.cleanup = () => { c(); clearInterval(p); }; }
    },
  };
}
