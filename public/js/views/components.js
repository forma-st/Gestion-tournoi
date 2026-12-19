import { elapsedOf } from '../time.js';
import { hornOnce, soundReady, soundBlocked, unlock, horn, useSound } from '../sound.js';
import { html, raw, sides, scoreText, matchTime, phaseLabel, teamName, sportOf, contrastInk, esc } from '../ui.js';
import { scoringFor, matchResult, liveResult, BYE, finalPodium, POOL_LETTERS, currentSlot, isFinalsSlot, SPORTS, rankingSuspense, earlyRanking, EARLY_RULES } from '../engine.js';
import { isMelee, meleeStandings } from '../formats/melee.js';
import { gameRulesFor, playedSports, ruleShort } from '../rules.js';
import { glyph, sportIcon } from '../icons.js';

export const STATUS = { scheduled: 'À venir', live: 'En cours', done: 'Terminé', bye: 'Exempt' };

/** Ligne de match (liste). opts: {me, admin, href} */
export function matchRow(ctx, m, opts = {}) {
  const { t, resolved } = ctx;
  const s = sides(t, m, resolved);
  const court = t.courts.find((c) => c.id === m.courtId);
  const sc = scoreText(t, m);
  const mine = opts.me && (s.a === opts.me || s.b === opts.me);
  const refMine = opts.me && s.referee === opts.me;
  const winA = m.status === 'done' && s.winner && s.winner === s.a;
  const winB = m.status === 'done' && s.winner && s.winner === s.b;
  const on = m.status === 'done' || m.status === 'live';
  const [pa = '0', pb = '0'] = (sc.main || '0-0').split('-');
  const res = mine && m.status === 'done' ? (s.winner === opts.me ? 'win' : s.winner ? 'loss' : '') : '';
  return html`<div class="mrow st-${m.status} ${m.status === 'live' ? 'live' : ''} ${mine || refMine ? 'mine' : ''}" data-mid="${m.id}">
    <div class="time">${court ? html`<span class="ccourt" style="--c:${court.color}">${court.name.replace(/^Terrain\s*/i, 'T')}</span>` : ''}<small>${matchTime(t, m)}</small></div>
    <div class="ta ${winA ? 'w' : winB ? 'l' : ''} ${s.tbdA ? 'tbd' : ''}"><span class="nm">${s.nameA}</span>${on ? html`<b class="ps" aria-hidden="true">${pa}</b>` : ''}</div>
    <div class="sc ${res} ${on ? '' : 'vs'}"><span class="scm">${on ? (sc.main || '0-0') : 'vs'}</span>${sc.detail ? html`<small>${sc.detail}</small>` : ''}</div>
    <div class="tb ${winB ? 'w' : winA ? 'l' : ''} ${s.tbdB ? 'tbd' : ''}"><span class="nm">${s.nameB}</span>${on ? html`<b class="ps" aria-hidden="true">${pb}</b>` : ''}</div>
    <div class="act">${opts.action ? opts.action(m, s) : ''}</div>
    <div class="meta">
      ${court ? html`<span class="pill cc" style="--c:${court.color}">${sportIcon(court)} ${sportOf(court).label}</span>` : ''}
      <span class="pill">${phaseLabel(t, m)}</span>
      ${m.status === 'live' ? html`<span class="pill live">En cours</span>` : m.status === 'scheduled' ? html`<span class="pill st-next">À venir</span>` : m.status === 'done' ? html`<span class="pill ${res || 'st-done'}">${res === 'win' ? 'Victoire' : res === 'loss' ? 'Défaite' : 'Terminé'}</span>` : m.status === 'cancelled' ? html`<span class="pill">Annulé : tournoi arrêté</span>` : ''}
      ${m.status === 'done' && t.scoreValidation && !m.validated ? html`<span class="pill warn">À valider</span>` : ''}
      ${m.queued ? html`<span class="pill warn">Envoi en attente</span>` : ''}
      ${s.referee ? html`<span class="pill ${refMine ? 'warn' : ''}">Arbitre : ${teamName(t, s.referee)}</span>` : ''}
    </div>
  </div>`;
}

/** Terrain vu du dessus avec le match en cours (ou le prochain). */
/**
 * Terrains à afficher : en phase finale, seulement ceux qui ont un match dans la rotation en cours ;
 * sinon, on masque les terrains qui n'ont plus aucun match à jouer.
 */
export function courtsInPlay(ctx) {
  const { t, resolved } = ctx;
  const courts = t.courts.filter((c) => c.active !== false);
  const cur = currentSlot(t);
  if (cur == null) return courts;
  const playing = (m) => m.status !== 'bye' && !resolved?.[m.id]?.skip;
  if (isFinalsSlot(t, cur)) {
    const used = new Set(t.matches.filter((m) => m.slot === cur && playing(m)).map((m) => m.courtId));
    const k = courts.filter((c) => used.has(c.id));
    if (k.length) return k;
  }
  const left = new Set(t.matches.filter((m) => playing(m) && (m.status === 'scheduled' || m.status === 'live')).map((m) => m.courtId));
  const k = courts.filter((c) => left.has(c.id));
  return k.length ? k : courts;
}

/**
 * Rotation affichée « en cours » : la plus ancienne qui a un match en direct ; sinon la prochaine à jouer.
 * Un match terminé reste affiché (score final) tant que sa rotation n'est pas finie : plus de mélange
 * entre le match qui se termine sur un terrain et le match suivant.
 */
export function focusSlot(t) {
  const live = t.matches.filter((m) => m.status === 'live' && m.slot != null).map((m) => m.slot);
  return live.length ? Math.min(...live) : currentSlot(t);
}

export function courtTile(ctx, court, { big = false, link = '', qr = '', slot = null } = {}) {
  const { t, resolved } = ctx;
  const ms = t.matches.filter((m) => m.courtId === court.id && m.status !== 'bye' && !resolved?.[m.id]?.skip).sort((a, b) => a.slot - b.slot);
  let live, next, done = null;
  if (slot != null) {
    const at = ms.find((m) => m.slot === slot);
    if (at?.status === 'live') live = at; else if (at?.status === 'done') done = at; else next = at;
  } else {
    live = ms.find((m) => m.status === 'live');
    next = ms.find((m) => m.status === 'scheduled' && m !== live);
  }
  const m = live || done || next;
  const sp = sportOf(court);
  const light = contrastInk(court.color);
  let inner, meta = '', rule = '';
  if (!m) inner = html`<div class="idle">${slot != null ? 'Pas de match sur ce terrain pour cette rotation' : 'Terrain libre'}</div>`;
  else {
    const s = sides(t, m, resolved);
    const sc = scoringFor(t, m);
    const sets = m.sets || [];
    const cur = sets.at(-1) || [0, 0];
    const r = live ? liveResult(sc, sets) : matchResult(m, sc);
    inner = html`<div class="halves">
      <div class="half ${done && r.winner === 'A' ? 'won' : ''}"><div class="tn">${s.nameA}</div>${live || done ? html`<div class="pts">${live ? cur[0] : sc.mode === 'points' && sc.setsToWin > 1 ? r.setsA : cur[0]}</div>` : ''}${(live || done) && sc.mode === 'points' && sc.setsToWin > 1 ? html`<div class="sets">${done ? 'sets' : `Sets ${r.setsA}`}</div>` : ''}</div>
      <div class="half ${done && r.winner === 'B' ? 'won' : ''}"><div class="tn">${s.nameB}</div>${live || done ? html`<div class="pts">${live ? cur[1] : sc.mode === 'points' && sc.setsToWin > 1 ? r.setsB : cur[1]}</div>` : ''}${(live || done) && sc.mode === 'points' && sc.setsToWin > 1 ? html`<div class="sets">${done ? 'sets' : `Sets ${r.setsB}`}</div>` : ''}</div>
    </div>
`;
    meta = done ? html`<span class="donebadge">✓ Terminé</span>` : html`${live ? (sc.mode === 'time' ? html`<span data-timer="${JSON.stringify(m.timer || null)}" data-dur="${sc.durationMin}">--:--</span>` : sc.setsToWin > 1 ? html`<span>Set ${sets.length || 1}</span>` : '') : ''}${s.referee ? html`<span>Arb. ${teamName(t, s.referee)}</span>` : ''}`;
    rule = ruleShort(sc, { bracket: m.phase === 'bracket' });
  }
  const state = !m ? '' : live ? 'live' : done ? 'done' : 'next';
  const tag = link ? 'a' : 'div';
  return html`${raw(`<${tag} ${link ? `href="${esc(link)}" style="text-decoration:none;--c:${esc(court.color)}"` : `style="--c:${esc(court.color)}"`} class="court ${light}${state ? ` is-${state}` : ''}" data-court="${esc(court.id)}"${m ? ` data-mid="${esc(m.id)}"` : ''}>`)}
    ${qr ? html`<div class="cqr">${qr}<small>Score en direct</small></div>` : ''}
    <div class="ch">${state === 'live' ? html`<span class="cstate live"><i aria-hidden="true"></i>En cours</span>` : state === 'next' ? html`<span class="cstate next">À venir · ${matchTime(t, m)}</span>` : ''}<span>${court.name} · ${sportIcon(court)} ${sp.label}</span><span class="spacer"></span><span class="cmeta">${meta}</span></div>
    ${inner}
    ${rule && !done ? html`<div class="crule">${rule}</div>` : ''}
  ${raw(`</${tag}>`)}`;
}

/** Petit repère « −3 » à côté des points quand une équipe a un handicap ou un bonus. */
export function hcap(t, r) {
  if (!r.handicap) return '';
  return html`<sup class="hcap ${r.handicap < 0 ? 'neg' : 'pos'}" title="${r.handicap < 0 ? 'Handicap' : 'Bonus'} : ${r.handicap > 0 ? '+' : ''}${r.handicap}${hcapWhy(t, r.team)}">${r.handicap > 0 ? '+' : '−'}${Math.abs(r.handicap)}</sup>`;
}
function hcapWhy(t, id) {
  const why = t.teams.find((x) => x.id === id)?.handicapReason;
  return why ? ` (${why})` : '';
}

/** Tableau de classement d'une poule. */
export function standingsTable(ctx, L, { me, compact = false, rows: given } = {}) {
  const { t, standings } = ctx;
  const rows = given || standings[L] || [];
  const q = given || t.format.type === 'levels' ? 0 : t.format.type === 'pools' ? t.format.qualifiers : t.format.finalsTop || 0;
  const time = t.courts.every((c) => (c.scoring || t.scoring).mode === 'time');
  return html`<div class="tscroll"><table class="t">
    <thead><tr><th>#</th><th>Équipe</th><th class="n" title="Points au classement">Pts</th><th class="n opt" title="Joués">J</th><th class="n vcol" title="Victoires">V</th>${time ? html`<th class="n opt" title="Nuls">N</th>` : ''}<th class="n opt" title="Défaites">D</th>
      ${compact ? '' : html`${time ? '' : html`<th class="n opt" title="Sets gagnés/perdus">Sets</th>`}<th class="n opt" title="${time ? 'Buts / points marqués et encaissés' : 'Points marqués et encaissés'}">${time ? 'Marqués' : 'Points'}</th><th class="n">Diff</th><th class="fcol" title="Cinq derniers matchs, du plus ancien au plus récent">Forme</th>`}</tr></thead>
    <tbody>${rows.map((r) => html`<tr class="${r.team === me ? 'me' : ''} ${r.rank <= q ? 'q' : ''}">
      <td class="num"><span class="rk ${r.rank <= 3 && r.played ? `rk${r.rank}` : ''}">${r.rank}</span></td><td class="teamname">${teamName(t, r.team)}</td><td class="n num" style="font-size:1.15rem">${r.rankPts}${hcap(t, r)}</td><td class="n opt">${r.played}</td><td class="n vcol">${r.won}</td>${time ? html`<td class="n opt">${r.drawn}</td>` : ''}<td class="n opt">${r.lost}</td>
      ${compact ? '' : html`${time ? '' : html`<td class="n opt">${r.setsFor}/${r.setsAgainst}</td>`}<td class="n opt">${r.ptsFor}/${r.ptsAgainst}</td><td class="n num">${r.ptsFor > r.ptsAgainst ? '+' : r.ptsFor < r.ptsAgainst ? '−' : ''}${Math.abs(r.ptsFor - r.ptsAgainst)}</td>
      <td class="fcol"><span class="form">${r.form.slice(-5).map((f) => html`<i class="${f === 'V' ? 'v' : f === 'D' ? 'd' : 'n'}" title="${f === 'V' ? 'Victoire' : f === 'D' ? 'Défaite' : 'Nul'}"></i>`)}<span class="sr">${r.form.slice(-5).map((f) => (f === 'V' ? 'victoire' : f === 'D' ? 'défaite' : 'nul')).join(', ')}</span></span></td>`}</tr>`)}</tbody>
  </table></div>
  ${rows.some((r) => r.handicap) ? html`<p class="hint" style="margin:.4rem 0 0">${rows.filter((r) => r.handicap).map((r) => `${teamName(t, r.team)} : ${r.handicap > 0 ? '+' : '−'}${Math.abs(r.handicap)} pt${Math.abs(r.handicap) > 1 ? 's' : ''} de ${r.handicap < 0 ? 'handicap' : 'bonus'}${hcapWhy(t, r.team)}`).join(' · ')}. Déjà compté dans Pts.</p>` : ''}
  ${q ? html`<p class="hint" style="margin:.4rem 0 0">Le liseré vert marque les qualifiés pour la phase finale.</p>` : ''}`;
}

/** Arbre d'un tableau (principal, consolante, double élimination). */
export function bracketView(ctx, bracketId, { me } = {}) {
  const { t } = ctx;
  const ms = t.matches.filter((m) => m.phase === 'bracket' && m.bracketId === bracketId);
  if (!ms.length) return '';
  const groups = [['W', 'Tableau principal'], ['C', ''], ['S', ''], ['L', 'Tableau de repêchage'], ['GF', 'Grande finale']];
  return html`${groups.map(([side, title]) => {
    const list = ms.filter((m) => m.side === side);
    if (!list.length) return '';
    const rounds = [...new Set(list.map((m) => m.round))].sort((a, b) => a - b);
    const hasL = ms.some((m) => m.side === 'L');
    return html`${hasL || side === 'GF' ? html`<h3 style="margin-top:1rem">${title}</h3>` : ''}
    <div class="bracket">${rounds.map((r) => {
      const col = list.filter((m) => m.round === r).sort((a, b) => a.index - b.index);
      return html`<div class="bcol"><h4>${col.find((m) => !m.id.endsWith('3P'))?.label || col[0].label}</h4>${col.map((m) => bm(ctx, m, me))}</div>`;
    })}</div>`;
  })}`;
}

function bm(ctx, m, me) {
  const { t, resolved } = ctx;
  const s = sides(t, m, resolved);
  if (m.status === 'bye') {
    const who = s.a && s.a !== BYE ? s.nameA : s.b && s.b !== BYE ? s.nameB : null;
    return html`<div class="bm" style="opacity:.55"><div class="bh"><span>${m.label}</span><span>Exempt</span></div><div class="bt ${who ? 'w' : 'tbd'}"><span>${who || (s.tbdA ? s.nameA : s.nameB)}</span><span>${who ? 'qualifié' : 'passe directement'}</span></div></div>`;
  }
  if (resolved[m.id]?.skip) return '';
  const r = s.result;
  const sc = scoringFor(t, m);
  const one = sc.mode === 'time' || sc.setsToWin === 1;
  const cur = (m.sets || []).at(-1);
  const valA = m.status === 'done' ? (one ? cur?.[0] : r?.setsA) : m.status === 'live' ? cur?.[0] ?? 0 : '';
  const valB = m.status === 'done' ? (one ? cur?.[1] : r?.setsB) : m.status === 'live' ? cur?.[1] ?? 0 : '';
  const court = t.courts.find((c) => c.id === m.courtId);
  return html`<div class="bm ${m.status === 'live' ? 'live' : ''}">
    <div class="bh"><span>${m.id.endsWith('3P') ? 'Petite finale' : ''}${court ? ` ${court.name}` : ''}</span><span>${m.slot != null ? matchTime(t, m) : ''}</span></div>
    <div class="bt ${s.winner && s.winner === s.a ? 'w' : ''} ${s.tbdA ? 'tbd' : ''}" ${s.a && s.a === me ? raw('style="background:var(--win-bg)"') : ''}><span>${s.nameA}</span><span class="s">${valA ?? ''}</span></div>
    <div class="bt ${s.winner && s.winner === s.b ? 'w' : ''} ${s.tbdB ? 'tbd' : ''}" ${s.b && s.b === me ? raw('style="background:var(--win-bg)"') : ''}><span>${s.nameB}</span><span class="s">${valB ?? ''}</span></div>
  </div>`;
}

export function podiumView(ctx) {
  const p = finalPodium(ctx.t, ctx.resolved);
  if (!p.length) return '';
  return html`<div class="card dark" style="background:var(--night);color:#fff">
    <h3 style="color:var(--ball)">Podium</h3>
    <div class="grid3">${p.map((id, i) => html`<div><span class="medal m${i + 1}">${i + 1}</span><div class="num" style="font-size:1.6rem">${teamName(ctx.t, id)}</div></div>`)}</div>
  </div>`;
}

/** Classement final d'un tournoi arrêté avant la fin (« Terminer maintenant »), avec ses critères. */
export function earlyRankingView(ctx, me) {
  const { t } = ctx;
  const rows = earlyRanking(t);
  const avg = (v) => (Math.round(v * 100) / 100).toLocaleString('fr-FR');
  return html`<div class="card early"><h3 style="margin:0">Classement final</h3>
    <p class="hint" style="margin:.2rem 0 .6rem">Le tournoi s’est arrêté avant la fin${t.endedEarly.cancelled ? ` (${t.endedEarly.cancelled} match${t.endedEarly.cancelled > 1 ? 's' : ''} annulé${t.endedEarly.cancelled > 1 ? 's' : ''})` : ''}. Chaque équipe est classée sur les matchs qu’elle a joués.</p>
    <div class="tscroll"><table class="t"><thead><tr><th>#</th><th>Équipe</th><th class="n" title="Points au classement par match joué">Pts/match</th><th class="n opt" title="Joués">J</th><th class="n" title="Victoires">V</th><th class="n opt" title="Sets gagnés/perdus">Sets</th><th class="n opt" title="Points marqués et encaissés">Points</th></tr></thead>
    <tbody>${rows.map((r) => html`<tr class="${r.team === me ? 'me' : ''}"><td class="num"><span class="rk ${r.rank <= 3 && r.played ? `rk${r.rank}` : ''}">${r.rank}</span></td><td class="teamname">${teamName(t, r.team)}</td><td class="n num">${r.played ? avg(r.avgPts) : '–'}</td><td class="n opt">${r.played}</td><td class="n">${r.won}</td><td class="n opt">${r.setsFor}/${r.setsAgainst}</td><td class="n opt">${r.ptsFor}/${r.ptsAgainst}</td></tr>`)}</tbody></table></div>
    <details style="margin-top:.5rem"><summary class="small">Comment ce classement est calculé</summary><ol class="small" style="margin:.4rem 0 0;padding-left:1.4rem">${EARLY_RULES.map((x) => html`<li>${x}</li>`)}</ol></details>
  </div>`;
}

/** Mêlée : podium et classement individuel (à la moyenne par match joué). */
export function meleeRankingView(ctx, me = null) {
  const { t } = ctx;
  const rows = meleeStandings(t);
  if (!rows.length) return html`<div class="card"><p class="muted" style="margin:0">Le classement des joueurs s’affiche dès le tirage de la mêlée.</p></div>`;
  const over = t.matches.length && t.matches.every((m) => m.status === 'done' || m.status === 'cancelled' || m.status === 'bye') && rows.some((r) => r.played);
  const avg = (v) => (Math.round(v * 100) / 100).toLocaleString('fr-FR');
  return html`${over ? html`<div class="card dark" style="background:var(--night);color:#fff"><h3 style="color:var(--ball)">Podium</h3>
    <div class="grid3">${rows.slice(0, 3).map((r, i) => html`<div><span class="medal m${i + 1}">${i + 1}</span><div class="num" style="font-size:1.6rem">${r.name}</div></div>`)}</div></div>` : ''}
    <div class="card"><h3 style="margin:0">Classement des joueurs</h3>
    <p class="hint" style="margin:.2rem 0 .6rem">Chaque joueur marque les points de son équipe à chaque match. Classement à la moyenne par match joué : se reposer ne pénalise pas.</p>
    <div class="tscroll"><table class="t"><thead><tr><th>#</th><th>Joueur</th><th class="n" title="Points au classement par match joué">Pts/match</th><th class="n opt" title="Joués">J</th><th class="n" title="Victoires">V</th><th class="n opt" title="Points marqués et encaissés">Points</th><th class="n">Diff</th><th class="fcol" title="Cinq derniers matchs">Forme</th></tr></thead>
    <tbody>${rows.map((r) => html`<tr class="${r.player === me ? 'me' : ''}"><td class="num"><span class="rk ${r.rank <= 3 && r.played ? `rk${r.rank}` : ''}">${r.rank}</span></td><td class="teamname">${r.name}</td><td class="n num" style="font-size:1.1rem">${r.played ? avg(r.avg) : '–'}</td><td class="n opt">${r.played}</td><td class="n">${r.won}</td><td class="n opt">${r.ptsFor}/${r.ptsAgainst}</td><td class="n num">${r.diff > 0 ? '+' : r.diff < 0 ? '−' : ''}${Math.abs(r.diff)}</td>
      <td class="fcol"><span class="form">${r.form.map((f) => html`<i class="${f === 'V' ? 'v' : f === 'D' ? 'd' : 'n'}"></i>`)}</span></td></tr>`)}</tbody></table></div></div>`;
}

/** Classement caché pendant les dernières rotations (suspense jusqu'à l'annonce). */
export const secretCard = () => html`<div class="card secretcard"><div class="secret-ic" aria-hidden="true">?</div><div><h3 style="margin:0">Le classement est secret</h3><p class="muted" style="margin:.2rem 0 0">Il sera dévoilé à l’annonce des résultats. Tout se joue maintenant !</p></div></div>`;

/** Le portail des joueurs cache-t-il le classement ? (option « aussi sur le portail ») */
export const portalSecret = (t) => !!t.suspense?.portal && rankingSuspense(t).hidden;

/** Toutes les vues de classement : poules + tableaux. */
export function rankingsView(ctx, { me, secret = false, player = null } = {}) {
  const { t } = ctx;
  if (isMelee(t)) return html`<div class="stack">${secret ? secretCard() : meleeRankingView(ctx, player)}</div>`;
  const pools = Object.keys(t.pools || {});
  const brackets = [...new Set(t.matches.filter((m) => m.phase === 'bracket').map((m) => m.bracketId))];
  return html`<div class="stack">
    ${secret ? secretCard() : podiumView(ctx)}
    ${!secret && t.endedEarly ? earlyRankingView(ctx, me) : ''}
    ${secret ? '' : t.format.type === 'levels' ? levelsView(ctx, me) : pools.map((L) => html`<div class="card"><h3>${t.format.type === 'roundrobin' || t.format.type === 'swiss' ? 'Classement général' : `Poule ${L}`}</h3>${standingsTable(ctx, L, { me })}</div>`)}
    ${!secret && t.format.type === 'roundrobin' && t.courts.length > 1 ? perSportView(ctx, me) : ''}
    ${brackets.filter((b) => b !== 'place' && (!t.endedEarly || t.matches.some((m) => m.bracketId === b && m.status === 'done'))).map((b) => html`<div class="card"><h3>${t.matches.find((m) => m.bracketId === b)?.bracketName}</h3>${bracketView(ctx, b, { me })}</div>`)}
  </div>`;
}

/** Format par niveaux : brassage, poules de niveau, matchs de classement, classement final. */
function levelsView(ctx, me) {
  const { t, standings2 = {}, members2 = {}, places } = ctx;
  const final = (places || []).filter(Boolean).length;
  const placeMs = t.matches.filter((m) => m.bracketId === 'place').sort((a, b) => a.place - b.place);
  return html`
    ${final ? html`<div class="card"><h3>Classement final</h3><ol style="margin:0;padding-left:1.6rem;columns:2 220px">${(places || []).map((id) => html`<li ${id === me ? raw('style="font-weight:700"') : ''}>${id ? teamName(t, id) : '…'}</li>`)}</ol></div>` : ''}
    ${placeMs.length ? html`<div class="card"><h3>Matchs de classement</h3>${placeMs.map((m) => matchRow(ctx, m, { me }))}</div>` : ''}
    ${Object.keys(t.pools2 || {}).length ? html`<div class="card"><h3>Phase 2 · poules de niveau</h3><p class="hint">Formées automatiquement à la fin du brassage : les meilleurs ensemble, puis les suivants… Chaque paire de poules se retrouve ensuite pour les matchs de classement.</p>
      <div class="grid2" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr))">${Object.keys(t.pools2).map((P) => html`<div><b>Poule ${P.slice(1)}</b>${standings2[P] ? standingsTable(ctx, P, { me, compact: true, rows: standings2[P] }) : html`<p class="muted small">${(members2[P] || []).some(Boolean) ? (members2[P] || []).map((id) => (id ? teamName(t, id) : '?')).join(', ') : 'En attente de la fin du brassage'}</p>`}</div>`)}</div></div>` : ''}
    <div class="card"><h3>Phase 1 · brassage</h3><div class="grid2" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr))">${Object.keys(t.pools || {}).map((L) => html`<div><b>Poule ${L}</b>${standingsTable(ctx, L, { me, compact: true })}</div>`)}</div></div>`;
}

/** Classement par sport (multisport) : utile pour les prix « meilleure équipe de foot »… */
function perSportView(ctx, me) {
  const { t } = ctx;
  const done = t.matches.filter((m) => m.phase === 'pool' && m.status === 'done');
  if (!done.length) return '';
  return html`<div class="card"><h3>Par sport</h3><div class="grid3">${t.courts.map((c) => {
    const pts = {};
    for (const m of done.filter((x) => x.courtId === c.id)) {
      const r = matchResult(m, scoringFor(t, m));
      for (const [id, side] of [[m.teamA, 'A'], [m.teamB, 'B']]) {
        pts[id] ??= { p: 0, diff: 0 };
        pts[id].p += r.winner === side ? 3 : r.winner === 'D' ? 1 : 0;
        pts[id].diff += side === 'A' ? r.ptsA - r.ptsB : r.ptsB - r.ptsA;
      }
    }
    const rows = Object.entries(pts).sort((a, b) => b[1].p - a[1].p || b[1].diff - a[1].diff).slice(0, 3);
    return html`<div><span class="pill cc" style="--c:${c.color}">${sportIcon(c)} ${sportOf(c).label}</span>
      <ol style="margin:.5rem 0 0;padding-left:1.2rem">${rows.map(([id, v]) => html`<li ${id === me ? raw('style="font-weight:700"') : ''}>${teamName(t, id)} <span class="muted small">${v.p} pts</span></li>`)}</ol></div>`;
  })}</div></div>`;
}

/** Démarre les chronos affichés (data-timer) ; renvoie la fonction d'arrêt. */
export function startTimers(root) {
  const tick = () => {
    for (const el of root.querySelectorAll('[data-timer]')) {
      let tm = null; try { tm = JSON.parse(el.dataset.timer); } catch { /* */ }
      const dur = (+el.dataset.dur || 0) * 60000;
      const elapsed = elapsedOf(tm);
      const left = Math.max(0, dur - elapsed);
      el.textContent = tm ? `${fmtClock(left)}${tm.running ? '' : ' (pause)'}` : 'Chrono non lancé';
    }
  };
  tick();
  const h = setInterval(tick, 1000);
  return () => clearInterval(h);
}
export const fmtClock = (ms) => { const s = Math.ceil(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

export { POOL_LETTERS };

/** Trompe de stade à la fin du temps de la rotation en cours (grand écran, administration). Renvoie l'arrêt. */
export function watchHorn(t) {
  useSound(t.sound?.data); // son choisi pour ce tournoi, sinon la trompe par défaut
  const check = () => {
    const live = t.matches.filter((m) => m.status === 'live' && m.timer?.running);
    // Lancement d'une rotation : chrono tout juste parti de zéro → même son qu'à la fin du temps (une fois par rotation).
    const fresh = live.find((m) => !m.timer.elapsed && elapsedOf(m.timer) < 20000);
    if (fresh) hornOnce(`${t.id}:start:${fresh.slot}:${fresh.timer.since}`);
    for (const m of live) {
      const dur = (scoringFor(t, m).durationMin || 0) * 60000;
      // fin du temps : dans les 30 s qui suivent (pas de trompe en retard si le son revient bien plus tard)
      const over = elapsedOf(m.timer) - dur;
      if (dur && over >= 0 && over < 30000) { hornOnce(`${t.id}:${m.slot}:${m.timer.since}`); break; }
    }
  };
  check();
  const h = setInterval(check, 500);
  return () => clearInterval(h);
}

/** Bouton d'activation du son (obligatoire avant toute lecture dans les navigateurs). */
export const soundButton = (cls = '') => html`<button class="btn ghost sm ${cls} ${soundBlocked() ? 'sound-blocked' : ''}" data-act="sound" title="La trompe de stade retentit au lancement et à la fin du temps de chaque rotation">${soundLabel()}</button>`;
const soundLabel = () => (soundReady() ? 'Son activé' : soundBlocked() ? 'Touchez pour remettre le son' : 'Activer le son');
/** Après un rechargement, le navigateur coupe le son : le premier geste n'importe où sur la page le réactive. */
export function rearmSoundOnGesture() {
  const go = async () => {
    if (!soundBlocked()) return;
    if (await unlock()) for (const b of document.querySelectorAll('[data-act=sound]')) { b.textContent = soundLabel(); b.classList.remove('sound-blocked'); }
  };
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) document.addEventListener(ev, go, { capture: true, passive: true });
}

/** Gestion des clics sur le bouton son : active, puis fait entendre la corne pour vérifier le volume. */
export async function onSoundClick(e, rerender) {
  const b = e.target.closest('[data-act=sound]');
  if (!b) return false;
  if (await unlock()) { horn(); b.textContent = 'Son activé'; b.classList.remove('sound-blocked'); } else b.textContent = 'Son indisponible';
  return true;
}

/** Bandeau des règles de score choisies (une ligne par règle différente, et les phases finales si elles changent). */
export function rulesStrip(t, { cls = '' } = {}) {
  const courts = t.courts.filter((c) => c.active !== false);
  const groups = new Map();
  for (const c of courts) {
    const txt = ruleShort(scoringFor(t, { courtId: c.id }));
    if (!groups.has(txt)) groups.set(txt, []);
    groups.get(txt).push(c);
  }
  const hasFinals = t.matches.some((m) => m.phase === 'bracket') && t.finalsScoring;
  const multi = groups.size > 1;
  return html`<div class="rulestrip ${cls}" aria-label="Règles de score">${glyph('clipboard')}
    ${[...groups].map(([txt, cs]) => html`<span class="rs-item">${multi ? html`<b>${[...new Set(cs.map((c) => sportOf(c).label))].join(', ')}</b> ` : ''}${txt}</span>`)}
    ${hasFinals ? html`<span class="rs-item"><b>Phases finales</b> ${ruleShort(scoringFor(t, { courtId: courts[0]?.id, phase: 'bracket' }), { bracket: true })}</span>` : ''}</div>`;
}

/** Rappel des règles du jeu d'un sport (feuille de match, portail). */
export function gameRulesBox(t, sport, { open = false, title } = {}) {
  const r = gameRulesFor(t, sport);
  const sp = SPORTS[sport] || SPORTS.autre;
  return html`<details class="gamerules" ${open ? raw('open') : ''}><summary><span>${glyph('book')} ${title || html`Règles du jeu · ${sportIcon(sport)} ${sp.label}`}</span><span class="muted small">${r.label}</span></summary>
    <ul>${r.lines.map((l) => html`<li>${l}</li>`)}</ul>${r.score ? html`<p class="gr-score"><b>Au score :</b> ${r.score}</p>` : ''}</details>`;
}
