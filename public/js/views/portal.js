import { store } from '../store.js';
import { activeSponsors, sponsorBadge, clubMark, html, raw, toast, modal, fmtDate, euros, plural, sides, matchTime, teamName, sportOf, icon, scoreText } from '../ui.js';
import { BYE, slotTime, slotTitle } from '../engine.js';
import { isMelee, meleeScheduleOf } from '../formats/melee.js';
import { matchRow, rankingsView, startTimers, standingsTable, gameRulesBox, portalSecret, secretCard, rulesStrip } from './components.js';
import { playedSports } from '../rules.js';
import { charityCard, charityShown, declareDonation } from './charity.js';
import { tournamentRules, appSteps } from '../rules.js';
import { sportIcon, ruleIcon } from '../icons.js';
import { moduleOn } from '../modules/index.js';
import { okLiveUrl as okLive } from '../modules/diffusion/common.js';

const TABS = [['matchs', 'Matchs', 'list'], ['soiree', 'Ma soirée', 'star'], ['classement', 'Classement', 'trophy'], ['ambiance', 'Ambiance', 'chat'], ['infos', 'Infos', 'info'], ['buvette', 'Buvette', 'cup']];

export async function view(ctx) {
  const { t } = ctx;
  const tabs = TABS.filter(([k]) => (k !== 'buvette' || moduleOn(t, 'buvette')) && (k !== 'ambiance' || moduleOn(t, 'fun')) && (k !== 'soiree' || moduleOn(t, 'soiree')));
  const tab = tabs.some(([k]) => k === ctx.route.params[1]) ? ctx.route.params[1] : 'matchs';
  const role = store.role(t.id); // {role:'team'|'volunteer'|'fan', teamId, pin}
  const me = role?.teamId || null;
  const fun = tab === 'ambiance' ? await import('../modules/fun/portal.js') : null;
  const night = tab === 'soiree' ? await import('../modules/soiree/portal.js') : null;
  const notif = moduleOn(t, 'notif') && (tab === 'soiree' || tab === 'matchs') ? await import('../modules/notif/client.js') : null;
  const rf = tab === 'infos' && moduleOn(t, 'partners') && t.fun?.raffle ? await import('../modules/raffle/portal.js') : null;
  const body = tab === 'classement' ? rankingsView(ctx, { me, secret: portalSecret(ctx.t), player: role?.playerId || null }) : tab === 'infos' ? infos(ctx, role, rf) : tab === 'buvette' ? buvette(ctx) : fun ? fun.view(ctx, role) : night ? night.view(ctx, role, notif) : html`${notif && (role?.teamId || role?.playerId) && !notif.subscribed(t) ? notif.card(t, role) : ''}${matches(ctx, role)}`;
  return {
    title: t.name,
    html: html`<div class="portal">
      <header class="phead">
        <div class="row between"><a href="#/t/${t.id}" class="ptitle" style="color:#fff;text-decoration:none">${t.clubLogo ? clubMark(t) : ''}<h1>${t.name}</h1></a></div>
        <div class="meta">${fmtDate(t.date, { weekday: 'long', day: 'numeric', month: 'long' })}${t.venue ? ` · ${t.venue}` : ''}</div>
        <div class="whoami">
          ${role ? html`<span class="pill">${role.role === 'volunteer' ? 'Bénévole' : role.role === 'team' ? teamName(t, role.teamId) : (role.playerId ? `Je suis ${(t.players || []).find((p) => p.id === role.playerId)?.name || '?'}` : `Je suis ${teamName(t, role.teamId)}`)}</span><button class="linkbtn" style="color:#fff" data-act="logout">Changer</button>`
          : html`<button class="btn ball sm" data-act="${isMelee(t) ? 'pick-player' : 'pick-team'}">${isMelee(t) ? 'Je suis un joueur' : 'Je suis une équipe'}</button><button class="btn ghost sm" style="color:#fff;border-color:rgba(255,255,255,.4)" data-act="pin">J’ai un code</button>`}
          ${moduleOn(t, 'diffusion') && okLive(t.modules?.diffusion?.liveUrl) ? html`<a class="btn ghost sm" style="color:#fff;border-color:rgba(255,255,255,.4)" href="${t.modules.diffusion.liveUrl}" target="_blank" rel="noopener"><span class="live-dot" aria-hidden="true"></span>Regarder le direct</a>` : ''}
          ${moduleOn(t, 'photos') ? html`<a class="btn ghost sm" style="color:#fff;border-color:rgba(255,255,255,.4)" href="#/photos/${t.id}">Partage ta photo</a>` : ''}
        </div>
      </header>
      ${t.archived ? html`<p class="pill" style="margin:12px 16px 0">Tournoi terminé : résultats archivés</p>` : ''}
      <main class="pbody">${body}</main>
      <nav class="bottomnav" aria-label="Portail">${tabs.map(([k, l, ic]) => html`<a href="#/t/${t.id}/${k}" class="${k === tab ? 'on' : ''}" ${k === tab ? raw('aria-current="page"') : ''}>${icon(ic)}${l}</a>`)}</nav>
    </div>`,
    // pendant la saisie d'un message (ou d'un numéro de ticket), un point marqué ne redessine pas la page
    keep: () => !!document.activeElement?.closest?.('form[data-form=fun-cheer], form[data-form=rf-check], form[data-form=msg]') || !!document.querySelector('form[data-form=fun-cheer] textarea')?.value,
    mount(root) {
      const stop = startTimers(root);
      this.cleanup = stop;
      fun?.mount(root);
      notifyIfSoon(ctx, me);
      // l'aide reste comme le joueur l'a laissée, même quand la page se met à jour (à chaque point)
      root.querySelector('details[data-help]')?.addEventListener('toggle', (e) => { try { sessionStorage.setItem('rot:helpopen', e.target.open ? '1' : '0'); } catch { /* */ } });
      root.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        if (fun && act.startsWith('fun-') && await fun.onClick(ctx, b)) return;
        if (night && act === 'night-share' && await night.onClick(ctx, b)) return;
        if (notif && act.startsWith('notif-') && await notif.onClick(ctx, b, role)) return;
        if (act === 'logout') { store.setRole(t.id, null); ctx.rerender(); }
        if (act === 'help-ok') { try { localStorage.setItem(`rot:help:${t.id}`, '1'); } catch { /* */ } b.closest('[data-help]')?.remove(); }
        if (act === 'filter') { sessionStorage.setItem('rot:pf', b.dataset.f); ctx.rerender(); }
        if (act === 'pick-team') {
          const r = await modal({ title: 'Quelle est votre équipe ?', body: html`<label class="f">Équipe<select name="team" required><option value="">Choisir…</option>${t.teams.filter((x) => x.status === 'confirmed').sort((a, b) => a.name.localeCompare(b.name)).map((x) => html`<option value="${x.id}">${x.name}</option>`)}</select></label><p class="hint" style="margin:0">Vous verrez votre poule et vos matchs en premier${t.openScoring ? ', et vous pourrez tenir le score en direct' : '. Pour saisir les scores, utilisez le code PIN de l’équipe'}.</p>`, ok: 'Suivre cette équipe' });
          if (r?.team) { store.setRole(t.id, { role: 'fan', teamId: r.team }); ctx.rerender(); askNotif(); }
        }
        if (act === 'pick-player') {
          const ps = (t.players || []).filter((p) => Object.values(t.melee?.teams || {}).some((ids) => ids.includes(p.id))).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
          const r = await modal({ title: 'Qui êtes-vous ?', body: html`<label class="f">Votre nom<select name="player" required><option value="">Choisir…</option>${ps.map((p) => html`<option value="${p.id}">${p.name}</option>`)}</select></label>${ps.length ? '' : html`<p class="hint">Les équipes ne sont pas encore tirées : revenez au début du tournoi.</p>`}`, ok: 'Voir mes matchs' });
          if (r?.player) { store.setRole(t.id, { role: 'fan', playerId: r.player }); sessionStorage.removeItem('rot:pf'); ctx.rerender(); askNotif(); }
        }
        if (act === 'pin') {
          const r = await modal({ title: 'Connexion', body: html`<label class="f">Code PIN de l’équipe ou code bénévole<input type="text" name="pin" inputmode="numeric" pattern="[0-9]*" maxlength="8" required autofocus></label><p class="hint" style="margin:0">Le code vous a été remis par l’organisation (à l’inscription ou à l’accueil).</p>`, ok: 'Se connecter' });
          if (!r) return;
          try { const role = await store.pinLogin(t.id, r.pin.trim()); store.setRole(t.id, role); toast(role.role === 'volunteer' ? 'Connecté en bénévole' : `Bienvenue ${role.name || ''}`, 'ok'); ctx.rerender(); askNotif(); } catch (err) { toast(err.message, 'err'); }
        }
        if (act === 'declare-don') declareDonation(t);
        if (act === 'score') location.hash = `#/match/${t.id}/${b.closest('[data-mid]').dataset.mid}`;
      });
      root.addEventListener('submit', async (e) => {
        if (e.target.dataset.form === 'fun-cheer' && fun) { e.preventDefault(); return fun.onSubmit(ctx, e.target); }
        if (e.target.dataset.form === 'rf-check' && rf) { e.preventDefault(); return rf.check(t, e.target); }
        if (e.target.dataset.form !== 'msg') return;
        e.preventDefault();
        const text = e.target.text.value.trim();
        if (!text) return;
        try { await store.message(t.id, me ? teamName(t, me) : 'Spectateur', text); e.target.reset(); toast('Message envoyé à l’organisation', 'ok'); } catch (err) { toast(err.message, 'err'); }
      });
    },
  };
}

function askNotif() {
  if ('Notification' in self && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
}

/** Nombre de matchs restant à jouer sur le terrain avant celui-ci. */
function before(t, m) {
  return t.matches.filter((x) => x.courtId === m.courtId && x.slot < m.slot && (x.status === 'scheduled' || x.status === 'live')).length;
}

function nextFor(ctx, me) {
  const { t, resolved } = ctx;
  const refOf = (m) => sides(t, m, resolved).referee;
  const mine = t.matches.filter((m) => m.status === 'scheduled' || m.status === 'live').filter((m) => { const s = sides(t, m, resolved); return s.a === me || s.b === me || s.referee === me; }).sort((a, b) => a.slot - b.slot);
  return { play: mine.find((m) => refOf(m) !== me), ref: mine.find((m) => refOf(m) === me) };
}

function matches(ctx, role) {
  const { t, resolved } = ctx;
  const me = role?.teamId;
  const canScore = t.openScoring === true || (role && (role.role === 'volunteer' || role.role === 'team'));
  // Pendant le tournoi, un spectateur arrive directement sur les matchs en cours (pas sur ceux déjà joués)
  const f = sessionStorage.getItem('rot:pf') || (me ? 'mine' : t.matches.some((m) => m.status === 'live') ? 'live' : 'all');
  let seen = false; try { seen = !!localStorage.getItem(`rot:help:${t.id}`); } catch { /* */ }
  // Aide repliée : sur un téléphone, les matchs restent visibles dès l'ouverture ; dépliée seulement avant le début
  let pref = null; try { pref = sessionStorage.getItem('rot:helpopen'); } catch { /* */ }
  const started = pref ? pref === '0' : t.matches.some((m) => m.status !== 'scheduled');
  const help = !seen ? html`<details class="card helpbox" data-help ${started ? '' : raw('open')}><summary><b>Première fois ? Le portail en 3 gestes</b><span class="chev" aria-hidden="true">▸</span></summary>
    <ol class="steps-list">${appSteps(t).slice(1).map((s) => html`<li><b>${s.title}</b>${s.text}</li>`)}</ol><div class="row between"><a class="small" href="#/t/${t.id}/infos">Voir les règles du tournoi</a><button class="linkbtn small" data-act="help-ok">J’ai compris, ne plus afficher</button></div></details>` : '';
  if (!t.matches.length) return html`${help}<div class="empty"><p><b>Le planning arrive bientôt.</b></p><p>Les matchs s’afficheront ici dès que l’organisation l’aura publié.</p></div>`;
  if (isMelee(t)) return meleeMatches(ctx, role, help);
  const { play, ref } = me ? nextFor(ctx, me) : {};
  const card = (m, isRef) => {
    const s = sides(t, m, resolved);
    const c = t.courts.find((x) => x.id === m.courtId);
    const n = before(t, m);
    const opp = s.a === me ? s.nameB : s.nameA;
    return html`<div class="mycard ${isRef ? 'ref' : ''}" style="--c:${c?.color}" data-mid="${m.id}">
      <span class="muted small">${isRef ? 'À arbitrer' : m.status === 'live' ? 'En cours' : 'Votre prochain match'} · ${matchTime(t, m)} · ${c?.name} ${sportIcon(c)}</span>
      <div class="who">${isRef ? `${s.nameA} – ${s.nameB}` : `contre ${opp}`}</div>
      <div class="countdown">${m.status === 'live' ? 'C’est parti !' : n === 0 ? 'C’est à vous : rendez-vous sur le terrain' : `${plural(n, 'match')} avant le vôtre sur ce terrain`}</div>
      ${canScore ? html`<div><button class="btn ${isRef || m.status === 'live' ? 'ball' : ''}" data-act="score" style="min-height:50px">${m.status === 'live' ? 'Score en direct' : isRef ? 'Arbitrer : tenir le score' : 'Tenir le score de ce match'}</button></div>` : ''}
    </div>`;
  };
  const filt = (m) => {
    if (m.status === 'bye') return false;
    if (f === 'mine') { const s = sides(t, m, resolved); return s.a === me || s.b === me || s.referee === me; }
    if (f === 'live') return m.status === 'live';
    if (f === 'next') return m.status === 'scheduled';
    if (f === 'done') return m.status === 'done';
    return true;
  };
  const list = t.matches.filter(filt).sort((a, b) => a.slot - b.slot || t.courts.findIndex((c) => c.id === a.courtId) - t.courts.findIndex((c) => c.id === b.courtId));
  const ongoing = t.matches.some((m) => m.status === 'live' || m.status === 'scheduled');
  const bySlot = {};
  for (const m of list) (bySlot[m.slot] ??= []).push(m);
  const action = canScore ? (m, s) => (s.a && s.b && s.a !== BYE && s.b !== BYE && m.status !== 'done' && m.status !== 'cancelled' && (t.openScoring || role?.role === 'volunteer' || [s.a, s.b, s.referee].includes(me)) ? html`<button class="btn ${m.status === 'live' ? 'ball' : ''} sm" data-act="score" aria-label="Score : ${s.nameA} contre ${s.nameB}">${m.status === 'live' ? 'Score en direct' : 'Score'}</button>` : '') : null;
  return html`
    ${help}
    ${me ? html`<div class="stack" style="margin-bottom:1rem">${play ? card(play, false) : html`<div class="mycard"><b>Plus de match prévu pour l’instant.</b><span class="muted">Consultez le classement ou le tableau final.</span></div>`}${ref ? card(ref, true) : ''}${myPool(ctx, me)}</div>` : ''}
    ${t.matches.length ? rulesStrip(t) : ''}
    <div class="filters" role="group" aria-label="Filtrer les matchs">${Object.entries({ ...(me ? { mine: 'Mes matchs' } : {}), all: 'Tous', live: 'En cours', next: 'À venir', done: 'Terminés' }).map(([k, l]) => html`<button class="${f === k ? 'on' : ''}" data-act="filter" data-f="${k}" aria-pressed="${f === k ? 'true' : 'false'}">${l}</button>`)}</div>
    ${Object.keys(bySlot).length ? (() => {
      const entries = Object.entries(bySlot);
      // Rotation déjà jouée alors que le tournoi continue : repliée, pour arriver tout de suite sur ce qui se passe
      const isPlayed = ([, ms]) => ongoing && ms.every((m) => m.status === 'done' || m.status === 'bye');
      const one = ([s, ms]) => {
        const st = ms.some((m) => m.status === 'live') ? 'live' : ms.every((m) => m.status === 'done' || m.status === 'bye' || m.status === 'cancelled') ? 'done' : 'next';
        const head = html`<h3>${slotTitle(t, +s)}</h3><span class="slot-time">${slotTime(t, +s)}</span>${st === 'live' ? html`<span class="slot-st live"><i aria-hidden="true"></i>En cours</span>` : st === 'next' ? html`<span class="slot-st next">À venir</span>` : ''}`;
        const rows = ms.map((m) => matchRow(ctx, m, { me, action }));
        return isPlayed([s, ms])
          ? html`<details class="slotbox done"><summary class="slot-h"><span class="chev" aria-hidden="true">▸</span>${head}<span class="pill ok">✓ ${plural(ms.length, 'match joué', 'matchs joués')}</span></summary>${rows}</details>`
          : html`<div class="slot-h">${head}</div>${rows}`;
      };
      // plusieurs rotations jouées d'affilée en tête de liste : une seule ligne à déplier
      let k = 0;
      while (k < entries.length && isPlayed(entries[k])) k++;
      const past = entries.slice(0, k), rest = entries.slice(k);
      return html`${past.length > 1 ? html`<details class="pastgroup"><summary><span class="chev" aria-hidden="true">▸</span><b>${past.length} rotations jouées</b><span class="muted small">${slotTime(t, +past[0][0])} – ${slotTime(t, +past.at(-1)[0])} · ${plural(past.reduce((a, [, ms]) => a + ms.length, 0), 'match', 'matchs')}</span><span class="spacer"></span><span class="small">Revoir les scores</span></summary>${past.map(one)}</details>` : past.map(one)}${rest.map(one)}`;
    })() : html`<p class="muted">Aucun match dans cette catégorie.</p>`}`;
}

/** Mêlée : le programme du joueur (avec qui, contre qui, où), puis tous les matchs par rotation. */
function meleeMatches(ctx, role, help) {
  const { t } = ctx;
  const pid = role?.playerId;
  const canScore = t.openScoring === true || role?.role === 'volunteer';
  const action = canScore ? (m) => (m.status !== 'done' && m.status !== 'cancelled' ? html`<button class="btn ${m.status === 'live' ? 'ball' : ''} sm" data-act="score">${m.status === 'live' ? 'Score en direct' : 'Score'}</button>` : '') : null;
  const first = (p) => String(p.name).trim().split(/\s+/)[0];
  const prog = pid ? meleeScheduleOf(t, pid) : [];
  const next = prog.find((x) => x.match && (x.match.status === 'live' || x.match.status === 'scheduled'));
  const nextRest = prog.find((x) => x.rest && t.matches.some((m) => m.round === x.round && (m.status === 'scheduled' || m.status === 'live')));
  const res = (x) => { if (!x.match || x.match.status !== 'done') return ''; const r = ctx.resolved[x.match.id]; const won = r?.winner && r.winner === (x.side === 'A' ? x.match.teamA : x.match.teamB); return r?.winner ? (won ? 'win' : 'loss') : ''; };
  const sc = (m) => scoreText(t, m).main || '';
  const mine = pid ? html`<div class="stack" style="margin-bottom:1rem">
    ${next ? (() => { const m = next.match; const c = t.courts.find((x) => x.id === m.courtId); return html`<div class="mycard" style="--c:${c?.color}" data-mid="${m.id}">
      <span class="muted small">${m.status === 'live' ? 'En cours' : 'Votre prochain match'} · ${slotTitle(t, m.slot)} · ${matchTime(t, m)} · ${c?.name} ${sportIcon(c)}</span>
      <div class="who">Avec ${next.mates.map(first).join(', ') || 'personne'}</div>
      <div class="countdown">contre ${next.foes.map(first).join(', ')}</div>
      ${canScore ? html`<div><button class="btn ${m.status === 'live' ? 'ball' : ''}" data-act="score" style="min-height:50px">${m.status === 'live' ? 'Score en direct' : 'Tenir le score de ce match'}</button></div>` : ''}</div>`; })()
      : html`<div class="mycard"><b>${nextRest ? `Au repos pendant la ${slotTitle(t, t.matches.find((m) => m.round === nextRest.round)?.slot ?? 0).toLowerCase()}` : 'Plus de match prévu.'}</b><span class="muted">Consultez le classement des joueurs.</span></div>`}
    <details class="card"><summary><b>Mon programme</b> <span class="muted small">${prog.filter((x) => x.match).length} matchs${prog.some((x) => x.rest) ? `, ${prog.filter((x) => x.rest).length} repos` : ''}</span></summary>
      <ol class="mxprog">${prog.map((x) => x.rest ? html`<li class="rest"><b>Rotation ${x.round}</b><span>Repos</span></li>` : html`<li class="${res(x)}"><b>Rotation ${x.round}</b><span>${matchTime(t, x.match)} · ${t.courts.find((c) => c.id === x.match.courtId)?.name}</span><span>Avec ${x.mates.map(first).join(', ')} contre ${x.foes.map(first).join(', ')}</span>${x.match.status === 'done' ? html`<span class="num">${sc(x.match)} ${res(x) === 'win' ? '· gagné' : res(x) === 'loss' ? '· perdu' : ''}</span>` : ''}</li>`)}</ol></details></div>`
    : html`<div class="mycard" style="margin-bottom:1rem"><b>Choisissez votre nom</b><span class="muted">pour voir avec qui et contre qui vous jouez à chaque rotation.</span><div><button class="btn ball sm" data-act="pick-player">Je suis un joueur</button></div></div>`;
  const bySlot = {};
  for (const m of t.matches.slice().sort((a, b) => a.slot - b.slot || a.id.localeCompare(b.id))) (bySlot[m.slot] ??= []).push(m);
  const ongoing = t.matches.some((m) => m.status === 'live' || m.status === 'scheduled');
  return html`${help}${mine}${rulesStrip(t)}
    ${Object.entries(bySlot).map(([s, ms]) => {
      const played = ongoing && ms.every((m) => m.status === 'done' || m.status === 'cancelled');
      const st = ms.some((m) => m.status === 'live') ? 'live' : played || ms.every((m) => m.status === 'done') ? 'done' : 'next';
      const restIds = t.melee?.rest?.[ms[0].round] || [];
      const body = html`${ms.map((m) => matchRow(ctx, m, { action }))}${restIds.length ? html`<p class="small muted" style="margin:.3rem 0 0">Au repos : ${restIds.map((id) => (t.players || []).find((p) => p.id === id)?.name).filter(Boolean).join(', ')}</p>` : ''}`;
      const head = html`<h3>${slotTitle(t, +s)}</h3><span class="slot-time">${slotTime(t, +s)}</span>${st === 'live' ? html`<span class="slot-st live"><i aria-hidden="true"></i>En cours</span>` : st === 'next' ? html`<span class="slot-st next">À venir</span>` : ''}`;
      return played ? html`<details class="slotbox done"><summary class="slot-h"><span class="chev" aria-hidden="true">▸</span>${head}<span class="pill ok">✓ ${plural(ms.length, 'match joué', 'matchs joués')}</span></summary>${body}</details>` : html`<div class="slot-h">${head}</div>${body}`;
    })}`;
}

/** La poule de l'équipe (phase en cours) : classement et matchs restants. */
function myPool(ctx, me) {
  const { t, standings2 = {}, members2 = {} } = ctx;
  let P = Object.entries(members2).find(([, mem]) => mem.includes(me))?.[0];
  let rows = P ? standings2[P] : null, phase = 'pool2';
  if (!P) { P = Object.entries(t.pools || {}).find(([, ids]) => ids.includes(me))?.[0]; rows = P ? ctx.standings[P] : null; phase = 'pool'; }
  if (!P || !rows) return '';
  const ms = t.matches.filter((m) => m.phase === phase && m.pool === P && m.status !== 'done').sort((a, b) => a.slot - b.slot);
  const title = t.format.type === 'roundrobin' || t.format.type === 'swiss' ? 'Le classement' : phase === 'pool2' ? `Ma poule de niveau ${P.slice(1)}` : `Ma poule ${P}`;
  if (portalSecret(t)) return secretCard();
  return html`<div class="card stack" style="gap:.6rem"><h3 style="margin:0">${title}</h3>${standingsTable(ctx, P, { me, compact: true, rows })}
    ${ms.length && t.format.type !== 'roundrobin' && t.format.type !== 'swiss' ? html`<b class="small">Matchs restants de la poule</b>${ms.map((m) => matchRow(ctx, m, { me, action: t.openScoring ? (mm, s) => (s.a && s.b && mm.status !== 'done' ? html`<button class="btn ${mm.status === 'live' ? 'ball' : ''} sm" data-act="score" aria-label="Score : ${s.nameA} contre ${s.nameB}">${mm.status === 'live' ? 'Score en direct' : 'Score'}</button>` : '') : null }))}` : ''}</div>`;
}

function rulesCard(t) {
  return html`<div class="card stack"><h3 style="margin:0">Les règles du tournoi</h3>
    <div class="rules-list">${tournamentRules(t).filter((r) => r.title !== 'À savoir').map((r) => html`<div><span class="wic">${ruleIcon(r)}</span><div><b>${r.title}</b><p>${r.text}</p></div></div>`)}</div></div>
  <div class="card stack"><h3 style="margin:0">Les règles du jeu</h3><p class="hint" style="margin:0">Le rappel affiché sur chaque terrain.</p>${playedSports(t).map((sp) => gameRulesBox(t, sp))}</div>
  <div class="card stack"><h3 style="margin:0">Comment ça marche ?</h3><ol class="steps-list">${appSteps(t).slice(1).map((s) => html`<li><b>${s.title}</b>${s.text}</li>`)}</ol></div>`;
}

function infos(ctx, role, rf) {
  const { t } = ctx;
  return html`<div class="stack">
    ${rf ? rf.card(t) : ''}
    ${charityCard(t)}
    ${rulesCard(t)}
    <div class="card"><h3>Infos pratiques</h3>
      <p><b>${fmtDate(t.date)}</b>, premier match à ${t.startTime}<br>${t.venue}${t.address ? html`<br><a href="https://www.openstreetmap.org/search?query=${encodeURIComponent(t.address)}" target="_blank" rel="noopener">${t.address}</a>` : ''}</p>
      ${t.infos ? html`<p style="white-space:pre-line">${t.infos}</p>` : ''}
      ${(t.breaks || []).map((b) => html`<p class="small">${b.label || 'Pause'} de ${b.minutes} min vers ${slotTime(t, b.afterSlot + 1).replace(/^(\d+):(\d+)$/, (m0, h, mm) => { const x = +h * 60 + +mm - b.minutes; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; })}</p>`)}
      ${t.contact ? html`<p class="small">Contact : ${t.contact}</p>` : ''}
    </div>
    ${(t.announcements || []).length ? html`<div class="card"><h3>Annonces</h3>${t.announcements.slice().reverse().map((a) => html`<p><span class="muted small">${new Date(a.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span> ${a.text}</p>`)}</div>` : ''}
    <form class="card stack" data-form="msg"><h3>Écrire à l’organisation</h3><textarea name="text" maxlength="500" required placeholder="Une question, un retard, un problème sur un terrain…"></textarea><div><button class="btn">Envoyer</button></div></form>
    ${activeSponsors(t).length ? html`<div class="card"><h3>Merci à nos partenaires</h3><div class="row" style="gap:.8rem">${activeSponsors(t).map((s) => sponsorBadge(s, { height: 56 }))}</div></div>` : ''}
    <p class="small muted">${role?.role === 'team' ? '' : 'Organisateur ? '}<a href="#/admin/${t.id}">Espace organisateur</a></p>
  </div>`;
}

function buvette(ctx) {
  const items = (ctx.t.buvette || []).filter((b) => b.name);
  if (!items.length) return html`<div class="empty"><p>La carte de la buvette n’a pas encore été publiée.</p></div>`;
  const t = ctx.t;
  const pc = t.pointsCards !== false;
  let mine = null; try { mine = JSON.parse(localStorage.getItem(`rot:card:${t.id}`)); } catch { /* */ }
  const packs = t.cardPacks?.length ? t.cardPacks : [{ price: 5, points: 6 }, { price: 10, points: 12 }, { price: 20, points: 25 }];
  return html`${pc ? html`<div class="card stack" style="margin-bottom:1rem"><h3 style="margin:0">Carte à points</h3>
      <p style="margin:0">Achetez une carte à la buvette : ${packs.map((p) => `${euros(p.price)} = ${p.points} points`).join(' · ')}. Vous payez ensuite en points, sans monnaie.</p>
      ${mine ? html`<a class="btn ball" href="#/carte/${t.id}/${mine.code}?k=${mine.key}">Ma carte ${mine.code}</a>` : html`<p class="hint" style="margin:0">Votre carte s’ouvre ici quand vous scannez son QR code.</p>`}</div>` : ''}
    <div class="card"><h3>Buvette</h3><table class="t"><tbody>${items.map((b) => html`<tr><td>${b.name}</td>${pc ? html`<td class="n num" style="font-size:1.2rem;color:var(--court)">${b.points ?? Math.ceil(+b.price || 0)} pts</td>` : ''}<td class="n num" style="font-size:1.2rem">${euros(b.price)}</td></tr>`)}</tbody></table>
    ${charityShown(ctx.t) ? html`<p class="hint" style="margin:.75rem 0 0">Les bénéfices de la buvette sont reversés au ${ctx.t.charity.label}.</p>` : ''}</div>`;
}

/** Alerte (toast + vibration + notification) quand le match de l'équipe approche. */
function notifyIfSoon(ctx, me) {
  if (!me) return;
  const { play, ref } = nextFor(ctx, me);
  for (const [m, what] of [[play, 'jouer'], [ref, 'arbitrer']]) {
    if (!m || m.status !== 'scheduled') continue;
    const n = before(ctx.t, m);
    const key = `rot:notified:${m.id}:${what}`;
    if (n > 1 || sessionStorage.getItem(key)) continue;
    sessionStorage.setItem(key, '1');
    const c = ctx.t.courts.find((x) => x.id === m.courtId);
    const msg = n === 0 ? `C’est à vous de ${what} sur le ${c?.name} !` : `Préparez-vous : vous allez ${what} au prochain match sur le ${c?.name}.`;
    toast(msg, 'ann');
    navigator.vibrate?.([200, 100, 200]);
    if ('Notification' in self && Notification.permission === 'granted') {
      try { new Notification(ctx.t.name, { body: msg, icon: 'icons/icon-192.png', tag: m.id }); } catch { /* */ }
    }
  }
}
