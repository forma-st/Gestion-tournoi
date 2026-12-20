import { store } from '../store.js';
import { imageToDataUrl, html, raw, toast, modal, confirmBox, fmtDate, euros, plural, sides, scoreText, matchTime, teamName, sportOf, download, $, $$ } from '../ui.js';
import { qrSvg } from '../qr.js';
import { setArchived, buildSchedule, scheduleStats, scoringFor, matchResult, makeTeam, slotTime, SPORTS, BYE, freshPin, uid, postponeTeam, currentSlot, rankingSuspense, addRotations, optimizeSports, startRotation, toggleRotation, slotTitle, isFinalsSlot, retimeAt, setStartTime, slotLateness, slotDelay, firstSlot, seededIds, proposedPools, swapTeams, teamStrength, formatKey, setStart, setMalusOf, finishNow, resumeTournament, canFinishNow } from '../engine.js';
import { clock, elapsedOf } from '../time.js';
import { shell } from './shell.js';
import { applySportRule, sectionEssentials, sectionCourts, sectionFormat, sectionRules, sectionRegistration, applyField, previewDay, previewCard, formulaCompare, FORMATS } from './settings.js';
import { compareTable } from './home.js';
import { matchRow, courtsInPlay, courtTile, rankingsView, startTimers, watchHorn, soundButton, onSoundClick } from './components.js';
import { unlock, soundWanted, horn, useSound, checkSoundFile } from '../sound.js';
import { posterCanvas, drawPoster } from './promo.js';
import { adminBuvette, adminCagnotte, barActions, showCard, accueilQrCard } from './bar.js';
import { feesSummary, teamDue, barOption, issueTeamCard, findCard, charityTotals } from '../money.js';
import { GAME_RULES, gameRulesFor, playedSports } from '../rules.js';
import { LEVELS, applyTeams, suggestFormats, newPlayer, planInternal, planSteps, syncDraft } from '../club.js';
import { sportIcon, glyph } from '../icons.js';
import { stat, stats as statRow, tracker, reveal } from '../charts.js';
import { MODULES, moduleOn, setModule, hiddenTabs, moduleDef } from '../modules/index.js';
import { STATUS_LABEL, PRIORITIES, waitRank, placesTaken, signupOn, signupSettings, sweep as signupSweep } from '../modules/signup/logic.js';
import { isMelee, meleePlan, meleePlayers } from '../formats/melee.js';

const TABS = [
  ['apercu', 'Aperçu'],
  ['joueurs', 'Joueurs'],
  ['equipes', 'Équipes'],
  ['inscriptions', 'Inscriptions & paiement'],
  ['planning', 'Format & planning'],
  ['terrains', 'Terrains & QR'],
  ['promo', 'Promotion'],
  ['buvette', 'Buvette'],
  ['cagnotte', 'Cagnotte'],
  ['tombola', 'Tombola'],
  ['diffusion', 'Diffusion'],
  ['accueil', 'Accueil'],
  ['matchs', 'Matchs'],
  ['classement', 'Classements'],
  ['photos', 'Photos'],
  ['animations', 'Animations'],
  ['mails', 'Mails'],
  ['bilan', 'Bilan & export'],
  ['modules', 'Modules'],
];


/** Inscriptions avancées : délai de la place bloquée, état des places et de la liste d'attente, derniers mouvements. */
function signupCard(t) {
  const set = signupSettings(t);
  const n = (k) => t.teams.filter((x) => x.status === k).length;
  const WHAT = { confirmed: 'payée : inscription confirmée', expired: 'place expirée (pas de paiement)', offered: 'place libérée proposée', promoted: 'sortie de la liste d’attente' };
  const log = (Array.isArray(t.signupLog) ? t.signupLog : []).slice(-6).reverse();
  return html`<div class="card stack"><h3 style="margin:0">Places et liste d’attente</h3>
    <label class="f">Délai pour payer une place bloquée<select data-path="modules.signup.holdHours" data-type="num">${[24, 48, 72, 168].map((h) => html`<option value="${h}" ${+set.holdHours === h ? raw('selected') : ''}>${h === 168 ? '1 semaine' : `${h} heures`}</option>`)}</select></label>
    <p class="small" style="margin:0"><b>${n('confirmed')}</b> confirmées · <b>${n('hold')}</b> places bloquées · <b>${n('pending')}</b> à valider · <b>${n('waitlist')}</b> en liste d’attente${n('expired') ? html` · <b>${n('expired')}</b> expirées` : ''}</p>
    <p class="hint" style="margin:0">Une place bloquée non payée à temps est libérée toute seule et proposée à la première équipe de la liste d’attente (priorité, puis ordre d’inscription). Cochez « payé » dans l’onglet Équipes : l’inscription est confirmée aussitôt.</p>
    ${log.length ? html`<ul class="small" style="margin:0;padding-left:1.1rem">${log.map((l) => html`<li>${new Date(l.at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${teamName(t, l.team)} : ${WHAT[l.what] || l.what}</li>`)}</ul>` : ''}
  </div>`;
}

const fmtKey = (f) => [f.type, f.legs || 1, f.finalsTop || 0, f.pools || 0, f.poolSize || 0, f.finals || ''].join('|');
const FORMAT_LABEL = (t) => `${FORMATS[t.format.type]?.label || t.format.type}${t.format.legs > 1 ? ' aller-retour' : ''}${t.format.finalsTop ? (t.format.finalsTop === 2 ? ' + finale' : ' + phase finale') : ''}`;
function lastEnd(t) { const s = Math.max(-1, ...t.matches.filter((m) => m.slot != null).map((m) => m.slot)); return s < 0 ? '—' : slotTime(t, s + 1); }

/** Rotations de l'onglet Matchs ouvertes ou fermées à la main (clé tournoi:créneau). */
const slotOpen = new Map();

/** Déroulé chronologique du tournoi : chaque onglet propose l’étape « suivante ». */
const FLOW = [
  ['joueurs', 'Avant', 'Inscrire les joueurs'],
  ['equipes', 'Avant', 'Constituer les équipes'],
  ['inscriptions', 'Avant', 'Ouvrir les inscriptions et suivre les paiements'],
  ['planning', 'Avant', 'Choisir la formule et générer le planning'],
  ['terrains', 'Avant', 'Préparer les terrains et imprimer les QR'],
  ['promo', 'Avant', 'Faire la promotion'],
  ['buvette', 'Avant', 'Préparer la buvette'],
  ['cagnotte', 'Avant', 'Préparer la cagnotte'],
  ['accueil', 'Jour J', 'Accueillir les équipes (pointage)'],
  ['apercu', 'Jour J', 'Lancer les rotations'],
  ['matchs', 'Jour J', 'Suivre les matchs et les scores'],
  ['classement', 'Fin', 'Classements et podium'],
  ['bilan', 'Fin', 'Bilan, comptes et archivage'],
];
function flowNav(t, tab) {
  const off = hiddenTabs(t);
  const steps = FLOW.filter(([k]) => (k !== 'joueurs' || t.entry === 'players') && (k !== 'equipes' || !isMelee(t)) && !off.has(k));
  const i = steps.findIndex(([k]) => k === tab);
  if (i < 0) return '';
  const prev = steps[i - 1], next = steps[i + 1];
  return html`<nav class="flownav" aria-label="Étapes du tournoi">
    ${prev ? html`<a class="btn ghost" href="#/admin/${t.id}/${prev[0]}">← ${prev[2]}</a>` : html`<span></span>`}
    <span class="flowpos"><b>${steps[i][1]}</b> · étape ${i + 1}/${steps.length}</span>
    ${next ? html`<a class="btn" href="#/admin/${t.id}/${next[0]}">Suivant : ${next[2]} →</a>` : html`<span></span>`}
  </nav>`;
}

export async function view(ctx) {
  const { t } = ctx;
  if (!store.isAdmin(t)) return loginView(ctx);
  const tab = ctx.route.params[1] || 'apercu';
  const unread = (t.messages || []).filter((m) => !m.read).length;
  const pendingTeams = t.teams.filter((x) => x.status === 'pending').length;
  const toValidate = t.matches.filter((m) => m.status === 'done' && t.scoreValidation && !m.validated).length;
  const donsPending = (t.charity?.donations || []).filter((d) => !d.validated && !d.rejected).length;
  const photosPending = Array.isArray(t.photos) ? t.photos.filter((p) => p?.status === 'wait').length : 0;
  const cheersPending = Array.isArray(t.fun?.wall) ? t.fun.wall.filter((m) => m?.status === 'wait').length : 0;
  const render = (!hiddenTabs(t).has(tab) && PANELS[tab]) || PANELS.apercu;
  const off = hiddenTabs(t);
  const tabs = TABS.filter(([k]) => (k !== 'joueurs' || t.entry === 'players') && (k !== 'equipes' || !isMelee(t)) && !off.has(k));
  const body = await render(ctx);
  let focusKeep = false, skipped = false;
  return {
    title: t.name,
    html: html`${shell({ title: t.name, right: html`<a class="btn ghost sm" href="#/t/${t.id}" target="_blank" rel="noopener">Portail</a><a class="btn ghost sm" href="#/live/${t.id}" target="_blank" rel="noopener">Grand écran</a>` })}
    <nav class="adminbar" aria-label="Administration"><div class="in"><div class="tabs">
      ${tabs.map(([k, l]) => html`<a href="#/admin/${t.id}/${k}" class="${k === tab ? 'on' : ''}" ${k === tab ? raw('aria-current="page"') : ''}>${l}${k === 'apercu' && unread ? html`<span class="badge">${unread}</span>` : ''}${k === 'equipes' && pendingTeams ? html`<span class="badge">${pendingTeams}</span>` : ''}${k === 'matchs' && toValidate ? html`<span class="badge">${toValidate}</span>` : ''}${k === 'cagnotte' && donsPending ? html`<span class="badge">${donsPending}</span>` : ''}${k === 'photos' && photosPending ? html`<span class="badge">${photosPending}</span>` : ''}${k === 'animations' && cheersPending ? html`<span class="badge">${cheersPending}</span>` : ''}</a>`)}
    </div></div></nav>
    ${t.archived ? html`<div class="wrap" style="padding-bottom:0"><div class="next-step"><p style="flex:1;margin:0"><b>Tournoi archivé.</b> Les résultats et les comptes restent consultables ; les inscriptions sont fermées.</p><button class="btn ghost sm" data-act="unarchive">Désarchiver</button></div></div>` : ''}
    <main class="wrap" id="admin"><h1 class="sr">${t.name} · ${tabs.find(([k]) => k === tab)?.[1] || 'Administration'}</h1>${body}${flowNav(t, tab)}</main>`,
    mount(root) {
      // téléphone : l'onglet ouvert reste visible dans la barre (elle défile horizontalement)
      const bar = root.querySelector('.tabs'), on = bar?.querySelector('a.on');
      if (bar && on && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = on.offsetLeft - bar.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
      const stop = startTimers(root);
      const stopHorn = watchHorn(t);
      if (soundWanted()) unlock();
      const cv = $('#poster', root);
      if (cv) drawPoster(cv, t, 'post', store.baseUrl());
      root.addEventListener('focusin', (e) => { if (e.target.matches('input:not([type=checkbox]):not([type=radio]),textarea,select')) focusKeep = true; });
      // une mise à jour retenue pendant la saisie est faite en quittant le champ (sauf si l'on passe à un autre champ ou bouton)
      root.addEventListener('focusout', () => {
        focusKeep = false;
        setTimeout(() => { if (!focusKeep && skipped && !document.activeElement?.closest?.('button,a,input,select,textarea,summary')) { skipped = false; ctx.rerender(); } }, 350);
      });
      root.addEventListener('change', (e) => onChange(ctx, e));
      root.addEventListener('click', (e) => onClick(ctx, e));
      root.addEventListener('submit', (e) => onSubmit(ctx, e));
      reveal(root.querySelector('#admin'), `admin:${t.id}:${tab}`);
      if (tab === 'mails' && !hiddenTabs(t).has('mails')) import('../modules/mail/admin.js').then((m) => m.mountPanel(ctx, root)).catch((e) => toast(e.message, 'err'));
      if (tab === 'joueurs' && t.entry === 'players' && !isMelee(t)) {
        keepDraft(t);
        root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && draftSel) { const id = draftSel; draftSel = null; draftPickUi(); $(`.dchip[data-pid="${CSS.escape(id)}"]`)?.focus(); } });
      }
      this.cleanup = () => { stop(); stopHorn(); };
    },
    cleanup: null,
    keep: () => (focusKeep ? (skipped = true) : false),
  };
}

// ------------------------------------------------------------------ connexion organisateur
function loginView(ctx) {
  const { t } = ctx;
  return {
    title: t.name,
    html: html`${shell({ title: t.name })}<main class="wrap narrow"><form class="card stack" id="login" style="max-width:420px;margin:2rem auto">
      <h2>Espace organisateur</h2><p>Saisissez le code organisateur de « ${t.name} » (4 chiffres), ou votre <b>clé organisateur</b> générale (RVB-…), qui ouvre tous les tournois.</p>
      <label class="f">Code ou clé organisateur<input type="password" name="pin" autocomplete="current-password" autocapitalize="characters" spellcheck="false" required autofocus></label>
      <button class="btn">Entrer</button><a href="#/t/${t.id}">Voir le portail public</a></form></main>`,
    mount(root) {
      $('#login', root).addEventListener('submit', async (e) => {
        e.preventDefault();
        const v = e.target.pin.value.trim();
        try {
          if (/^\d{4,6}$/.test(v)) await store.login(t.id, v);
          else { const err = await store.checkAdminKey(v); if (err) throw new Error(err === 'Clé organisateur incorrecte' ? 'Code ou clé incorrects' : err); store.setAdminKey(v); }
          ctx.rerender();
        } catch (err) { toast(err.message, 'err'); }
      });
    },
  };
}

// ------------------------------------------------------------------ helpers d'écriture
async function save(ctx, fn, msg) {
  try {
    await store.mutate(ctx.t.id, fn);
    if (msg) toast(msg, 'ok');
    if (store.mode === 'server') ctx.rerender();
  } catch (e) { toast(e.message, 'err'); }
}
const hasResults = (t) => t.matches.some((m) => m.status === 'done' || m.status === 'live');

/**
 * Tournoi interne : au fil des inscriptions, combien d'équipes former et quelle formule jouer pour tenir
 * dans l'horaire. L'organisateur valide une proposition ; le tirage du jour J reprend ce nombre d'équipes.
 */
function planCard(t) {
  const ps = t.players || [];
  const n = ps.length;
  const r = t.registration || {};
  const lv = Object.keys(LEVELS).map((l) => ({ l, n: ps.filter((p) => +(p.level || 2) === +l).length }));
  const maxLv = Math.max(1, ...lv.map((x) => x.n));
  const plans = n >= 4 ? planInternal(t, n) : [];
  const best = plans[0];
  const steps = best ? planSteps(t, n, best) : [];
  const v = t.plan;
  const same = (p) => v && p && p.teams === v.teams && JSON.stringify(p.format) === JSON.stringify(v.format);
  const fmt = (p) => html`<b>${p.label}</b> · ${p.formatLabel.toLowerCase()}`;
  return html`<div class="card stack plancard"><div class="row between"><h3 style="margin:0">Formule selon les inscrits</h3><span class="num plan-n">${n}<small> inscrit${n > 1 ? 's' : ''}</small></span></div>
    ${n ? html`<div class="lvbars" aria-label="Inscrits par niveau">${lv.map((x) => html`<div class="lvbar"><b class="num">${x.n}</b><span class="lvfill" style="height:${Math.max(3, Math.round((x.n / maxLv) * 48))}px"></span><small>${x.l} · ${LEVELS[x.l]}</small></div>`)}</div>` : ''}
    ${v ? html`<div class="plan-ok"><span>Formule validée pour ${v.players} inscrits : <b>${v.label}</b>, ${String(v.formatLabel || '').toLowerCase()}.</span>
      ${best && !same(best) && n !== v.players ? html`<span class="small">Avec ${n} inscrits, la meilleure proposition est maintenant : ${fmt(best)}.</span>` : ''}
      <button class="linkbtn small" data-act="plan-clear">Annuler la validation</button></div>` : ''}
    ${!n ? html`<p class="muted" style="margin:0">Les propositions apparaissent dès les premières inscriptions. Elles tiennent compte des ${t.courts.filter((c) => c.active !== false).length} terrains, de l’horaire ${t.startTime}–${t.endTime || '?'} et des équipes de ${r.minPlayers || 4} à ${r.maxPlayers || 6} joueurs.</p>`
      : !plans.length ? html`<p class="muted" style="margin:0">Pas encore assez d’inscrits pour former deux équipes de ${r.minPlayers || 4}${t.endTime ? '' : ' (indiquez aussi l’heure de fin, onglet Format & planning)'}.</p>`
      : html`<div class="stack" style="gap:.5rem">${plans.slice(0, 3).map((p, i) => html`<div class="plan-opt ${i === 0 ? 'best' : ''} ${same(p) ? 'on' : ''}">
          <div><div>${fmt(p)}</div><small class="muted">${p.why.join(' · ')}</small></div>
          ${same(p) ? html`<span class="pill ok">Validée</span>` : html`<button class="btn sm ${i === 0 ? '' : 'ghost'}" data-act="plan-validate" data-i="${i}">Valider</button>`}</div>`)}</div>
        ${steps.length ? html`<ul class="plan-steps small">${steps.map((s) => html`<li>${s.d > 0 ? `Avec ${plural(s.d, 'inscrit', 'inscrits')} de plus` : `Avec ${plural(-s.d, 'désistement', 'désistements')}`} (${s.n}) : ${fmt(s.plan)}</li>`)}</ul>` : ''}`}
  </div>`;
}


/**
 * Équipes provisoires : formées au fil des inscriptions, équilibrées par niveau, retouchées à la main
 * (toucher un joueur puis une autre équipe pour le déplacer, ou un autre joueur pour les échanger),
 * puis validées le jour J avec les présents.
 */
let draftSel = null;
function sameTeams(t, d) {
  if (!t.teams.length || t.teams.length !== d.teams.length) return false;
  const key = (ids) => ids.slice().sort().join(',');
  const cur = new Set(t.teams.map((x) => key(x.playerIds || [])));
  return d.teams.every((x) => cur.has(key(x.ids)));
}
function draftSection(t) {
  const d = syncDraft(t);
  const ps = (t.players || []).filter(Boolean);
  const nPresent = ps.filter((p) => p.present).length;
  const r = t.registration || {};
  const minP = +r.minPlayers || 4;
  const pinned = d.stored.pins || {};
  const nPinned = Object.keys(pinned).length;
  const max = Math.min(24, Math.floor(d.players.length / 2));
  const live = sameTeams(t, d);
  const small = d.teams.length ? Math.min(...d.teams.map((x) => x.members.length)) : 0;
  const f1 = (v) => v.toFixed(1).replace('.', ',');
  const avgs = d.teams.map((x) => x.avg);
  const mean = d.players.length ? d.players.reduce((s, p) => s + (+p.level || 2), 0) / d.players.length : 2.5;
  const pos = (v) => `${Math.round(((Math.min(4, Math.max(1, v)) - 1) / 3) * 1000) / 10}%`;
  if (draftSel && !d.teams.some((x) => x.ids.includes(draftSel))) draftSel = null;
  const selName = draftSel ? d.players.find((p) => p.id === draftSel)?.name : '';
  return html`<section class="card stack section draft" id="draft">
    <div class="row between" style="align-items:flex-start"><div style="flex:1;min-width:220px"><h3 style="margin:0">Équipes provisoires</h3>
      <p class="hint" style="margin:.2rem 0 0">Elles se forment au fil des inscriptions, équilibrées par niveau. Le jour J, gardez les présents, ajustez, puis validez.</p></div>
      ${live ? html`<span class="pill ok">Équipes du tournoi</span>` : t.draft?.appliedAt && t.teams.length ? html`<span class="pill warn">Modifiées depuis la validation</span>` : ''}</div>
    <div class="row draft-ctl">
      <fieldset class="seg"><legend class="sr">Joueurs pris en compte</legend>
        <label><input type="radio" name="dpool" value="all" data-act="draft-pool" ${d.pool === 'all' ? raw('checked') : ''}><span>Tous les inscrits <b class="num">${ps.length}</b></span></label>
        <label><input type="radio" name="dpool" value="present" data-act="draft-pool" ${d.pool === 'present' ? raw('checked') : ''}><span>Présents <b class="num">${nPresent}</b></span></label></fieldset>
      ${max >= 2 ? html`<label class="f inline">Équipes<select data-act="draft-n">
        <option value="" ${!d.stored.n ? raw('selected') : ''}>${d.nAuto} (auto${t.plan?.teams ? ', formule validée' : ''})</option>
        ${Array.from({ length: max - 1 }, (_, i) => i + 2).map((k) => html`<option value="${k}" ${+d.stored.n === k ? raw('selected') : ''}>${k}</option>`)}</select></label>` : ''}
      <label class="check dcheck"><input type="checkbox" data-act="draft-mixed" ${d.mixed ? raw('checked') : ''}> Répartir les femmes</label>
    </div>
    ${!d.teams.length ? html`<p class="dempty">${d.pool === 'present' ? (nPresent ? `${plural(nPresent, 'présent pointé', 'présents pointés')} : il en faut au moins 4. Pointez les arrivées dans la liste des joueurs.` : 'Pointez les arrivées dans la liste des joueurs : les équipes se forment dès 4 présents.') : 'Les équipes se forment dès 4 inscrits.'}</p>` : html`
      <p class="dhow">Touchez un joueur, puis « Placer ici » dans une autre équipe, ou un autre joueur pour les échanger. Un joueur déplacé à la main garde sa place ${glyph('pin', 'dpin-ic')}.${small < minP ? html` <span class="pill warn">Équipes de ${small}, moins que les ${minP} prévus</span>` : ''}</p>
      <div class="dteams ${draftSel ? 'picking' : ''}" style="--mean:${pos(mean)}">${d.teams.map((x, i) => html`<div class="dteam" data-act="dt" data-ti="${i}">
        <div class="dhead">
          <div class="dname"><b>${x.name}</b><button type="button" class="dren" data-act="draft-rename" data-ti="${i}" aria-label="Renommer ${x.name}">Renommer</button></div>
          <div class="dgauge" role="img" aria-label="Niveau moyen ${f1(x.avg)} sur 4"><span class="dtrack"><i style="left:${pos(x.avg)}"></i></span><b class="num">${f1(x.avg)}</b></div>
          <span class="small muted">${plural(x.members.length, 'joueur', 'joueurs')}${d.mixed ? `, dont ${plural(x.women, 'femme', 'femmes')}` : ''}</span>
        </div>
        <div class="dchips">${x.members.map((p) => html`<button type="button" class="dchip ${draftSel === p.id ? 'sel' : ''}" data-act="dp" data-pid="${p.id}" aria-pressed="${draftSel === p.id}" title="${LEVELS[+p.level || 2]}"><i class="lvdot l${+p.level || 2}" aria-hidden="true"></i>${p.name}<small>${+p.level || 2}${p.gender ? ` ${p.gender}` : ''}</small>${pinned[p.id] ? html`${glyph('pin', 'dpin-ic')}<span class="sr">, placé à la main</span>` : ''}</button>`)}</div>
        <button type="button" class="dplace" data-act="dt" data-ti="${i}">Placer ici</button></div>`)}</div>
      <p class="small muted" style="margin:0">Niveau moyen des équipes : ${f1(Math.min(...avgs)) === f1(Math.max(...avgs)) ? f1(avgs[0]) : `de ${f1(Math.min(...avgs))} à ${f1(Math.max(...avgs))}`}, sur une échelle de 1 (débutant) à 4 (compétition). Le trait vertical marque la moyenne de tous les joueurs.</p>
      <div class="row">
        ${live ? '' : html`<button class="btn ball" data-act="draft-apply">${t.teams.length ? 'Remplacer les équipes du tournoi' : 'Valider ces équipes'}</button>`}
        <button class="btn ghost" data-act="draft-shuffle">Refaire la répartition</button>
        ${nPinned ? html`<button class="linkbtn dlink" data-act="draft-unpin">Libérer ${nPinned > 1 ? `les ${nPinned} joueurs placés` : 'le joueur placé'} à la main</button>` : ''}
      </div>
      <div class="dselbar" role="status" ${draftSel ? '' : raw('hidden')}><span><b class="dsel-name">${selName}</b> : touchez « Placer ici » dans une équipe, ou un autre joueur pour échanger.</span><button type="button" class="btn ghost sm" data-act="draft-cancel">Annuler</button></div>`}
  </section>`;
}
/** Sélection d'un joueur : mise à jour sur place (sans rechargement de la page) et bandeau en bas de l'écran. */
function draftPickUi() {
  $$('.dchip').forEach((c) => { c.classList.toggle('sel', c.dataset.pid === draftSel); c.setAttribute('aria-pressed', String(c.dataset.pid === draftSel)); });
  $('.dteams')?.classList.toggle('picking', !!draftSel);
  const bar = $('.dselbar');
  if (!bar) return;
  bar.hidden = !draftSel;
  const chip = draftSel && $(`.dchip[data-pid="${CSS.escape(draftSel)}"]`);
  bar.querySelector('.dsel-name').textContent = chip ? chip.childNodes[1]?.textContent || '' : '';
}
/**
 * Enregistre les équipes provisoires affichées si elles ont changé (inscriptions ajoutées ici, joueurs
 * pointés, niveaux corrigés) : l'inscription suivante repart de cette répartition au lieu de tout refaire.
 */
let draftSaving = false;
async function keepDraft(t) {
  if (draftSaving || t.matches.some((m) => m.status === 'done' || m.status === 'live')) return;
  const st = syncDraft(t).stored;
  if (JSON.stringify(st.teams) === JSON.stringify(t.draft?.teams || []) && JSON.stringify(st.pins) === JSON.stringify(t.draft?.pins || {})) return;
  draftSaving = true;
  try { await store.mutate(t.id, (d) => { d.draft = syncDraft(d).stored; }); } catch { /* réessayé au prochain affichage */ } finally { draftSaving = false; }
}
/** Modifie la répartition enregistrée, à partir de son état à jour (inscriptions arrivées entre-temps comprises). */
async function draftSave(ctx, fn, msg) {
  let auto = [];
  await save(ctx, (d) => {
    const st = structuredClone(syncDraft(d).stored);
    fn(st, d);
    const out = syncDraft({ ...d, draft: st });
    d.draft = out.stored;
    // joueurs que l'équilibrage a déplacés en plus de ce qui a été demandé : on le dit
    auto = [];
    if (st.teams.length) {
      const asked = new Map(st.teams.flatMap((x, i) => x.ids.map((id) => [id, i])));
      out.teams.forEach((x, i) => x.members.forEach((p) => { if (asked.has(p.id) && asked.get(p.id) !== i) auto.push(`${p.name} rejoint ${x.name}`); }));
    }
  }, msg);
  if (auto.length) toast(auto.length > 3 ? `Pour garder des équipes de même taille et de même niveau, ${auto.length} joueurs ont changé d’équipe.` : `Pour garder des équipes de même taille et de même niveau : ${auto.join(', ')}.`, 'ok', 8000);
  if (store.mode === 'local') ctx.rerender();
}
/** Mêlée : la répartition prévue, et le tirage de toutes les rotations en un clic. */
function meleeCard(t) {
  const ps = meleePlayers(t);
  const p = meleePlan(t, ps.length);
  const usesPresent = (t.players || []).filter((x) => x.present).length >= 4;
  return html`<div class="card stack"><h3 style="margin:0">Mêlée</h3>
    <p style="margin:0">${p.ok ? html`<b>${ps.length} joueurs</b> ${usesPresent ? 'présents' : 'inscrits'} : ${p.courts} terrain${p.courts > 1 ? 's' : ''}, ${p.teams} équipes de ${p.size}${p.extra ? ` (${p.extra} à ${p.size + 1})` : ''}${p.resting ? `, ${p.resting} au repos à chaque rotation` : ''}, ${p.rounds} rotations.` : html`Il faut au moins ${2 * p.size} joueurs pour remplir un terrain (équipes de ${p.size}).`}</p>
    <p class="hint" style="margin:0">${usesPresent ? 'Seuls les joueurs pointés présents jouent.' : 'Pointez les présents le jour J : seuls eux joueront (dès 4 pointés).'} Le tirage équilibre le niveau${t.format.mixed !== false ? ' et la mixité' : ''} de chaque équipe et évite de rejouer avec les mêmes coéquipiers. Réglages dans Format & planning.</p>
    ${t.matches.length ? html`<p class="pill ok" style="justify-self:start">Mêlée tirée : ${plural(t.matches.length, 'match')}</p>` : ''}
    <div class="row"><button class="btn ${t.matches.length ? 'ghost' : 'ball'}" data-act="generate" ${p.ok ? '' : raw('disabled')}>${t.matches.length ? 'Refaire le tirage' : 'Tirer les équipes de toutes les rotations'}</button>
    ${t.matches.length ? html`<a class="btn ghost" href="#/admin/${t.id}/matchs">Voir les matchs</a>` : ''}</div></div>`;
}

/** Avant de refaire toute la répartition : les joueurs placés à la main seraient redistribués. */
async function confirmRedraw(t, title) {
  const n = Object.keys(syncDraft(t).stored.pins || {}).length;
  if (!n) return true;
  return !!(await confirmBox(title, `${n > 1 ? `Les ${n} joueurs placés` : 'Le joueur placé'} à la main ${n > 1 ? 'seront redistribués' : 'sera redistribué'} comme les autres. Cette action ne peut pas être annulée.`, 'Refaire la répartition'));
}

/** Suivi des rotations : un bloc par rotation, jouée, en cours ou à venir (les phases finales en pointillés). */
function rotationsTracker(t) {
  const slots = [...new Set(t.matches.filter((m) => m.status !== 'bye' && m.slot != null).map((m) => m.slot))].sort((a, b) => a - b);
  if (slots.length < 2) return '';
  const cur = currentSlot(t);
  const items = slots.map((k) => {
    const ms = t.matches.filter((m) => m.slot === k && m.status !== 'bye');
    const done = ms.every((m) => m.status === 'done');
    const state = done ? 'done' : ms.some((m) => m.status === 'live') || k === cur ? 'live' : 'todo';
    const fin = isFinalsSlot(t, k);
    return { state: fin ? `final ${state}` : state, label: k + 1, title: `${slotTitle(t, k)} · ${slotTime(t, k)}${done ? ', terminée' : state === 'live' ? ', en cours' : ''}` };
  });
  const nDone = items.filter((x) => x.state.endsWith('done')).length;
  return html`<div class="card stack" style="margin-top:1rem"><div class="row between"><h3 style="margin:0">Rotations</h3><span class="muted small">${nDone} sur ${items.length} terminées${t.endTime ? `, fin prévue vers ${slotTime(t, slots.at(-1) + 1)}` : ''}</span></div>
    ${tracker(items)}
    <ul class="trk-legend"><li><i style="background:var(--court)"></i>Terminée</li><li><i style="background:var(--pink)"></i>En cours</li><li><i style="background:var(--soft)"></i>À venir</li>${items.some((x) => x.state.startsWith('final')) ? html`<li><i style="border:2px dashed var(--court)"></i>Phases finales</li>` : ''}</ul></div>`;
}

// ------------------------------------------------------------------ onglets
const PANELS = {
  apercu(ctx) {
    const { t } = ctx;
    const playable = t.matches.filter((m) => m.status !== 'bye' && m.status !== 'cancelled');
    const done = playable.filter((m) => m.status === 'done').length;
    const live = playable.filter((m) => m.status === 'live').length;
    const conf = t.teams.filter((x) => x.status === 'confirmed');
    const arrived = conf.filter((x) => x.checkedIn).length;
    const fee = +t.registration.fee || 0;
    const fs = feesSummary(t);
    const ch = t.charity?.enabled ? charityTotals(t) : null;
    const next = nextStep(ctx);
    const phases = phaseProgress(t);
    return html`
      <div class="next-step"><div style="flex:1;min-width:220px"><h3>${next.title}</h3><p>${next.text}</p></div>${next.action || ''}</div>
      ${rotationPanel(ctx)}
      ${finishCard(ctx)}
      ${store.reach() !== 'internet' && t.status !== 'done' ? html`<div class="card row between" style="margin-top:1rem;border-left:6px solid var(--ball)"><span><b>Pas de Wi-Fi au gymnase ?</b> Passez en ligne pour que les joueurs utilisent leur 4G.</span><a class="btn ghost sm" href="#/admin/${t.id}/terrains">Voir comment</a></div>` : ''}
      <div class="section reveal-scope" style="margin-top:1rem">${statRow([
        stat({ key: 'teams', value: conf.length, of: t.registration.maxTeams, label: 'équipes confirmées', meter: [conf.length, t.registration.maxTeams] }),
        stat({ key: 'arrived', value: arrived, of: conf.length, label: 'équipes arrivées', meter: [arrived, conf.length], tone: 'win' }),
        stat({ key: 'played', value: done, of: playable.length, label: live ? `matchs joués, ${live} en cours` : 'matchs joués', meter: [done, playable.length] }),
        fee ? stat({ key: 'fees', value: fs.paid, fmt: 'eur', label: `inscriptions encaissées sur ${euros(fs.due)}`, meter: [fs.paid, fs.due], tone: 'win' }) : null,
        ch ? stat({ key: 'charity', value: ch.total, fmt: 'eur', label: `cagnotte ${t.charity.label || ''}${ch.goal ? `, objectif ${euros(ch.goal)}` : ''}`, meter: ch.goal ? [ch.total, ch.goal] : null, tone: 'dark', href: `#/admin/${t.id}/cagnotte` }) : null,
      ])}
      ${rotationsTracker(t)}</div>
      ${t.matches.length ? html`<section class="section"><div class="row between"><h2>Terrains</h2><a class="btn ghost sm" href="#/admin/${t.id}/matchs">Tous les matchs</a></div>
        <div class="courts-grid">${courtsInPlay(ctx).map((c) => courtTile(ctx, c, { link: `#/court/${t.id}/${c.id}` }))}</div></section>` : ''}
      <div class="grid2 section">
        <div class="card stack"><h3>Avancement</h3>
          ${phases.length ? html`<div class="phases">${phases.map((p) => html`<div class="phase"><b>${p.label}</b><span class="muted small">${p.done}/${p.total}</span><div class="bar"><i style="width:${p.total ? (100 * p.done) / p.total : 0}%"></i></div></div>`)}</div>` : html`<p class="muted">Le planning n’est pas encore généré.</p>`}
        </div>
        <div class="card stack"><h3>Annonce aux participants</h3>
          <form class="stack" data-form="announce"><textarea name="text" required maxlength="200" aria-label="Texte de l’annonce" placeholder="Ex. : Les demi-finales commencent à 16 h sur le terrain 1."></textarea><div><button class="btn">Envoyer l’annonce</button></div></form>
          ${(t.announcements || []).slice(-3).reverse().map((a) => html`<div class="small"><span class="muted">${new Date(a.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span> ${a.text}</div>`)}
        </div>
      </div>
      ${(t.messages || []).length ? html`<div class="card section stack"><div class="row between"><h3 style="margin:0">Messages des équipes</h3><button class="btn ghost sm" data-act="read-all">Tout marquer comme lu</button></div>
        ${(t.messages || []).slice().reverse().slice(0, 20).map((m) => html`<div class="row" style="align-items:flex-start">${!m.read ? html`<span class="dot" style="--c:var(--loss);margin-top:7px"></span>` : ''}<div><b>${m.from}</b> <span class="muted small">${new Date(m.at).toLocaleString('fr-FR', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}</span><br>${m.text}</div></div>`)}</div>` : ''}
      <div class="card section stack" id="son"><div class="row between"><h3 style="margin:0">Son de fin de temps</h3>
          <span class="pill">${t.sound?.data ? `Son du tournoi : ${t.sound.name || 'fichier'}${t.sound.duration ? ` (${(+t.sound.duration).toFixed(1).replace(".", ",")} s)` : ''}` : 'Trompe de stade (son par défaut)'}</span></div>
        <p class="hint" style="margin:0">Il retentit sur le grand écran et ici quand le chrono d’une rotation arrive à zéro. Fichier MP3, WAV ou OGG, 8 secondes et 400 Ko maximum.</p>
        <div class="row"><button class="btn ghost" data-act="sound-test">▶ Écouter</button>
          <label class="btn">Choisir le son de fin de temps<input type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a" data-act="sound-file" class="sr"></label>
          ${t.sound?.data ? html`<button class="btn ghost" data-act="sound-reset">Revenir à la trompe par défaut</button>` : ''}</div></div>
      <div class="card section row between" style="gap:.6rem"><span>Code organisateur de ce tournoi : <b class="num" style="font-size:1.3rem">${t.adminPin}</b></span><span class="hint">À donner à un co-organisateur pour ce tournoi seulement. Votre clé organisateur générale ouvre tous les tournois.</span></div>
      <div class="card section"><h3>Liens utiles</h3><div class="linklist">
        <a href="#/t/${t.id}" target="_blank"><span>Portail des joueurs</span><span aria-hidden="true">↗</span></a>
        <a href="#/live/${t.id}" target="_blank"><span>Grand écran</span><span aria-hidden="true">↗</span></a>
        <a href="#/live/${t.id}?accueil=1" target="_blank"><span>Écran d’accueil (règles et premiers matchs, bascule seul au lancement)</span><span aria-hidden="true">↗</span></a>
        <a href="#/print/${t.id}/regles" target="_blank"><span>Affiche des règles du tournoi</span><span aria-hidden="true">↗</span></a>
        <a href="#/live/${t.id}?regles=1" target="_blank"><span>Grand écran : règles du jeu</span><span aria-hidden="true">↗</span></a>
        <a href="#/print/${t.id}/jeu" target="_blank"><span>Affiches des règles du jeu (une par terrain)</span><span aria-hidden="true">↗</span></a>
        <a href="#/print/${t.id}/qr" target="_blank"><span>Affiches QR des terrains</span><span aria-hidden="true">↗</span></a>
        <a href="#/print/${t.id}/feuilles" target="_blank"><span>Feuilles de match papier</span><span aria-hidden="true">↗</span></a>
        <a href="#/print/${t.id}/jourj" target="_blank"><span>Fiche Jour J (que faire si…)</span><span aria-hidden="true">↗</span></a>
        <a href="#/p/${t.id}" target="_blank"><span>Page de promotion</span><span aria-hidden="true">↗</span></a>
      </div></div>`;
  },

  joueurs(ctx) {
    const { t } = ctx;
    const ps = (t.players || []).slice().sort((a, b) => (b.present - a.present) || a.name.localeCompare(b.name));
    const present = ps.filter((p) => p.present);
    return html`<div class="row between"><h2 style="margin:0">Joueurs <span class="muted">${present.length} présents / ${ps.length} inscrits</span></h2>
        <div class="row"><a class="btn ghost" href="#/inscription/${t.id}" target="_blank">Formulaire d’inscription</a><label class="btn ghost">Importer Excel/CSV<input type="file" accept=".csv,.txt" data-act="players-import" class="sr"></label></div></div>
      <form class="card row" data-form="addplayer" style="margin-top:1rem;align-items:end">
        <label class="f" style="flex:2;min-width:180px">Inscription sur place<input type="text" name="name" required placeholder="Prénom Nom" autocomplete="off"></label>
        <label class="f" style="min-width:150px">Niveau<select name="level">${Object.entries(LEVELS).map(([k, l]) => html`<option value="${k}" ${k === '2' ? raw('selected') : ''}>${k} · ${l}</option>`)}</select></label>
        <label class="f" style="min-width:110px">Genre<select name="gender"><option value="">—</option><option value="F">Femme</option><option value="H">Homme</option></select></label>
        <button class="btn">Ajouter (présent)</button></form>
      <div class="grid2 section" style="margin-top:1rem">
        <div class="card tscroll" style="padding:.5rem"><table class="t"><thead><tr><th>Joueur</th><th>Niveau</th><th>Genre</th><th>Présent</th>${t.registration.fee ? html`<th>Payé</th>` : ''}<th></th></tr></thead>
          <tbody>${ps.map((p) => html`<tr data-player="${p.id}"><td class="teamname">${p.name}${p.source === 'online' ? html` <span class="pill small">en ligne</span>` : ''}</td>
            <td><select data-player-field="level" aria-label="Niveau de ${p.name}">${Object.entries(LEVELS).map(([k, l]) => html`<option value="${k}" ${+p.level === +k ? raw('selected') : ''}>${k} · ${l}</option>`)}</select></td>
            <td><select data-player-field="gender"><option value="">—</option><option value="F" ${p.gender === 'F' ? raw('selected') : ''}>F</option><option value="H" ${p.gender === 'H' ? raw('selected') : ''}>H</option></select></td>
            <td><input type="checkbox" data-player-field="present" ${p.present ? raw('checked') : ''} aria-label="Présent"></td>
            ${t.registration.fee ? html`<td><input type="checkbox" data-player-field="paid" ${p.paid ? raw('checked') : ''} aria-label="Payé"></td>` : ''}
            <td><button class="btn danger sm" data-act="player-del" aria-label="Supprimer">✕</button></td></tr>`)}</tbody></table>
          ${!ps.length ? html`<p class="muted" style="padding:.5rem">Les inscriptions en ligne et sur place apparaissent ici.</p>` : ''}</div>
        <div class="stack">
          ${isMelee(t) ? meleeCard(t) : planCard(t)}
        </div>
      </div>
      ${isMelee(t) ? '' : draftSection(t)}`;
  },

  accueil(ctx) {
    const { t, resolved } = ctx;
    const r = t.registration;
    const q = (ctx.route.query.q || '').toLowerCase();
    const teams = t.teams.filter((x) => x.status === 'confirmed' && (!q || x.name.toLowerCase().includes(q) || (x.players || []).join(' ').toLowerCase().includes(q))).sort((a, b) => (a.checkedIn ? 1 : 0) - (b.checkedIn ? 1 : 0) || a.name.localeCompare(b.name));
    const all = t.teams.filter((x) => x.status === 'confirmed');
    const fs = feesSummary(t);
    const nextOf = (id) => t.matches.filter((m) => m.status === 'scheduled' && [resolved[m.id]?.a, resolved[m.id]?.b].includes(id)).sort((a, b) => a.slot - b.slot)[0];
    return html`<div class="row between"><h2 style="margin:0">Accueil des équipes</h2><span class="muted">${all.filter((x) => x.checkedIn).length}/${all.length} équipes arrivées · ${euros(fs.paid + fs.extra)} encaissés</span></div>
      <details class="accqr-wrap" ${t.teams.some((x) => x.checkedIn) ? '' : raw('open')}><summary>Pointer les arrivées sur une tablette (bénévoles buvette)</summary>${accueilQrCard(t)}</details>
      <form data-form="search" class="row" style="margin:.8rem 0"><input type="search" name="q" value="${ctx.route.query.q || ''}" placeholder="Rechercher une équipe ou un joueur" style="max-width:420px"><button class="btn ghost sm">Rechercher</button></form>
      <div class="stack">${teams.map((x) => {
        const players = x.players || [];
        const present = x.present || [];
        const n = present.length;
        const due = teamDue(t, x);
        const paid = x.payment === 'paid' || x.payment === 'onsite' || x.payment === 'free';
        const nm = nextOf(x.id);
        return html`<div class="card" data-team="${x.id}" style="border-left:6px solid ${x.checkedIn ? 'var(--win)' : x.late ? 'var(--ball)' : 'var(--line)'}">
          <div class="row between"><div><h3 style="margin:0">${x.name}</h3><span class="muted small">${x.captain}${x.phone ? html` · <a href="tel:${x.phone.replace(/\s/g, '')}">${x.phone}</a>` : ''}${nm ? ` · prochain match ${slotTime(t, nm.slot)}` : ''}</span></div>
            <div class="row">${x.late && !x.checkedIn ? html`<span class="pill warn">En retard</span>` : ''}
              ${x.checkedIn ? html`<button class="btn sm" data-act="arrive" aria-pressed="true">✓ Arrivée</button>` : html`<button class="btn ghost sm" data-act="arrive" aria-pressed="false" style="min-width:150px">Pointer l’arrivée</button>`}</div></div>
          <details style="margin:.5rem 0" ${n ? raw('open') : ''}><summary class="small muted" style="cursor:pointer">Pointer les joueurs (facultatif)${n ? ` · ${n} présent${n > 1 ? 's' : ''}` : ''}</summary>
            <div class="row" style="margin-top:.5rem">${players.map((p) => html`<button class="btn ${present.includes(p) ? '' : 'ghost'} sm" data-act="present" data-p="${p}" aria-pressed="${present.includes(p)}">${present.includes(p) ? '✓ ' : ''}${p}</button>`)}<button class="btn ghost sm" data-act="add-player">+ Joueur</button></div></details>
          <div class="row between">
            <div class="row">${r.barCard?.enabled ? (x.barCard ? html`<button class="btn ghost sm" data-act="team-card">Carte ${x.barCard} · ${findCard(t, x.barCard)?.balance ?? '?'} pts</button>` : !paid ? html`<label class="check small"><input type="checkbox" data-act="bar-opt" ${x.barOption ? raw('checked') : ''}> Carte buvette (+${euros(barOption(t, { ...x, barOption: true }).price)})</label>` : '') : ''}
              ${r.fee || x.barOption ? html`<b class="num" style="font-size:1.4rem">${euros(due)}</b>${r.feeMode === 'player' || x.barOption ? html`<span class="hint">${r.fee ? `${r.feeMode === 'player' ? `${n || players.length} joueurs × ${euros(r.fee)}` : 'inscription'}` : ''}${x.barOption ? ` + carte buvette ${euros(barOption(t, x).price)} (${barOption(t, x).points} pts)` : ''}</span>` : ''}
              ${paid ? html`<span class="pill ok">${x.payment === 'free' ? 'Offert' : `Payé${x.payMethod ? ` (${({ cash: 'espèces', card: 'carte', lydia: 'Lydia', check: 'chèque', online: 'en ligne' })[x.payMethod] || x.payMethod})` : ''}`}</span>${x.extraPaid ? html`<span class="pill ok">+ ${euros(x.extraPaid)} de don</span>` : ''}<button class="linkbtn small" data-act="unpay">Annuler</button>`
              : html`<button class="btn sm" data-act="pay" data-m="cash">Espèces</button><button class="btn sm" data-act="pay" data-m="card">Carte</button><button class="btn ghost sm" data-act="pay" data-m="lydia">Lydia</button>`}` : ''}
              ${paid && x.barOption && !x.barCard ? html`<button class="btn sm" data-act="team-card-issue">Créer sa carte buvette</button>` : ''}</div>
            <div class="row"><button class="btn ${setMalusOf(t, x.id) ? 'danger' : 'ghost'} sm" data-act="malus" aria-pressed="${!!setMalusOf(t, x.id)}" title="Équipe sans fille : chaque set démarre avec un malus">${setMalusOf(t, x.id) ? `Sans fille : −${setMalusOf(t, x.id)} par set ✓` : 'Sans fille (−3 par set)'}</button>${!x.checkedIn ? html`<button class="btn ${x.late ? 'ball' : 'ghost'} sm" data-act="late">${x.late ? 'Décaler encore ses matchs' : 'En retard : décaler ses matchs'}</button>` : ''}</div>
          </div></div>`;
      })}${!teams.length ? html`<p class="muted">Aucune équipe${q ? ' ne correspond' : ''}.</p>` : ''}</div>`;
  },

  equipes(ctx) {
    const { t } = ctx;
    const fee = +t.registration.fee || 0;
    const order = { confirmed: 0, hold: 1, pending: 2, waitlist: 3, expired: 4, withdrawn: 5 };
    const sOn = signupOn(t);
    const teams = t.teams.slice().sort((a, b) => order[a.status] - order[b.status] || (a.status === 'waitlist' && sOn ? waitRank(t, a.id) - waitRank(t, b.id) : 0) || (a.level || 2) - (b.level || 2) || a.name.localeCompare(b.name));
    const conf = sOn ? placesTaken(t) : t.teams.filter((x) => x.status === 'confirmed').length;
    const statuses = sOn ? STATUS_LABEL : { confirmed: 'Confirmée', pending: 'À valider', waitlist: 'Liste d’attente', withdrawn: 'Désistée' };
    const holdLine = (x) => (x.status === 'hold' && x.holdUntil ? html`<br><span class="hint">jusqu’au ${new Date(x.holdUntil).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>` : '');
    const waitLine = (x) => (x.status === 'waitlist' && sOn ? html`<br><span class="hint">${waitRank(t, x.id)}${waitRank(t, x.id) === 1 ? 're' : 'e'} de la liste</span><select data-team-field="priority" aria-label="Priorité de ${x.name}" style="margin-top:.2rem">${Object.entries(PRIORITIES).map(([k, l]) => html`<option value="${k}" ${+(x.priority || 0) === +k ? raw('selected') : ''}>${l}</option>`)}</select>` : '');
    return html`
      <div class="row between"><h2 style="margin:0">Équipes <span class="muted">${conf}/${t.registration.maxTeams}</span></h2>
        <div class="row"><button class="btn" data-act="team-add">Ajouter une équipe</button><button class="btn ghost" data-act="team-bulk">Ajouter une liste</button><label class="btn ghost">Importer Excel/CSV<input type="file" accept=".csv,.txt,.tsv" data-act="team-import" class="sr"></label></div></div>
      <p class="hint">Le niveau (1 = fort, 3 = débutant) sert à répartir équitablement les équipes dans les poules. Le PIN permet à l’équipe de se connecter au portail pour saisir ses scores.</p>
      ${t.teams.length ? html`<div class="card tscroll" style="padding:.5rem">
      <table class="t">
        <thead><tr><th>Équipe</th><th>Capitaine</th><th>Niveau</th><th>Statut</th>${fee ? html`<th>Paiement</th>` : ''}<th>Arrivée</th><th>PIN</th><th></th></tr></thead>
        <tbody>${teams.map((x) => html`<tr data-team="${x.id}" style="${x.status === 'withdrawn' ? 'opacity:.5' : ''}">
          <td><span class="teamname">${x.name}</span>${x.source === 'online' ? html` <span class="pill small">en ligne</span>` : ''}${+x.handicap ? html` <span class="pill small ${x.handicap < 0 ? 'loss' : 'win'}" title="${x.handicapReason || 'Ajustement au classement'}">${x.handicap > 0 ? '+' : ''}${x.handicap} pt${Math.abs(x.handicap) > 1 ? 's' : ''} au classement</span>` : ''}${setMalusOf(t, x.id) ? html` <span class="pill small loss" title="Chaque set démarre avec ce malus">−${setMalusOf(t, x.id)} par set</span>` : ''}<br><span class="hint">${plural(x.players?.length || 0, 'joueur')}${x.ref ? ` · réf. ${x.ref}` : ''}</span></td>
          <td>${x.captain}<br><span class="hint">${x.phone || x.email || ''}</span></td>
          <td>${x.playerIds?.length && teamStrength(t, x) != null ? html`<span class="num" title="Moyenne des niveaux de ses joueurs (1 débutant à 4 compétition)">${teamStrength(t, x).toFixed(1).replace('.', ',')}</span><br><span class="hint">moy. joueurs</span>` : html`<select data-team-field="level" style="min-width:70px" aria-label="Niveau de ${x.name}">${[1, 2, 3].map((l) => html`<option value="${l}" ${+x.level === l ? raw('selected') : ''}>${l}</option>`)}</select>`}</td>
          <td><select data-team-field="status" aria-label="Statut de ${x.name}">${Object.entries({ ...statuses, ...(statuses[x.status] ? {} : { [x.status]: STATUS_LABEL[x.status] || x.status }) }).map(([k, l]) => html`<option value="${k}" ${x.status === k ? raw('selected') : ''}>${l}</option>`)}</select>${holdLine(x)}${waitLine(x)}</td>
          ${fee ? html`<td><span class="small muted">${euros(teamDue(t, x))}</span><select data-team-field="payment" aria-label="Paiement de ${x.name}">${Object.entries({ unpaid: 'À payer', paid: 'Payé en ligne', onsite: 'Payé sur place', free: 'Offert' }).map(([k, l]) => html`<option value="${k}" ${x.payment === k ? raw('selected') : ''}>${l}</option>`)}</select></td>` : ''}
          <td><label class="check"><input type="checkbox" data-team-field="checkedIn" ${x.checkedIn ? raw('checked') : ''}> <span class="small">${x.checkedIn ? 'Arrivée' : 'Pas encore'}</span></label></td>
          <td class="num">${x.pin}</td>
          <td><div class="row" style="flex-wrap:nowrap"><button class="btn ghost sm" data-act="team-edit">Modifier</button><button class="btn danger sm" data-act="team-del" aria-label="Supprimer ${x.name}">✕</button></div></td>
        </tr>`)}</tbody></table></div>` : html`<div class="empty"><p><b>Aucune équipe.</b> Ajoutez-les à la main, collez une liste ou ouvrez les inscriptions en ligne.</p></div>`}
      ${t.matches.length && t.teams.some((x) => x.status === 'confirmed' && !t.matches.some((m) => m.teamA === x.id || m.teamB === x.id)) ? html`<div class="next-step section"><p style="flex:1">Des équipes confirmées ne sont pas encore dans le planning.</p><a class="btn" href="#/admin/${t.id}/planning">Regénérer le planning</a></div>` : ''}`;
  },

  planning(ctx) {
    const { t } = ctx;
    const p = previewDay(t);
    const compare = t.format.type === 'roundrobin' ? formulaCompare(t) : null;
    const sugg = t.endTime && t.teams.filter((x) => x.status === 'confirmed').length >= 2 ? suggestFormats(t).slice(0, 6) : null;
    return html`<div class="wizard">
      <div class="stack">
        ${sugg ? html`<div class="card stack"><div><h2 style="margin:0">Formules conseillées</h2><p class="hint" style="margin:0">${t.teams.filter((x) => x.status === 'confirmed').length} équipes, ${t.courts.filter((c) => c.active !== false).length} terrains, de ${t.startTime} à ${t.endTime}, rotations de ${t.slotMinutes} min. Les plus riches en matchs d’abord.</p></div>
          <div class="tscroll"><table class="t"><thead><tr><th>Formule</th><th class="n">Matchs</th><th class="n">Min. par équipe</th><th class="n">Fin</th><th></th></tr></thead><tbody>
          ${sugg.some((x) => fmtKey(x.format) === fmtKey(t.format)) ? '' : html`<tr class="chosen-row"><td><b>Formule actuelle : ${FORMAT_LABEL(t)}</b></td><td class="n">${t.matches.filter((m) => m.status !== 'bye').length}</td><td class="n">—</td><td class="n"><b>${lastEnd(t)}</b></td><td><span class="pill chosen">✓ Choisie</span></td></tr>`}
          ${sugg.map((x) => { const on = fmtKey(x.format) === fmtKey(t.format); return html`<tr class="${on ? 'chosen-row' : x.fits ? '' : 'muted'}"><td><b>${x.label}</b></td><td class="n">${x.matches}</td><td class="n">${x.minPerTeam}</td><td class="n"><b style="${x.fits ? '' : 'color:var(--loss)'}">${x.end}</b>${x.fits ? '' : ' (trop tard)'}</td>
            <td>${on ? html`<span class="pill chosen">✓ Choisie</span>` : html`<button class="btn ${x.fits ? '' : 'ghost'} sm" data-act="use-format" data-f="${JSON.stringify(x.format)}">Choisir</button>`}</td></tr>`; })}</tbody></table></div></div>` : ''}
        <form class="card stack" data-nosubmit><h2>Format</h2>${sectionFormat(t)}${compare && !sugg ? compareTable(compare, t) : ''}
          ${t.matches.length && t.scheduledFormat && t.scheduledFormat !== formatKey(t) ? html`<div class="next-step" role="status"><p style="flex:1;margin:0"><b>Le planning ne suit plus ce format.</b> Regénérez-le pour appliquer vos changements${hasResults(t) ? ' (les scores déjà saisis seront effacés)' : ''}.</p><button type="button" class="btn ball" data-act="generate">Regénérer le planning</button></div>` : ''}</form>
        ${poolsCard(ctx)}
        <form class="card stack" data-nosubmit><h2>Règles et horaires</h2>${sectionRules(t)}</form>
        <div class="card stack">
          <div class="row between"><h2 style="margin:0">Planning</h2>
            <div class="row">${t.matches.length ? html`<a class="btn ghost sm" href="#/print/${t.id}/planning" target="_blank">Imprimer</a>` : ''}<button class="btn ball" data-act="generate">${t.matches.length ? 'Regénérer le planning' : 'Générer le planning'}</button></div></div>
          ${t.matches.length ? planningGrid(ctx) : html`<p class="muted">Ajoutez vos équipes puis générez le planning : poules, terrains, horaires et arbitres sont calculés automatiquement.</p>`}
        </div>
      </div>
      ${previewCard(t, p)}
    </div>`;
  },

  matchs(ctx) {
    const { t } = ctx;
    if (!t.matches.length) return html`<div class="empty"><p>Pas encore de matchs.</p><a class="btn" href="#/admin/${t.id}/planning">Générer le planning</a></div>`;
    const f = ctx.route.query.f || 'all';
    const slots = [...new Set(t.matches.filter((m) => m.slot != null).map((m) => m.slot))].sort((a, b) => a - b);
    const cur = currentSlot(t);
    const filt = (m) => f === 'all' || m.status === f || (f === 'validate' && m.status === 'done' && t.scoreValidation && !m.validated);
    return html`${rotationPanel(ctx)}${finishCard(ctx)}<div class="row between" style="margin-top:1rem"><h2 style="margin:0">Matchs</h2>
      <div class="row">${t.matches.some((m) => m.phase === 'pool') ? html`<button class="btn sm" data-act="rot-add">Ajouter des rotations</button>${new Set(t.courts.map((c) => c.sport)).size > 1 ? html`<button class="btn ghost sm" data-act="rot-vary" title="Changer les équipes de sport à chaque match et éviter de rejouer un adversaire dans le même sport">Varier les sports</button>` : ''}` : ''}<a class="btn ghost sm" href="#/print/${t.id}/feuilles" target="_blank">Toutes les feuilles papier</a><a class="btn ghost sm" href="#/print/${t.id}/feuilles?vierge=1" target="_blank">Feuilles vierges</a></div></div><div class="row between">
      <div class="filters" role="group" aria-label="Filtrer les matchs">${Object.entries({ all: 'Tous', live: 'En cours', scheduled: 'À venir', done: 'Terminés', ...(t.scoreValidation ? { validate: 'À valider' } : {}) }).map(([k, l]) => html`<button class="${f === k ? 'on' : ''}" data-act="filter" data-f="${k}" aria-pressed="${f === k ? 'true' : 'false'}">${l}</button>`)}</div></div>
      <div class="row" style="justify-content:flex-end;margin-top:.6rem"><button class="linkbtn small" data-act="slots-all" data-open="1">Tout déplier</button><button class="linkbtn small" data-act="slots-all" data-open="0">Tout replier</button></div>
      ${slots.map((s) => {
        const all = t.matches.filter((m) => m.slot === s && m.status !== 'bye');
        const ms = all.filter(filt).sort((a, b) => t.courts.findIndex((c) => c.id === a.courtId) - t.courts.findIndex((c) => c.id === b.courtId));
        if (!ms.length) return '';
        const brk = (t.breaks || []).find((b) => b.afterSlot === s - 1);
        const finished = all.every((m) => m.status === 'done');
        const isCur = s === cur;
        // ouvert d'office : rotation en cours et à venir ; fermé : rotation jouée. Le choix de l'organisateur est gardé.
        const key = `${t.id}:${s}`;
        const open = f !== 'all' || (slotOpen.has(key) ? slotOpen.get(key) : !finished);
        const nDone = all.filter((m) => m.status === 'done').length;
        return html`${brk ? html`<div class="pill warn" style="margin-top:1rem">${brk.label || 'Pause'} · ${brk.minutes} min</div>` : ''}
          <details class="slotbox ${finished ? 'done' : ''} ${isCur ? 'cur' : ''}" data-slot-key="${key}" ${open ? raw('open') : ''}>
          <summary class="slot-h"><span class="chev" aria-hidden="true">▸</span><h3>${slotTitle(t, s)}</h3><span class="slot-time">${slotTime(t, s)}</span>
            ${finished ? html`<span class="pill ok">✓ ${plural(all.length, 'match joué', 'matchs joués')}</span>` : isCur ? html`<span class="pill live">En cours${nDone ? ` · ${nDone}/${all.length} terminés` : ''}</span>` : ''}
            ${restingTeams(ctx, s)}<span class="spacer"></span>${s <= (cur ?? Infinity) || all.some((m) => m.status !== 'scheduled') ? html`<button class="btn sm" data-act="quick-scores" data-slot="${s}" title="Tous les scores de la rotation sur un seul écran">Saisie express</button>` : ''}<a class="btn ghost sm" href="#/print/${t.id}/feuilles?rot=${s}" target="_blank">Feuilles papier</a></summary>
          ${ms.map((m) => matchRow(ctx, m, { action: adminActions }))}</details>`;
      })}`;
  },

  classement(ctx) {
    return html`<div class="row between"><h2 style="margin:0">Classements</h2><a class="btn ghost sm" href="#/print/${ctx.t.id}/classement" target="_blank">Imprimer</a></div>${suspenseCard(ctx.t)}<div class="section" style="margin-top:1rem">${rankingsView(ctx)}</div>`;
  },

  terrains(ctx) {
    const { t } = ctx;
    const base = store.baseUrl();
    return html`<div class="stack">
      <form class="card stack" data-nosubmit><h2>Terrains</h2>${sectionCourts(t)}</form>
      ${gameRulesCard(t)}
      <div class="card stack">
        <div class="row between"><h2 style="margin:0">QR codes des feuilles de match</h2><a class="btn" href="#/print/${t.id}/qr" target="_blank">Imprimer les affiches</a></div>
        <p class="hint">Collez une affiche au poteau de chaque terrain : en la scannant, les joueurs (ou l’arbitre) ouvrent directement la feuille du match en cours sur ce terrain et comptent les points. <b>Tablette fixe :</b> ouvrez « Mode tablette » sur l’appareil posé au bord du terrain ; l’écran reste allumé, l’arbitre du match est appelé à saisir, et le match suivant s’affiche tout seul.</p>
        <div class="grid3">${t.courts.filter((c) => c.active !== false).map((c) => {
          const url = `${base}#/court/${t.id}/${c.id}?k=${c.token}`;
          return html`<div class="qrbox card flat"><span class="pill cc" style="--c:${c.color}">${sportIcon(c)} ${c.name}</span><div class="qr">${qrSvg(url)}</div><div class="row" style="justify-content:center;gap:.3rem"><a class="small" href="${url}" target="_blank">Ouvrir la feuille</a><a class="btn ghost sm" href="${url}&kiosque=1" target="_blank" title="À ouvrir sur la tablette posée au bord du terrain : écran toujours allumé, match suivant enchaîné automatiquement">Mode tablette</a></div></div>`;
        })}</div>
      </div>
      <div class="grid2">
        <div class="card stack"><h3>Portail joueurs et grand écran</h3>
          <div class="row" style="align-items:flex-start"><div class="qr" style="width:130px">${qrSvg(`${base}#/t/${t.id}`)}</div><div class="stack" style="flex:1"><p class="small" style="margin:0">Le portail : matchs, classements, infos. Les équipes s’y connectent avec leur PIN.</p><code class="small" style="word-break:break-all">${base}#/t/${t.id}</code></div></div>
          <p class="small" style="margin:0">Code bénévole (peut saisir tous les scores) : <b class="num" style="font-size:1.2rem">${t.volunteerPin}</b> <button class="linkbtn small" data-act="new-vpin">Changer</button></p>
        </div>
${connexionCard(t)}
      </div>
    </div>`;
  },

  inscriptions(ctx) {
    const { t } = ctx;
    const base = store.baseUrl();
    const url = `${base}#/inscription/${t.id}`;
    const fee = +t.registration.fee || 0;
    const conf = t.teams.filter((x) => x.status === 'confirmed');
    const byN = (k) => conf.filter((x) => x.payment === k).length;
    const byE = (k) => conf.filter((x) => x.payment === k).reduce((a, x) => a + teamDue(t, x), 0);
    return html`<div class="wizard">
      <div class="stack"><form class="card stack" data-nosubmit><h2>Inscriptions et paiement</h2>${sectionRegistration(t)}</form>
      ${signupOn(t) ? signupCard(t) : html`<div class="card flat stack"><b>Place bloquée en attendant le paiement, liste d’attente automatique</b><span class="hint">Activez le module « Inscriptions avancées » dans l’onglet Modules.</span></div>`}</div>
      <aside class="stack">
        <div class="card qrbox"><h3>Formulaire d’inscription</h3><div class="qr">${qrSvg(url)}</div><a class="small" href="#/inscription/${t.id}" target="_blank">Ouvrir le formulaire</a><button class="btn ghost sm" data-act="copy" data-text="${url}">Copier le lien</button></div>
        ${fee ? html`<div class="card"><h3>Paiements</h3><table class="t"><tbody>
          <tr><td>Payé en ligne</td><td class="n">${byN('paid')}</td><td class="n">${euros(byE('paid'))}</td></tr>
          <tr><td>Payé sur place</td><td class="n">${byN('onsite')}</td><td class="n">${euros(byE('onsite'))}</td></tr>
          <tr><td>À payer</td><td class="n">${byN('unpaid')}</td><td class="n" style="color:var(--loss)">${euros(byE('unpaid'))}</td></tr>
          <tr><td>Offert</td><td class="n">${byN('free')}</td><td class="n">—</td></tr></tbody></table>
          <p class="hint">Rapprochez les paiements avec la référence de l’équipe (réf. affichée dans la liste et transmise au lien de paiement).</p></div>` : ''}
      </aside></div>`;
  },

  buvette: (ctx) => adminBuvette(ctx),
  cagnotte: (ctx) => adminCagnotte(ctx),
  // module Mur photo : son code n'est chargé qu'à l'ouverture de l'onglet
  photos: async (ctx) => (await import('../modules/photos/admin.js')).panel(ctx),
  tombola: async (ctx) => (await import('../modules/raffle/admin.js')).panel(ctx),
  diffusion: async (ctx) => (await import('../modules/diffusion/admin.js')).panel(ctx),
  animations: async (ctx) => (await import('../modules/fun/admin.js')).panel(ctx),
  mails: async (ctx) => (await import('../modules/mail/admin.js')).panel(ctx),

  promo(ctx) {
    const { t } = ctx;
    const base = store.baseUrl();
    const url = store.mode === 'server' ? `${base.replace(/\/$/, '')}/p/${t.id}`.replace(/\/\/p\//, '/p/') : `${base}#/p/${t.id}`;
    return html`<div class="wizard">
      <div class="stack">
        <form class="card stack" data-nosubmit><h2>Page de promotion</h2>${sectionEssentials(t)}
          <div class="grid3">
            <label class="f">Facebook<input type="url" data-path="social.facebook" value="${t.social?.facebook}" placeholder="https://facebook.com/…"></label>
            <label class="f">Instagram<input type="url" data-path="social.instagram" value="${t.social?.instagram}" placeholder="https://instagram.com/…"></label>
            <label class="f">Site web<input type="url" data-path="social.website" value="${t.social?.website}"></label>
          </div>
          <label class="f">Couleur de l’affiche<input type="color" data-path="theme" value="${t.theme || '#1E3F94'}" style="width:60px;height:40px;padding:0;border:0"></label>
        </form>
        <div class="card stack"><h3>Logo du club</h3><p class="hint" style="margin:0">Il remplace le ballon en tête de la page de promotion, de l’inscription, du portail des joueurs, du grand écran et sur l’affiche.</p>
          <div class="row" style="gap:.8rem"><label class="sponsor-logo club" title="Choisir le logo du club">${t.clubLogo ? html`<img src="${t.clubLogo}" alt="Logo du club">` : html`<span>+ Logo</span>`}<input type="file" accept="image/*" data-act="club-logo" class="sr"></label>
            ${t.clubLogo ? html`<button class="btn ghost sm" data-act="rm-club-logo">Retirer le logo</button>` : html`<span class="small muted">PNG ou JPG, fond blanc ou transparent.</span>`}</div></div>
        <div class="card stack"><h3>Partenaires</h3><p class="hint" style="margin:0">Leurs logos défilent sur le grand écran et apparaissent sur la page de promotion et le portail des joueurs.</p>
          ${(t.sponsors || []).map((b, i) => html`<div class="card flat row" style="gap:.6rem">
            <label class="sponsor-logo" title="Choisir le logo">${b.logo ? html`<img src="${b.logo}" alt="">` : html`<span>+ Logo</span>`}<input type="file" accept="image/*" data-act="sponsor-logo" data-i="${i}" class="sr"></label>
            <div class="stack" style="flex:1;gap:.4rem;min-width:180px"><input type="text" data-path="sponsors.${i}.name" value="${b.name}" placeholder="Nom du partenaire"><input type="url" data-path="sponsors.${i}.url" value="${b.url || ''}" placeholder="Site (facultatif)"></div>
            <div class="stack" style="gap:.3rem">${b.logo ? html`<button class="btn ghost sm" data-act="rm-logo" data-i="${i}">Retirer le logo</button>` : ''}<button class="btn danger sm" data-act="rm-sponsor" data-i="${i}">Supprimer</button></div></div>`)}
          <div><button class="btn ghost sm" data-act="add-sponsor">Ajouter un partenaire</button></div></div>
      </div>
      <aside class="stack">
        <div class="card stack"><h3>Affiche réseaux sociaux</h3><canvas id="poster" width="1080" height="1350" class="poster-preview" aria-label="Aperçu de l’affiche"></canvas>
          <div class="row"><button class="btn" data-act="poster-dl" data-format="post">Télécharger (Instagram 4:5)</button><button class="btn ghost" data-act="poster-dl" data-format="story">Format story</button></div></div>
        <div class="card stack"><h3>Partager</h3><code class="small" style="word-break:break-all">${url}</code>
          <div class="share">
            <a class="btn ghost sm" target="_blank" rel="noopener" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}">Facebook</a>
            <a class="btn ghost sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`${t.name} — ${fmtDate(t.date)} : inscrivez votre équipe ! ${url}`)}">WhatsApp</a>
            <a class="btn ghost sm" target="_blank" rel="noopener" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}">LinkedIn</a>
            <button class="btn ghost sm" data-act="copy" data-text="${url}">Copier le lien</button>
            <a class="btn ghost sm" href="#/p/${t.id}" target="_blank">Voir la page</a>
          </div></div>
      </aside></div>`;
  },

  /** Modules optionnels : l'organisation choisit ce que le tournoi utilise ; un module éteint ne charge rien. */
  modules(ctx) {
    const { t } = ctx;
    const groups = [...new Set(MODULES.map((m) => m.group))];
    return html`<div class="stack">
      <div><h2 style="margin:0">Modules</h2><p class="hint" style="margin:.25rem 0 0">Le cœur du tournoi (équipes, planning, scores, classements, grand écran des terrains) est toujours là. Activez seulement ce dont vous avez besoin : un module éteint n’apparaît nulle part et ne ralentit rien.</p></div>
      ${groups.map((g) => html`<section class="stack" style="gap:.6rem"><h3 style="margin:.5rem 0 0">${g}</h3>
        <div class="modgrid">${MODULES.filter((m) => m.group === g).map((m) => {
          const on = moduleOn(t, m.id);
          const blocked = (m.requires || []).filter((r) => !moduleOn(t, r)).map((r) => moduleDef(r)?.label);
          return html`<article class="card modcard ${on ? 'on' : ''} ${m.ready ? '' : 'soon'}" data-mod="${m.id}">
            <div class="row between" style="align-items:flex-start;gap:.75rem;flex-wrap:nowrap">
              <div><h4 style="margin:0">${m.label}</h4>${m.ready ? '' : html`<span class="pill small">Bientôt</span>`}</div>
              ${m.ready ? html`<button class="btn ${on ? '' : 'ghost'} sm" data-act="module-toggle" data-mod="${m.id}" aria-pressed="${on}" aria-label="${on ? 'Désactiver' : 'Activer'} ${m.label}">${on ? 'Activé' : 'Activer'}</button>` : ''}
            </div>
            <p class="small" style="margin:.4rem 0 0">${m.desc}</p>
            ${m.needs ? html`<p class="hint" style="margin:.4rem 0 0">À prévoir : ${m.needs}</p>` : ''}
            ${blocked.length ? html`<p class="hint" style="margin:.4rem 0 0">Nécessite : ${blocked.join(', ')}</p>` : ''}
            ${on && m.screens ? html`<ul class="modscreens">${m.screens(t).map((s) => html`<li><a href="${s.href}" target="_blank" rel="noopener">${s.label}</a> <span class="hint">${s.hint}</span></li>`)}</ul>` : ''}
          </article>`;
        })}</div></section>`)}
    </div>`;
  },

  bilan(ctx) {
    const { t } = ctx;
    const st = stats(ctx);
    return html`<div class="stack">
      <h2>Bilan</h2>
      <div class="kpis">
        <div class="kpi"><div class="v">${st.played}</div><div class="l">matchs joués</div></div>
        <div class="kpi"><div class="v">${st.avgDur ? `${st.avgDur} min` : '—'}</div><div class="l">durée moyenne réelle</div></div>
        <div class="kpi"><div class="v">${st.maxWait} min</div><div class="l">plus longue attente entre 2 matchs</div></div>
        <div class="kpi"><div class="v">${st.avgGap}</div><div class="l">écart moyen au score</div></div>
      </div>
      <div class="card tscroll"><h3>Par équipe</h3><table class="t"><thead><tr><th>Équipe</th><th class="n">Matchs</th><th class="n">Arbitrages</th><th class="n">Attente max</th>${t.courts.length > 1 ? t.courts.map((c) => html`<th class="n">${sportIcon(c)}</th>`) : ''}</tr></thead>
        <tbody>${st.rows.map((r) => html`<tr><td class="teamname">${r.name}</td><td class="n">${r.matches}</td><td class="n">${r.refs}</td><td class="n">${r.wait} min</td>${t.courts.length > 1 ? t.courts.map((c) => html`<td class="n">${r.courts[c.id] || 0}</td>`) : ''}</tr>`)}</tbody></table></div>
      <div class="card stack"><h3>Exporter et sauvegarder</h3>
        <div class="row">
          <button class="btn" data-act="export-xls">Export Excel (équipes, matchs, classements)</button>
          <button class="btn ghost" data-act="export-csv">Équipes en CSV</button>
          <button class="btn ghost" data-act="export-json">Sauvegarde complète (.json)</button>
          <label class="btn ghost">Restaurer une sauvegarde<input type="file" accept=".json" data-act="import-json" class="sr"></label>
        </div>
        <p class="hint" style="margin:0">Faites une sauvegarde en cours de journée : c’est votre roue de secours.</p></div>
      <div class="card stack"><h3 style="margin:0">${t.archived ? 'Tournoi archivé' : 'Archiver le tournoi'}</h3>
        <p class="hint" style="margin:0">${t.archived ? `Archivé le ${new Date(t.archivedAt).toLocaleDateString('fr-FR')}. Il reste consultable (résultats, exports) ; les inscriptions sont fermées.` : 'Une fois le tournoi terminé : il quitte la liste des tournois en cours, garde tous ses résultats et ses comptes, et les inscriptions se ferment. Vous pourrez le désarchiver à tout moment.'}</p>
        <div><button class="btn ${t.archived ? '' : 'ghost'}" data-act="${t.archived ? 'unarchive' : 'archive'}">${t.archived ? 'Désarchiver' : 'Archiver le tournoi'}</button></div></div>
      <div class="card stack" style="border:1.5px solid #F0C4C4"><h3>Zone sensible</h3><div class="row">
        <button class="btn danger" data-act="reset-scores">Effacer tous les scores</button>
        <button class="btn danger" data-act="delete">Supprimer définitivement</button></div>
        ${store.mode === 'server' ? html`<p class="hint" style="margin:0">Code organisateur : <b>${t.adminPin}</b></p>` : ''}</div>
    </div>`;
  },
};

// ------------------------------------------------------------------ fragments
/** Pilotage de la rotation en cours : un bouton lance tous les matchs (et leurs chronos) d'un coup. */
function rotationPanel(ctx) {
  const { t, resolved } = ctx;
  const slot = currentSlot(t);
  if (slot == null || !t.matches.length) return '';
  const ms = t.matches.filter((m) => m.slot === slot && m.status !== 'bye');
  const ready = ms.filter((m) => m.status === 'scheduled' && resolved[m.id]?.a && resolved[m.id]?.b);
  const live = ms.filter((m) => m.status === 'live');
  const timed = live.find((m) => m.timer);
  const dur = timed ? scoringFor(t, timed).durationMin : 0;
  const over = timed && elapsedOf(timed.timer) >= dur * 60000;
  const done = ms.filter((m) => m.status === 'done').length;
  const lateBy = slotLateness(t, slot, clock.now());
  return html`<div class="card row between dark" style="margin-top:1rem;background:var(--night);color:#fff;gap:1rem">
    <div><div style="opacity:.75" class="small">${slotTitle(t, slot)} · prévue à ${slotTime(t, slot)} · ${plural(ms.length, 'match')}${done ? ` · ${plural(done, 'terminé')}` : ''}</div>
      <div class="small starttime">Début du tournoi : <b>${t.startTime}</b>${t.plannedStart && t.plannedStart !== t.startTime ? html` <span style="opacity:.7">(annoncé ${t.plannedStart})</span>` : ''}${slotDelay(t, slot) ? html` · rotations décalées de ${slotDelay(t, slot) > 0 ? '+' : ''}${slotDelay(t, slot)} min` : ''} <button class="linkbtn small" style="color:var(--ball)" data-act="start-edit">Modifier</button></div>
      ${timed ? html`<div class="num" style="font-size:3rem;line-height:1;color:${over ? 'var(--ball)' : '#fff'}" data-timer="${JSON.stringify(timed.timer)}" data-dur="${dur}">--:--</div>`
      : live.length ? html`<div class="num" style="font-size:1.8rem">En cours</div>` : html`<div class="num" style="font-size:1.8rem">Prête à démarrer</div>`}</div>
    <div class="row">
      ${ready.length && !live.length && slot !== firstSlot(t) && Math.abs(lateBy) >= 3 ? html`<button class="btn ghost" style="color:#fff;border-color:rgba(255,255,255,.4)" data-act="rot-retime" data-slot="${slot}" title="Décale cette rotation et les suivantes sur l’heure actuelle">Recaler les horaires (${lateBy > 0 ? '+' : ''}${lateBy} min)</button>` : ''}
      ${ready.length ? html`<button class="btn ball" style="min-height:56px;font-size:1.15rem" data-act="rot-start" data-slot="${slot}">▶ Lancer ${isFinalsSlot(t, slot) ? `: ${slotTitle(t, slot)}` : `la rotation ${slot + 1}`}</button>` : ''}
      ${timed && timed.timer.running ? html`<button class="btn ghost" style="color:#fff;border-color:rgba(255,255,255,.4)" data-act="rot-pause" data-slot="${slot}">Pause</button>` : ''}
      ${timed && !timed.timer.running ? html`<button class="btn ball" data-act="rot-resume" data-slot="${slot}">Reprendre</button>` : ''}
      <a class="btn ghost" style="color:#fff;border-color:rgba(255,255,255,.4)" href="#/admin/${t.id}/matchs?f=live">Scores</a>
      ${timed || ready.some((m) => scoringFor(t, m).mode === 'time') ? soundButton('tvsound') : ''}
    </div></div>`;
}

const hhmm = (iso) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** « Terminer maintenant » : arrêter le tournoi avant la fin (horaire dépassé, salle à rendre), ou le reprendre. */
function finishCard(ctx) {
  const { t } = ctx;
  if (t.endedEarly) {
    return html`<div class="card row between finish-card is-ended" style="margin-top:1rem;gap:1rem">
      <div><b>Tournoi arrêté à ${hhmm(t.endedEarly.at)}.</b> <span class="muted">${rankingSuspense(t).hidden ? 'Le classement final reste secret sur le grand écran jusqu’à ce que vous le dévoiliez.' : 'Le classement final est affiché partout, grand écran compris.'}</span></div>
      <div class="row">${rankingSuspense(t).hidden ? html`<button class="btn ok sm" data-act="suspense-reveal">Dévoiler le classement</button>` : ''}<button class="btn ghost sm" data-act="finish-undo">Reprendre le tournoi</button></div></div>`;
  }
  if (!canFinishNow(t)) return '';
  const left = t.matches.filter((m) => m.status === 'scheduled' || m.status === 'live').length;
  return html`<details class="card finish-card" style="margin-top:1rem"><summary><b>Plus le temps ?</b> Terminer le tournoi maintenant</summary>
    <div class="stack" style="margin-top:.6rem"><p style="margin:0">Les ${plural(left, 'match restant', 'matchs restants')} ${left > 1 ? 'seront annulés' : 'sera annulé'}, et chaque équipe sera classée sur les matchs qu’elle a joués (critères FIVB, ramenés à la moyenne par match). Vous pourrez reprendre le tournoi si vous changez d’avis.</p>
      <p class="hint" style="margin:0">Un match en cours qui doit compter ? Validez son score d’abord.</p>
      <div><button class="btn danger" data-act="finish-now">Terminer maintenant</button></div></div></details>`;
}

/** Comment les téléphones des joueurs rejoignent l'application (4G, Wi-Fi local, ou ce navigateur seul). */
function connexionCard(t) {
  const reach = store.reach();
  const base = store.baseUrl();
  const custom = store.LS.get('rot:baseUrl', '');
  return html`<form class="card stack" data-form="baseurl"><h3 style="margin:0">Connexion des téléphones</h3>
    ${reach === 'internet' ? html`<p class="pill ok" style="justify-self:start">En ligne : les joueurs utilisent leur 4G</p>
      <p style="margin:0">Adresse publique : <b style="word-break:break-all">${base}</b></p>
      <p class="hint" style="margin:0">Les QR codes utilisent cette adresse. Avec un tunnel sans compte, elle change à chaque lancement du serveur : imprimez les affiches QR une fois le serveur démarré.</p>`
    : reach === 'lan' ? html`<p class="pill warn" style="justify-self:start">Réseau local uniquement</p>
      <p style="margin:0">Les téléphones doivent être sur le même Wi-Fi que cet ordinateur. <b>Pas de Wi-Fi au gymnase ?</b> Connectez l’ordinateur au partage de connexion de votre téléphone, puis relancez le serveur avec <code>npm run en-ligne</code> : il devient accessible en 4G pour tout le monde.</p>`
    : html`<p class="pill warn" style="justify-self:start">Mode autonome</p>
      <p style="margin:0">Les données restent dans ce navigateur. Pour que les joueurs saisissent les scores sur leur téléphone, lancez le serveur Rotation (<code>npm run en-ligne</code>, voir le guide).</p>`}
    <details ${custom ? raw('open') : ''}><summary class="small">Forcer une autre adresse pour les QR codes</summary>
      <div class="stack" style="margin-top:.5rem"><input type="url" name="url" value="${custom}" aria-label="Adresse à mettre dans les QR codes" placeholder="https://mon-tournoi.exemple.fr/"><div><button class="btn ghost sm">Enregistrer</button></div></div></details>
  </form>`;
}

function nextStep(ctx) {
  const { t } = ctx;
  const conf = t.teams.filter((x) => x.status === 'confirmed').length;
  const pending = t.teams.filter((x) => x.status === 'pending').length;
  const playable = t.matches.filter((m) => m.status !== 'bye' && m.status !== 'cancelled');
  const a = (href, label) => html`<a class="btn" href="${href}">${label}</a>`;
  if (isMelee(t) && !t.matches.length) return { title: 'Pointez les présents, puis tirez la mêlée', text: `${(t.players || []).length} joueurs inscrits, ${(t.players || []).filter((p) => p.present).length} présents. Les équipes de chaque rotation sont tirées en une fois, au moment de lancer.`, action: a(`#/admin/${t.id}/joueurs`, 'Voir les joueurs') };
  if (t.entry === 'players' && conf < 2 && !isMelee(t)) return { title: 'Inscrivez les joueurs, puis tirez les équipes', text: `${(t.players || []).length} joueurs inscrits, ${(t.players || []).filter((p) => p.present).length} présents. Pointez les présents et ajoutez ceux qui s’inscrivent sur place.`, action: a(`#/admin/${t.id}/joueurs`, 'Gérer les joueurs') };
  if (conf < 2 && !isMelee(t)) return { title: 'Ajoutez vos équipes', text: t.registration.open ? 'Les inscriptions en ligne sont ouvertes. Vous pouvez aussi ajouter les équipes à la main.' : 'Ajoutez les équipes à la main ou ouvrez les inscriptions en ligne.', action: a(`#/admin/${t.id}/equipes`, 'Ajouter des équipes') };
  if (pending) return { title: `${plural(pending, 'inscription')} à valider`, text: 'Des équipes attendent votre validation.', action: a(`#/admin/${t.id}/equipes`, 'Voir les équipes') };
  if (!t.matches.length) return { title: 'Générez le planning', text: `${conf} équipes confirmées. Vérifiez le format puis générez les matchs.`, action: a(`#/admin/${t.id}/planning`, 'Générer le planning') };
  const live = playable.filter((m) => m.status === 'live').length;
  const done = playable.filter((m) => m.status === 'done').length;
  if (t.endedEarly) return { title: 'Tournoi terminé', text: `Arrêté à ${hhmm(t.endedEarly.at)}, avant la fin. Le classement final tient compte des matchs joués.`, action: a(`#/admin/${t.id}/classement`, 'Voir le classement final') };
  if (done === playable.length) return { title: 'Tournoi terminé', text: 'Tous les matchs sont joués. Place au podium et à la sauvegarde.', action: a(`#/admin/${t.id}/classement`, 'Voir le podium') };
  if (!live && !done) return { title: 'Prêt à jouer', text: 'Pointez les arrivées, collez les QR codes sur les terrains et lancez le grand écran.', action: a(`#/print/${t.id}/qr`, 'Imprimer les QR codes') };
  const nextM = playable.filter((m) => m.status === 'scheduled').sort((a, b) => a.slot - b.slot)[0];
  return { title: `${live} match${live > 1 ? 's' : ''} en cours`, text: nextM ? `Prochaine rotation à ${slotTime(t, nextM.slot)}. ${done}/${playable.length} matchs joués.` : `${done}/${playable.length} matchs joués.`, action: a(`#/admin/${t.id}/matchs?f=live`, 'Suivre les matchs') };
}

function phaseProgress(t) {
  const groups = {};
  for (const m of t.matches.filter((x) => x.status !== 'bye' && x.status !== 'cancelled')) {
    const k = m.phase === 'pool' ? (t.format.type === 'roundrobin' ? (m.leg > 1 ? `Championnat · manche ${m.leg}` : 'Championnat') : 'Poules') : m.phase === 'pool2' ? 'Poules de niveau' : m.phase === 'swiss' ? 'Ronde suisse' : m.bracketName;
    groups[k] ??= { label: k, total: 0, done: 0 };
    groups[k].total++;
    if (m.status === 'done') groups[k].done++;
  }
  return Object.values(groups);
}

function restingTeams(ctx, s) {
  const { t } = ctx;
  const ms = t.matches.filter((m) => m.slot === s);
  if (ms.some((m) => m.phase !== 'pool')) return '';
  const busy = new Set(ms.flatMap((m) => [m.teamA, m.teamB]));
  const rest = t.teams.filter((x) => x.status === 'confirmed' && !busy.has(x.id));
  return rest.length && rest.length <= 4 ? html`<span class="pill">Au repos : ${rest.map((x) => x.name).join(', ')}</span>` : '';
}

function adminActions(m, s) {
  const can = s.a && s.b && s.a !== BYE && s.b !== BYE;
  if (!can) return '';
  return html`<div class="row" style="flex-wrap:nowrap">
    ${m.status === 'scheduled' ? html`<button class="btn ghost sm" data-act="m-start" aria-label="Lancer ${s.nameA} contre ${s.nameB}">Lancer</button>` : ''}
    <button class="btn ${m.status === 'done' ? 'ghost' : ''} sm" data-act="m-score" aria-label="${m.status === 'done' ? 'Corriger' : 'Score'} : ${s.nameA} contre ${s.nameB}">${m.status === 'done' ? 'Corriger' : 'Score'}</button>
    ${m.status === 'done' && !m.validated ? html`<button class="btn ghost sm" data-act="m-validate" aria-label="Valider ${s.nameA} contre ${s.nameB}">Valider</button>` : ''}
  </div>`;
}

/** Composition des poules proposée (ou en place) : toucher deux équipes les échange. */
let poolPick = null;
function poolsCard(ctx) {
  const { t, members2 } = ctx;
  if (!['pools', 'levels'].includes(t.format.type)) return '';
  const ids = seededIds(t);
  if (ids.length < 4) return '';
  const gen = t.matches.length && t.pools && Object.keys(t.pools).length;
  const { pools, manual } = gen ? { pools: t.pools, manual: !!t.poolPlan } : proposedPools(t, ids);
  const played = new Set(t.matches.filter((m) => m.status === 'done').flatMap((m) => [m.teamA, m.teamB]));
  const team = (id) => t.teams.find((x) => x.id === id);
  const st = (id) => teamStrength(t, team(id));
  const fmt = (v) => v == null ? '–' : v.toFixed(1).replace('.', ',');
  const avg = (list) => { const v = list.map(st).filter((x) => x != null); return v.length ? fmt(v.reduce((a, b) => a + b, 0) / v.length) : '–'; };
  const chip = (id, on = true) => html`<button type="button" class="dchip ${poolPick === id ? 'sel' : ''}" ${on && !played.has(id) ? raw(`data-act="pool-pick" data-pick="${id}"`) : raw('disabled')} aria-pressed="${poolPick === id}" title="Niveau ${fmt(st(id))} sur 4${team(id)?.playerIds?.length ? ', moyenne de ses joueurs' : ', niveau déclaré'}">${team(id)?.name || '?'} ${gauge(st(id))}<small>${fmt(st(id))}</small></button>`;
  const gauge = (v) => v == null ? '' : html`<i class="lvg" style="--v:${Math.round(((v - 1) / 3) * 100)}%" aria-hidden="true"></i>`;
  const avgNum = (list) => { const v = list.map(st).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const m2 = t.format.type === 'levels' && members2 && Object.values(members2).some((l) => l.some(Boolean)) ? members2 : null;
  return html`<div class="card stack"><div class="row between"><h2 style="margin:0">Composition des poules</h2>
      ${manual ? html`<button class="btn ghost sm" data-act="pool-auto" ${played.size ? raw('disabled') : ''}>Revenir à la répartition automatique</button>` : html`<span class="pill">Répartition automatique par niveau</span>`}</div>
    <p class="hint" style="margin:0">Niveau sur 4 : la moyenne des joueurs de l’équipe quand on les connaît, sinon le niveau déclaré. Les poules sont équilibrées en serpentin sur ce niveau.</p>
    <p class="hint" style="margin:0">${poolPick ? `« ${team(poolPick)?.name} » sélectionnée : touchez l’équipe avec laquelle l’échanger.` : `Touchez une équipe puis une autre pour les échanger${gen ? ' : le planning garde ses horaires, seules les équipes changent de place' : ''}. Une équipe qui a déjà joué ne bouge plus.`}</p>
    <div class="dteams">${Object.entries(pools).map(([k, list]) => html`<div class="dteam"><div class="row between"><b>Poule ${k}</b><span class="hint pool-avg">${plural(list.length, 'équipe')} · niveau moyen ${avg(list)} ${gauge(avgNum(list))}</span></div><div class="dchips">${list.map((id) => chip(id))}</div></div>`)}</div>
    ${m2 ? html`<h3 style="margin:.5rem 0 0">Phase 2 : poules de niveau</h3><p class="hint" style="margin:0">Calculées d’après la phase 1, en évitant au maximum les affiches déjà jouées.</p>
      <div class="dteams">${Object.entries(m2).map(([k, list]) => html`<div class="dteam"><b>Poule ${k}</b><div class="dchips">${list.map((id) => id ? chip(id, false) : html`<span class="dchip" style="opacity:.6">à venir</span>`)}</div></div>`)}</div>` : ''}
  </div>`;
}

function planningGrid(ctx) {
  const { t, resolved } = ctx;
  const courts = t.courts.filter((c) => c.active !== false);
  const slots = [...new Set(t.matches.filter((m) => m.slot != null).map((m) => m.slot))].sort((a, b) => a - b);
  const st = scheduleStats(t);
  return html`<p class="small muted" style="margin:0">${st.matches} matchs · ${st.slots} rotations · fin vers <b>${st.end}</b></p>
  <div class="tscroll"><table class="t"><thead><tr><th>Heure</th>${courts.map((c) => html`<th><span class="dot" style="--c:${c.color}"></span> ${c.name} ${sportIcon(c)}</th>`)}</tr></thead>
  <tbody>${slots.map((s) => html`<tr><td class="num">${slotTime(t, s)}</td>${courts.map((c) => {
    const m = t.matches.find((x) => x.slot === s && x.courtId === c.id);
    if (!m) return html`<td></td>`;
    const sd = sides(t, m, resolved);
    return html`<td><span class="${sd.tbdA ? 'muted' : ''}">${sd.nameA}</span> – <span class="${sd.tbdB ? 'muted' : ''}">${sd.nameB}</span>${m.referee ? html`<br><span class="hint">Arb. ${teamName(t, m.referee)}</span>` : ''}${m.phase === 'bracket' ? html`<br><span class="hint">${m.label}</span>` : ''}</td>`;
  })}</tr>`)}</tbody></table></div>`;
}

function stats(ctx) {
  const { t } = ctx;
  const done = t.matches.filter((m) => m.status === 'done');
  const durs = done.filter((m) => m.startedAt && m.finishedAt).map((m) => (new Date(m.finishedAt) - new Date(m.startedAt)) / 60000).filter((d) => d > 0 && d < 180);
  const gaps = done.map((m) => { const s = (m.sets || []).reduce((a, x) => [a[0] + (+x[0] || 0), a[1] + (+x[1] || 0)], [0, 0]); return Math.abs(s[0] - s[1]); });
  const rows = t.teams.filter((x) => x.status === 'confirmed').map((x) => {
    const ms = t.matches.filter((m) => (m.teamA === x.id || m.teamB === x.id) && m.slot != null).sort((a, b) => a.slot - b.slot);
    let wait = 0;
    for (let i = 1; i < ms.length; i++) wait = Math.max(wait, (ms[i].slot - ms[i - 1].slot - 1) * t.slotMinutes);
    const courts = {};
    for (const m of ms) courts[m.courtId] = (courts[m.courtId] || 0) + 1;
    return { name: x.name, matches: ms.length, refs: t.matches.filter((m) => m.referee === x.id).length, wait, courts };
  });
  return {
    played: done.length,
    avgDur: durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : 0,
    avgGap: gaps.length ? (gaps.reduce((a, b) => a + b, 0) / gaps.length).toFixed(1) : '—',
    maxWait: Math.max(0, ...rows.map((r) => r.wait)),
    rows,
  };
}

// ------------------------------------------------------------------ événements
async function onChange(ctx, e) {
  const el = e.target;
  const { t } = ctx;
  if (['mode', 'dur', 'preset'].includes(el.dataset.act)) {
    await save(ctx, (d) => { applySportRule(d, el); }, 'Règle de jeu enregistrée');
    if (hasResults(t)) toast('Les matchs déjà joués gardent leur score ; regénérez le planning si les durées changent.');
    return ctx.rerender();
  }
  if (el.dataset.path) {
    let regen = false;
    await save(ctx, (d) => { regen = applyField(d, el); });
    if (regen && hasResults(t)) toast('Réglage enregistré. Le planning actuel est conservé : regénérez-le pour l’appliquer.');
    if (store.mode === 'local' || /^(gameRules|suspense)\./.test(el.dataset.path)) ctx.rerender();
    return;
  }
  if (el.dataset.act === 'bar-opt') {
    const id = el.closest('[data-team]').dataset.team;
    await save(ctx, (d) => { d.teams.find((y) => y.id === id).barOption = el.checked; });
    return ctx.rerender();
  }
  if (el.dataset.teamField) {
    const id = el.closest('[data-team]').dataset.team;
    const f = el.dataset.teamField;
    const v = el.type === 'checkbox' ? el.checked : f === 'level' || f === 'priority' ? +el.value : el.value;
    await save(ctx, (d) => {
      const x = d.teams.find((y) => y.id === id); x[f] = v;
      if (f === 'status' && v === 'confirmed' && x.payment === 'free' && d.registration.fee) x.payment = 'unpaid';
      if (f === 'payment' && (v === 'paid' || v === 'onsite')) issueTeamCard(d, x, v === 'paid' ? 'online' : x.payMethod || 'cash');
      // inscriptions avancées : remise en liste d'attente (rang en fin de liste), place bloquée à la main (nouveau délai)
      if (f === 'status' && v === 'waitlist') x.waitSince = new Date().toISOString();
      if (f === 'status' && v === 'hold') x.holdUntil = new Date(Date.now() + (+signupSettings(d).holdHours || 48) * 3600000).toISOString();
      if (f === 'status' && v !== 'hold') delete x.holdUntil;
      signupSweep(d);
    });
    if (store.mode === 'local') ctx.rerender();
    return;
  }
  if (el.dataset.act === 'sound-file' && el.files?.[0]) {
    const file = el.files[0];
    try {
      if (file.size > 400_000) throw new Error('Fichier trop lourd (400 Ko maximum) : raccourcissez-le ou exportez-le en MP3');
      const data = await new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(new Error('Fichier illisible')); r.readAsDataURL(file); });
      const duration = await checkSoundFile(data);
      await save(ctx, (d) => { d.sound = { name: file.name.replace(/\.[^.]+$/, ''), data, duration: Math.round(duration * 10) / 10 }; }, 'Nouveau son enregistré');
      useSound(data);
      if (await unlock()) horn();
    } catch (err) { toast(err.message, 'err'); }
    return ctx.rerender();
  }
  if (el.dataset.act === 'club-logo' && el.files?.[0]) {
    try { const url = await imageToDataUrl(el.files[0], 400, 400); await save(ctx, (d) => { d.clubLogo = url; }, 'Logo du club ajouté'); ctx.rerender(); } catch (err) { toast(err.message, 'err'); }
    return;
  }
  if (el.dataset.act === 'sponsor-logo' && el.files?.[0]) {
    try { const url = await imageToDataUrl(el.files[0]); await save(ctx, (d) => { d.sponsors[+el.dataset.i].logo = url; }, 'Logo ajouté'); }
    catch (err) { toast(err.message, 'err'); }
    return ctx.rerender();
  }
  if (el.dataset.act === 'draft-pool' || el.dataset.act === 'draft-n' || el.dataset.act === 'draft-mixed') {
    const a = el.dataset.act;
    draftSel = null;
    // répartir les femmes : il faut refaire la répartition (on prévient si du travail manuel serait perdu)
    if (a === 'draft-mixed' && el.checked && !(await confirmRedraw(t, 'Répartir aussi les femmes ?'))) { el.checked = false; return; }
    await draftSave(ctx, (st) => {
      if (a === 'draft-pool') st.pool = el.value;
      if (a === 'draft-n') st.n = +el.value || null;
      if (a === 'draft-mixed') { st.mixed = el.checked; if (el.checked) { st.teams = []; st.pins = {}; } }
    });
    return ctx.rerender();
  }
  if (el.dataset.playerField) {
    const id = el.closest('[data-player]').dataset.player;
    const f = el.dataset.playerField;
    const v = el.type === 'checkbox' ? el.checked : f === 'level' ? +el.value : el.value;
    await save(ctx, (d) => { d.players.find((p) => p.id === id)[f] = v; });
    if (store.mode === 'local') ctx.rerender();
    return;
  }
  if (el.dataset.act === 'players-import' && el.files[0]) {
    const lines = (await el.files[0].text()).replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
    const sep = lines[0].includes(';') ? ';' : lines[0].includes('\t') ? '\t' : ',';
    const rows = lines.map((l) => l.split(sep).map((c) => c.replace(/^"|"$/g, '').trim()));
    const hasHead = /nom|name|joueur/i.test(rows[0][0]);
    await save(ctx, (d) => { d.players ??= []; for (const r of rows.slice(hasHead ? 1 : 0)) if (r[0] && !d.players.some((p) => p.name.toLowerCase() === r[0].toLowerCase())) d.players.push(newPlayer(r[0], { level: Math.min(4, Math.max(1, +r[1] || 2)), gender: /^f/i.test(r[2] || '') ? 'F' : /^[hm]/i.test(r[2] || '') ? 'H' : '' })); }, 'Joueurs importés');
    return ctx.rerender();
  }
  if (el.dataset.act === 'team-import' && el.files[0]) return importTeams(ctx, await el.files[0].text());
  if (el.dataset.act === 'import-json' && el.files[0]) {
    try {
      const data = JSON.parse(await el.files[0].text());
      if (!data.teams || !data.matches) throw new Error('Fichier non reconnu');
      if (!(await confirmBox('Restaurer la sauvegarde ?', `« ${data.name} » remplacera le contenu actuel de ce tournoi.`, 'Restaurer'))) return;
      await save(ctx, (d) => ({ ...data, id: d.id, adminPin: d.adminPin, version: d.version }), 'Sauvegarde restaurée');
      ctx.rerender();
    } catch (err) { toast(err.message, 'err'); }
  }
}

/** Sauvegarde autonome : les logos et le son (rangés à part sur le serveur) sont réintégrés dans le fichier. */
async function withMedia(t) {
  const copy = structuredClone(t);
  const inline = async (url) => {
    if (typeof url !== 'string' || !url.startsWith('api/media/')) return url;
    try {
      const blob = await (await fetch(url)).blob();
      return await new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsDataURL(blob); });
    } catch { return url; }
  };
  for (const sp of copy.sponsors || []) sp.logo = await inline(sp.logo);
  if (copy.clubLogo) copy.clubLogo = await inline(copy.clubLogo);
  if (copy.sound?.data) copy.sound.data = await inline(copy.sound.data);
  return copy;
}

async function onSubmit(ctx, e) {
  const f = e.target.dataset.form;
  if (!f) return;
  e.preventDefault();
  if (f.startsWith('rf-')) return (await import('../modules/raffle/admin.js')).onSubmit(ctx, e);
  if (f === 'announce') {
    const text = e.target.text.value.trim();
    if (!text) return;
    await save(ctx, (d) => { (d.announcements ??= []).push({ id: uid(5), text, at: new Date().toISOString() }); d.announcements = d.announcements.slice(-20); }, 'Annonce envoyée');
    ctx.rerender();
  }
  if (f === 'addplayer') {
    const fm = e.target;
    const name = fm.name.value.trim();
    if (!name) return;
    await save(ctx, (d) => { (d.players ??= []).push(newPlayer(name, { level: +fm.level.value, gender: fm.gender.value, present: true, source: 'surplace' })); }, `${name} ajouté`);
    ctx.rerender();
    setTimeout(() => document.querySelector('form[data-form=addplayer] input[name=name]')?.focus(), 50);
    return;
  }
  if (f === 'search') { location.hash = `#/admin/${ctx.t.id}/accueil?q=${encodeURIComponent(e.target.q.value)}`; return; }
  if (f === 'baseurl') { store.setBaseUrl(e.target.url.value.trim()); toast('Adresse enregistrée', 'ok'); ctx.rerender(); }
}

async function onClick(ctx, e) {
  if (await onSoundClick(e)) return;
  const sum = e.target.closest('details.slotbox > summary');
  if (sum && !e.target.closest('a,button')) { const d = sum.parentElement; slotOpen.set(d.dataset.slotKey, !d.open); return; }
  const sa = e.target.closest('[data-act=slots-all]');
  if (sa) { const o = sa.dataset.open === '1'; $$('details.slotbox').forEach((d) => { d.open = o; slotOpen.set(d.dataset.slotKey, o); }); return; }
  const b = e.target.closest('[data-act]');
  if (!b || b.tagName === 'INPUT') return;
  if (b.tagName === 'BUTTON' && b.closest('summary')) e.preventDefault(); // un bouton dans l'en-tête d'une rotation ne la replie pas
  const { t } = ctx;
  const act = b.dataset.act;
  const mid = b.closest('[data-mid]')?.dataset.mid;
  const tid = b.closest('[data-team]')?.dataset.team;
  const rr = () => ctx.rerender();

  if (await barActions(ctx, act, b, (fn, msg) => save(ctx, fn, msg).then(rr))) return;
  if (act.startsWith('ml-') && await (await import('../modules/mail/admin.js')).onAction(ctx, act, b)) return;
  if (act.startsWith('fn-') && await (await import('../modules/fun/admin.js')).onAction(ctx, act, b)) return;
  if (act.startsWith('rf-') && await (await import('../modules/raffle/admin.js')).onAction(ctx, act, b)) return;
  if (act.startsWith('ph-') && await (await import('../modules/photos/admin.js')).onAction(ctx, act, b)) return;
  switch (act) {
    case 'module-toggle': {
      const id = b.dataset.mod;
      const on = !moduleOn(t, id);
      await save(ctx, (d) => setModule(d, id, on), `${moduleDef(id)?.label} ${on ? 'activé' : 'désactivé'}`);
      rr(); break;
    }
    case 'team-card': case 'team-card-issue': {
      const x = t.teams.find((y) => y.id === tid);
      let card = x.barCard ? findCard(t, x.barCard) : null;
      if (act === 'team-card-issue') await save(ctx, (d) => { const y = d.teams.find((z) => z.id === tid); const c = issueTeamCard(d, y, y.payMethod === 'paid' ? 'online' : y.payMethod || 'online'); if (c) card = { ...c }; });
      if (card) await showCard(t, card, `Carte buvette de ${x.name}`);
      return rr();
    }
    case 'present': case 'add-player': case 'pay': case 'unpay': case 'late': case 'force-in': case 'arrive': case 'malus': {
      const x = t.teams.find((y) => y.id === tid);
      if (act === 'add-player') {
        const r = await modal({ title: `Ajouter un joueur à ${x.name}`, body: html`<label class="f">Prénom et nom<input type="text" name="p" required maxlength="60"></label>`, ok: 'Ajouter et pointer' });
        if (!r) return;
        await save(ctx, (d) => { const y = d.teams.find((z) => z.id === tid); y.players = [...(y.players || []), r.p.trim()]; y.present = [...(y.present || []), r.p.trim()]; y.checkedIn = y.present.length >= (d.registration.minPlayers || 1); });
        return rr();
      }
      if (act === 'pay') {
        const due = teamDue(t, x);
        const opt = barOption(t, x);
        const r = await modal({ title: `Encaisser ${x.name}`, body: html`<p class="num" style="font-size:2.6rem;text-align:center;margin:0">${euros(due)}</p>${opt.points ? html`<p class="hint" style="text-align:center;margin:0">dont carte buvette ${euros(opt.price)} : elle sera créditée de ${opt.points} points</p>` : ''}${b.dataset.m === 'card' ? html`<p class="hint" style="text-align:center;margin:0">Tapez ce montant sur le TPE, validez ici une fois accepté.</p>` : ''}
          <label class="f">Don en plus (facultatif, €)<input type="number" name="extra" min="0" step="1" value=""></label>`, ok: 'Paiement reçu' });
        if (!r) return;
        let card = null;
        await save(ctx, (d) => { const y = d.teams.find((z) => z.id === tid); y.payment = 'onsite'; y.payMethod = b.dataset.m; y.extraPaid = +r.extra || 0; y.paidAt = new Date().toISOString(); const c = issueTeamCard(d, y, b.dataset.m); if (c) card = { ...c }; }, 'Paiement enregistré');
        if (card) await showCard(t, card, `Carte buvette de ${x.name}`);
        return rr();
      }
      if (act === 'late') {
        let res;
        await save(ctx, (d) => { const y = d.teams.find((z) => z.id === tid); y.late = true; res = postponeTeam(d, tid); if (res.error) throw new Error(res.error); });
        if (res && !res.error) toast(res.rotation ? `Rotations ${res.from + 1} et ${res.to + 1} échangées : ${x.name} joue plus tard` : `Match de ${x.name} décalé à ${slotTime(t, res.to)}${res.appended ? ' (rotation ajoutée en fin de phase)' : ''}`, 'ok');
        return rr();
      }
      await save(ctx, (d) => {
        const y = d.teams.find((z) => z.id === tid);
        if (act === 'present') { const p = b.dataset.p; y.present = (y.present || []).includes(p) ? y.present.filter((z) => z !== p) : [...(y.present || []), p]; }
        if (act === 'unpay') { y.payment = 'unpaid'; y.extraPaid = 0; delete y.payMethod; }
        if (act === 'force-in') y.forceIn = true;
        // Équipe sans fille : chaque set démarre à −3 (les sets déjà commencés ne changent pas)
        if (act === 'malus') { y.setMalus = setMalusOf(d, y.id) ? 0 : 3; return; }
        if (act === 'arrive') { y.forceIn = !y.checkedIn; if (!y.forceIn) y.present = []; }
        // arrivée pointée d'un geste, ou automatiquement quand assez de joueurs sont pointés
        y.checkedIn = !!y.forceIn || (y.present || []).length >= (d.registration.minPlayers || 1);
        if (y.checkedIn) y.late = false;
      });
      const after = await store.get(t.id);
      const conf = (after?.teams || []).filter((z) => z.status === 'confirmed');
      if (act === 'arrive' || act === 'present') {
        if (conf.length && conf.every((z) => z.checkedIn)) {
          toast(`✓ Les ${conf.length} équipes sont arrivées : place au jeu !`, 'ok');
          location.hash = `#/admin/${t.id}/${after.matches.length ? 'apercu' : 'planning'}`;
          return;
        }
      }
      return rr();
    }
    case 'rot-add': {
      const pool = t.matches.filter((m) => m.phase === 'pool' && m.slot != null);
      const last = Math.max(...pool.map((m) => m.slot));
      const after = t.matches.some((m) => m.slot != null && m.slot > last);
      const end = scheduleStats(t).end;
      const per = t.slotMinutes || 20;
      const r = await modal({
        title: 'Ajouter des rotations',
        body: html`<p style="margin:0">Les nouvelles rotations se jouent <b>après ${slotTitle(t, last)}</b> (${slotTime(t, last)}). Tout ce qui existe est gardé : matchs, scores, horaires déjà annoncés.${after ? ' Les phases finales sont décalées d’autant.' : ''}</p>
          <label class="f">Nombre de rotations à ajouter<input type="number" name="n" min="1" max="10" step="1" value="1" required inputmode="numeric"></label>
          ${new Set(t.courts.map((c) => c.sport)).size > 1 ? html`<label class="check"><input type="checkbox" name="vary" checked> <span><b>Varier aussi les sports des rotations à venir</b> <span class="hint">Pour que chaque équipe change de sport à chaque match et ne rejoue pas un adversaire dans le même sport : les rotations pas encore lancées peuvent changer de terrain ou d’ordre. Les rotations jouées ou en cours ne bougent pas.</span></span></label>` : ''}
          <p class="hint" style="margin:0">Fin prévue actuellement : <b>${end}</b>. Chaque rotation ajoute ${per} min. Les équipes qui ont le moins joué passent en priorité, face aux adversaires qu’elles ont le moins rencontrés, en changeant de sport. Les arbitres sont désignés parmi les équipes au repos.</p>`,
        ok: 'Ajouter',
      });
      if (!r) break;
      let res = null, endAfter = '';
      await save(ctx, (d) => {
        if (r.vary) optimizeSports(d);
        res = addRotations(d, r.n); if (res.error) throw new Error(res.error);
        if (r.vary) optimizeSports(d);
        endAfter = scheduleStats(d).end;
      }, null);
      if (res && !res.error) toast(`${plural(res.added.length, 'rotation ajoutée', 'rotations ajoutées')} (${plural(res.matches, 'match', 'matchs')}) · fin prévue ${endAfter}`, 'ok');
      rr(); break;
    }
    case 'quick-scores': { await quickScores(ctx, +b.dataset.slot); break; }
    case 'rot-vary': {
      if (!(await confirmBox('Varier les sports des rotations à venir ?', 'Chaque équipe changera de sport le plus souvent possible et ne rejouera pas un adversaire dans le même sport. Les rotations pas encore lancées peuvent changer de terrain ou d’ordre (les équipes au repos et les arbitres suivent). Les rotations jouées ou en cours ne bougent pas.', 'Varier les sports', false))) break;
      let res = null;
      await save(ctx, (d) => { res = optimizeSports(d); }, null);
      if (res) toast(res.courts || res.slots ? `Planning amélioré : ${plural(Math.max(res.courts, res.slots), 'match déplacé', 'matchs déplacés')}. Réimprimez les feuilles papier des rotations à venir si besoin.` : 'Le planning à venir varie déjà au mieux les sports', 'ok');
      rr(); break;
    }
    case 'suspense-reveal': case 'suspense-hide':
      await save(ctx, (d) => { d.suspense = { ...(d.suspense || {}), revealed: act === 'suspense-reveal' }; }, act === 'suspense-reveal' ? 'Classement dévoilé sur le grand écran' : 'Classement de nouveau masqué');
      rr(); break;
    case 'rot-start': case 'rot-pause': case 'rot-resume': {
      if (act === 'rot-start') unlock(); // le clic autorise le son : la trompe de départ retentit aussi sur cet appareil
      const slot = +b.dataset.slot, now = clock.now();
      let shifted = 0;
      await save(ctx, (d) => {
        if (act === 'rot-start') {
          // Tout premier lancement : l'heure de début devient l'heure réelle, tous les horaires suivent
          // Lancement d'une rotation : ses horaires (et ceux des suivantes) suivent l'heure réelle,
          // pour la 1re (l'heure de début devient l'heure réelle) comme pour les suivantes (à partir de 2 min d'écart).
          const fresh = !d.matches.some((m) => m.slot === slot && (m.timer || m.status === 'done'));
          const first = slot === firstSlot(d) && !d.matches.some((m) => m.timer || m.status === 'done');
          const late = slotLateness(d, slot, now);
          if (fresh && Math.abs(late) < 360 && (first || Math.abs(late) >= 2)) shifted = retimeAt(d, slot, now);
          startRotation(d, slot, now);
        } else toggleRotation(d, slot, now, act === 'rot-resume');
      }, act === 'rot-start' ? `${slotTitle(ctx.t, slot)} : c’est parti` : act === 'rot-pause' ? 'Chronos en pause' : 'Chronos relancés');
      if (shifted) { const d = await store.get(t.id); toast(slot === firstSlot(d) ? `Horaires recalculés : début à ${d.startTime} (${shifted > 0 ? '+' : ''}${shifted} min)` : `Horaires suivants décalés de ${shifted > 0 ? '+' : ''}${shifted} min`, 'ok'); }
      return rr();
    }
    case 'rot-retime': {
      const slot = +b.dataset.slot;
      let late = 0;
      await save(ctx, (d) => { late = retimeAt(d, slot, clock.now()); });
      toast(late ? `${slotTitle(t, slot)} et les suivantes décalées de ${late > 0 ? '+' : ''}${late} min` : 'Horaires déjà à l’heure', 'ok');
      return rr();
    }
    case 'start-edit': {
      const delay = (t.delays || []).reduce((a, x) => a + x.minutes, 0);
      const r = await modal({
        title: 'Heure de début du tournoi',
        ok: 'Recalculer les horaires',
        body: html`<p class="hint" style="margin:0">Tous les horaires se recalculent à partir de cette heure : planning, portail des joueurs, grand écran.${t.plannedStart && t.plannedStart !== t.startTime ? ` Heure annoncée au départ : ${t.plannedStart}.` : ''}</p>
          <div class="row" style="align-items:end"><label class="f" style="flex:1">Première rotation à<input type="time" name="start" value="${t.startTime}" required style="font-size:1.6rem"></label>
            <button type="button" class="btn ghost" data-now>Maintenant</button></div>
          <div class="row"><button type="button" class="btn ghost sm" data-step="-5">− 5 min</button><button type="button" class="btn ghost sm" data-step="5">+ 5 min</button><button type="button" class="btn ghost sm" data-step="15">+ 15 min</button></div>
          ${(t.delays || []).length ? html`<label class="check"><input type="checkbox" name="reset"> Effacer aussi les recalages faits en cours de tournoi (${delay > 0 ? '+' : ''}${delay} min)</label>` : ''}`,
        onOpen(dlg) {
          const inp = dlg.querySelector('input[name=start]');
          const fmt = (n) => { const x = ((n % 1440) + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
          dlg.querySelector('[data-now]').addEventListener('click', () => { const d = new Date(clock.now()); inp.value = fmt(d.getHours() * 60 + d.getMinutes()); });
          dlg.querySelectorAll('[data-step]').forEach((x) => x.addEventListener('click', () => { const [h, m] = (inp.value || t.startTime).split(':').map(Number); inp.value = fmt(h * 60 + m + +x.dataset.step); }));
        },
      });
      if (!r?.start) return;
      await save(ctx, (d) => { setStartTime(d, r.start, { resetDelays: !!r.reset }); }, `Début à ${r.start} : horaires recalculés`);
      return rr();
    }
    case 'courts-dec': case 'courts-inc': {
      const n = t.courts.length + (act === 'courts-inc' ? 1 : -1);
      if (n < 1 || n > 12) return;
      const regen = !hasResults(t) && t.teams.filter((x) => x.status === 'confirmed').length >= 2;
      await save(ctx, (d) => { applyField(d, { dataset: { path: 'courtCount' }, value: n, type: 'number' }); if (regen) Object.assign(d, buildSchedule(d)); }, regen ? `${n} terrain${n > 1 ? 's' : ''} : planning recalculé` : `${n} terrain${n > 1 ? 's' : ''}`);
      return rr();
    }
    case 'use-format': {
      const f = JSON.parse(b.dataset.f); delete f.label;
      await save(ctx, (d) => { d.format = f; }, 'Formule choisie : générez le planning');
      return rr();
    }
    case 'plan-validate': {
      const n = (t.players || []).length;
      const p = planInternal(t, n)[+b.dataset.i];
      if (!p) return;
      await save(ctx, (d) => {
        d.plan = { teams: p.teams, sizes: p.sizes, label: p.label, format: p.format, formatLabel: p.formatLabel, players: n, at: new Date().toISOString() };
        d.format = structuredClone(p.format);
        if (d.registration) d.registration.maxTeams = p.teams;
      }, `Formule validée : ${p.label}, ${p.formatLabel.toLowerCase()}`);
      return rr();
    }
    case 'plan-clear': await save(ctx, (d) => { delete d.plan; }, 'Validation annulée'); return rr();
    case 'player-del':
      await save(ctx, (d) => { d.players = d.players.filter((p) => p.id !== b.closest('[data-player]').dataset.player); }); return rr();
    case 'dp': case 'dt': {
      const pid = b.dataset.pid;
      if (act === 'dp' && (!draftSel || draftSel === pid)) {
        draftSel = draftSel === pid ? null : pid;
        $$('.dchip').forEach((c) => { c.classList.toggle('sel', c.dataset.pid === draftSel); c.setAttribute('aria-pressed', String(c.dataset.pid === draftSel)); });
        draftPickUi();
        return;
      }
      if (!draftSel) return;
      const sel = draftSel; draftSel = null;
      const ti = act === 'dt' ? +b.dataset.ti : null;
      await draftSave(ctx, (st) => {
        const from = st.teams.find((x) => x.ids.includes(sel));
        if (!from) return;
        if (act === 'dp') {
          const to = st.teams.find((x) => x.ids.includes(pid));
          if (!to || to === from) return;
          from.ids[from.ids.indexOf(sel)] = pid; to.ids[to.ids.indexOf(pid)] = sel;
          st.pins[sel] = true; st.pins[pid] = true;
        } else {
          const to = st.teams[ti];
          if (!to || to === from) return;
          from.ids.splice(from.ids.indexOf(sel), 1); to.ids.push(sel); st.pins[sel] = true;
        }
      });
      return rr();
    }
    case 'draft-cancel': draftSel = null; draftPickUi(); return;
    case 'draft-shuffle':
      draftSel = null;
      if (!(await confirmRedraw(t, 'Refaire toute la répartition ?'))) return;
      await draftSave(ctx, (st) => { st.seed = (st.seed || 1) + 1; st.teams = []; st.pins = {}; }, 'Nouvelle répartition');
      return rr();
    case 'draft-rename': {
      const ti = +b.dataset.ti;
      const cur = syncDraft(t).teams[ti];
      if (!cur) return;
      const r = await modal({ title: 'Nom de l’équipe', body: html`<label class="f">Nom<input type="text" name="name" required maxlength="40" value="${cur.name}" autocomplete="off"></label>`, ok: 'Renommer' });
      const name = (r?.name || '').trim().slice(0, 40);
      if (!name || name === cur.name) return;
      if (syncDraft(t).teams.some((x, i) => i !== ti && x.name.toLowerCase() === name.toLowerCase())) { toast('Une autre équipe porte déjà ce nom', 'err'); return; }
      await draftSave(ctx, (st, d) => {
        const x = st.teams[ti];
        if (!x) return;
        // équipes déjà validées : le nom suit dans le tournoi
        const key = x.ids.slice().sort().join(',');
        const live = d.teams.find((y) => (y.playerIds || []).slice().sort().join(',') === key);
        if (live && !d.teams.some((y) => y !== live && y.name.toLowerCase() === name.toLowerCase())) live.name = name;
        x.name = name;
      }, 'Équipe renommée');
      return rr();
    }
    case 'draft-unpin': await draftSave(ctx, (st) => { st.pins = {}; }); return rr();
    case 'draft-apply': {
      const cur = syncDraft(t);
      if (!cur.teams.length || sameTeams(t, cur)) return;
      const played = t.matches.some((m) => m.status === 'done' || m.status === 'live');
      if (t.teams.length && !(await confirmBox('Remplacer les équipes du tournoi ?', played ? 'Des matchs ont déjà été joués : leurs scores et le planning seront effacés.' : 'Le planning actuel sera effacé, il faudra le regénérer.', 'Remplacer'))) return;
      await save(ctx, (d) => {
        const c = syncDraft(d);
        applyTeams(d, c.teams.map((x) => ({ name: x.name, members: x.members, avg: x.avg })));
        d.draft = { ...c.stored, appliedAt: new Date().toISOString() };
      }, 'Équipes validées');
      location.hash = `#/admin/${t.id}/planning`;
      return;
    }
    case 'filter': location.hash = `#/admin/${t.id}/matchs?f=${b.dataset.f}`; break;
    case 'add-break': await save(ctx, (d) => { d.breaks.push({ afterSlot: 3, minutes: 30, label: 'Pause' }); }); rr(); break;
    case 'rm-break': await save(ctx, (d) => { d.breaks.splice(+b.dataset.i, 1); }); rr(); break;
    case 'add-sponsor': await save(ctx, (d) => { (d.sponsors ??= []).push({ name: '', url: '' }); }); rr(); break;
    case 'rm-sponsor': await save(ctx, (d) => { d.sponsors.splice(+b.dataset.i, 1); }); rr(); break;
    case 'sound-test': useSound(ctx.t.sound?.data); if (await unlock()) horn(); else toast('Le navigateur bloque le son', 'err'); break;
    case 'sound-reset': await save(ctx, (d) => { delete d.sound; }, 'Retour à la trompe par défaut'); useSound(null); if (await unlock()) horn(); rr(); break;
    case 'rm-club-logo': await save(ctx, (d) => { delete d.clubLogo; }, 'Logo du club retiré'); rr(); break;
    case 'rm-logo': await save(ctx, (d) => { delete d.sponsors[+b.dataset.i].logo; }); rr(); break;
    case 'pick-formula': await save(ctx, (d) => { d.format = { type: 'roundrobin', legs: +b.dataset.legs, finalsTop: +b.dataset.top, thirdPlace: true }; }); rr(); break;
    case 'read-all': await save(ctx, (d) => { (d.messages || []).forEach((m) => { m.read = true; }); }); rr(); break;
    case 'new-vpin': await save(ctx, (d) => { d.volunteerPin = freshPin(d); }, 'Nouveau code bénévole'); rr(); break;
    case 'rules-reset': await save(ctx, (d) => { if (d.gameRules?.[b.dataset.sport]) d.gameRules[b.dataset.sport].text = ''; }, 'Règles du modèle rétablies'); return ctx.rerender();
    case 'copy': try { await navigator.clipboard.writeText(b.dataset.text); toast('Lien copié', 'ok'); } catch { toast(b.dataset.text); } break;

    case 'pool-pick': {
      const id = b.dataset.pick;
      if (!poolPick || poolPick === id) { poolPick = poolPick === id ? null : id; return rr(); }
      const a = poolPick; poolPick = null;
      let why = null;
      await save(ctx, (d) => { const r = swapTeams(d, a, id); if (!r.ok) why = r.why; }, 'Équipes échangées');
      if (why) toast(why, 'err');
      rr(); break;
    }
    case 'pool-auto': {
      poolPick = null;
      await save(ctx, (d) => {
        delete d.poolPlan;
        if (d.matches.length && !d.matches.some((m) => m.status === 'done')) return { ...buildSchedule(d), status: d.status };
      }, 'Répartition automatique rétablie');
      rr(); break;
    }
    case 'generate': {
      const conf = t.teams.filter((x) => x.status === 'confirmed').length;
      if (isMelee(t) ? !meleePlan(t).ok : conf < 2) return toast(isMelee(t) ? 'Pas assez de joueurs pour remplir un terrain' : 'Il faut au moins 2 équipes confirmées', 'err');
      if (hasResults(t) && !(await confirmBox('Regénérer le planning ?', 'Des scores ont déjà été saisis : ils seront effacés.', 'Regénérer'))) return;
      await save(ctx, (d) => { const n = buildSchedule(d); return { ...n, status: 'ready' }; }, 'Planning généré');
      rr(); break;
    }
    case 'team-add': case 'team-edit': return editTeam(ctx, act === 'team-edit' ? t.teams.find((x) => x.id === tid) : null);
    case 'team-del': {
      const x = t.teams.find((y) => y.id === tid);
      const inPlay = t.matches.some((m) => m.teamA === tid || m.teamB === tid);
      if (!(await confirmBox(`Supprimer « ${x.name} » ?`, inPlay ? 'Cette équipe est dans le planning : passez-la plutôt en « Désistée », ou regénérez le planning après suppression.' : 'Cette action est définitive.', 'Supprimer'))) return;
      await save(ctx, (d) => { d.teams = d.teams.filter((y) => y.id !== tid); }, 'Équipe supprimée'); rr(); break;
    }
    case 'team-bulk': {
      const r = await modal({ title: 'Ajouter une liste d’équipes', body: html`<label class="f">Un nom d’équipe par ligne<textarea name="list" rows="8" required placeholder="Les Smasheurs\nBlock Party\n…"></textarea></label>`, ok: 'Ajouter' });
      if (!r) return;
      const names = r.list.split('\n').map((s) => s.trim()).filter(Boolean);
      await save(ctx, (d) => { for (const n of names) if (!d.teams.some((x) => x.name.toLowerCase() === n.toLowerCase())) d.teams.push(makeTeam(n, { payment: d.registration.fee ? 'unpaid' : 'free' })); }, `${plural(names.length, 'équipe ajoutée', 'équipes ajoutées')}`);
      rr(); break;
    }
    case 'm-start': await store.submitScore(t.id, { matchId: mid, status: 'live', sets: [setStart(t, ctx.resolved?.[mid]?.a, ctx.resolved?.[mid]?.b)] }); rr(); break;
    case 'm-validate': await save(ctx, (d) => { d.matches.find((m) => m.id === mid).validated = true; }, 'Score validé'); rr(); break;
    case 'm-score': return editScore(ctx, t.matches.find((m) => m.id === mid));

    case 'poster-dl': {
      const c = await posterCanvas(t, b.dataset.format === 'story' ? 'story' : 'post', store.baseUrl());
      c.toBlob((blob) => download(`affiche-${t.id}-${b.dataset.format}.png`, blob));
      break;
    }
    case 'export-json': download(`${t.id}-sauvegarde.json`, JSON.stringify(await withMedia(t), null, 1), 'application/json'); break;
    case 'export-csv': download(`${t.id}-equipes.csv`, teamsCsv(t), 'text/csv;charset=utf-8'); break;
    case 'export-xls': download(`${t.id}.xls`, excelExport(ctx), 'application/vnd.ms-excel'); break;
    case 'reset-scores':
      if (!(await confirmBox('Effacer tous les scores ?', 'Le planning est conservé, tous les résultats sont remis à zéro.', 'Effacer'))) return;
      await save(ctx, (d) => { d.matches.forEach((m) => { if (m.status !== 'bye') { m.status = 'scheduled'; m.sets = []; delete m.tieWinner; delete m.validated; delete m.startedAt; delete m.finishedAt; delete m.timer; } }); }, 'Scores effacés'); rr(); break;
    case 'finish-now': {
      const live = t.matches.filter((m) => m.status === 'live').length;
      const left = t.matches.filter((m) => m.status === 'scheduled' || m.status === 'live').length;
      if (!(await confirmBox('Terminer le tournoi maintenant ?', `${plural(left, 'match', 'matchs')} ${left > 1 ? 'seront annulés' : 'sera annulé'}${live ? `, dont ${live} en cours (son score ne comptera pas)` : ''}. Le classement final sera calculé sur les matchs joués.`, 'Terminer maintenant'))) return;
      await save(ctx, (d) => { finishNow(d, clock.now()); }, 'Tournoi terminé : classement final affiché');
      return rr();
    }
    case 'finish-undo':
      await save(ctx, (d) => { resumeTournament(d); }, 'Tournoi repris : les matchs annulés sont de nouveau à jouer');
      return rr();
    case 'archive': case 'unarchive':
      await save(ctx, (d) => setArchived(d, act === 'archive'), act === 'archive' ? 'Tournoi archivé' : 'Tournoi désarchivé');
      rr(); break;
    case 'delete': {
      const r = await modal({ title: 'Supprimer définitivement ?', ok: 'Supprimer', danger: true,
        body: html`<p style="margin:0">« ${t.name} », ses équipes, ses résultats, la buvette et la cagnotte seront <b>effacés sans retour possible</b>.${t.archived ? '' : html` <br>Pour simplement le ranger, utilisez plutôt <b>Archiver</b>.`}</p>
          <label class="f">Tapez le nom du tournoi pour confirmer<input type="text" name="name" required autocomplete="off" placeholder="${t.name}"></label>
          <p class="hint" style="margin:0">Conseil : téléchargez d’abord la sauvegarde complète (.json) ci-dessus.</p>` });
      if (!r) return;
      if (r.name.trim().toLowerCase() !== t.name.trim().toLowerCase()) return toast('Le nom ne correspond pas : rien n’a été supprimé', 'err');
      try { await store.remove(t.id); toast('Tournoi supprimé'); location.hash = '#/'; } catch (err) { toast(err.message, 'err'); }
      break;
    }
    default: break;
  }
}

/** Réglage « suspense » : classement caché au public pendant les dernières rotations. */
function suspenseCard(t) {
  const s = t.suspense || {}, on = s.enabled !== false;
  const st = rankingSuspense(t);
  const status = !on ? 'Classement toujours visible.'
    : s.revealed ? 'Classement dévoilé : il est de nouveau affiché.'
    : st.hidden ? `Classement masqué depuis ${slotTitle(t, st.from)}.`
    : st.from != null ? `Il se masquera au lancement de ${slotTitle(t, st.from)} (${slotTime(t, st.from)}).` : '';
  return html`<div class="card stack suspense ${st.hidden ? 'is-on' : ''}" style="margin-top:1rem">
    <label class="check"><input type="checkbox" data-path="suspense.enabled" ${on ? raw('checked') : ''}> <span> <b>Suspense : masquer le classement sur le grand écran pendant les dernières rotations</b> <span class="hint">Le podium et les classements disparaissent de la télé jusqu’à l’annonce.</span></span></label>
    ${on ? html`<div class="row" style="gap:1rem;align-items:flex-end">
      <label class="f" style="max-width:220px">Dernières rotations masquées<input type="number" min="1" max="20" step="1" data-type="num" data-path="suspense.slots" value="${st.n}"></label>
      <label class="check" style="margin-bottom:.6rem"><input type="checkbox" data-path="suspense.portal" ${s.portal ? raw('checked') : ''}> Aussi sur le portail des joueurs (téléphones)</label></div>
      <div class="row between" style="gap:.75rem"><p class="hint" style="margin:0;flex:1"><b>${status}</b> Vous voyez toujours le classement ici.</p>
      ${s.revealed ? html`<button class="btn ghost sm" data-act="suspense-hide">Re-masquer</button>` : html`<button class="btn ok" data-act="suspense-reveal">Dévoiler le classement</button>`}</div>` : ''}
  </div>`;
}

async function editTeam(ctx, x) {
  const r = await modal({
    title: x ? `Modifier « ${x.name} »` : 'Nouvelle équipe',
    body: html`<label class="f">Nom de l’équipe<input type="text" name="name" required maxlength="40" value="${x?.name || ''}"></label>
      <div class="grid2"><label class="f">Capitaine<input type="text" name="captain" value="${x?.captain || ''}"></label><label class="f">Téléphone<input type="tel" name="phone" value="${x?.phone || ''}"></label></div>
      <div class="grid2"><label class="f">E-mail<input type="text" inputmode="email" autocomplete="off" name="email" value="${x?.email || ''}"></label><label class="f">Niveau<select name="level">${[[1, '1 · Confirmé'], [2, '2 · Intermédiaire'], [3, '3 · Débutant']].map(([v, l]) => html`<option value="${v}" ${(x?.level || 2) === v ? raw('selected') : ''}>${l}</option>`)}</select></label></div>
      <label class="f">Joueurs <span class="hint">Un par ligne</span><textarea name="players" rows="4">${(x?.players || []).join('\n')}</textarea></label>
      <fieldset class="hcapset"><legend>Handicap au classement</legend>
        <div class="grid2"><label class="f">Points <span class="hint">−3 retire 3 points, +2 en ajoute 2</span><input type="number" name="handicap" step="1" min="-999" max="999" inputmode="numeric" value="${+x?.handicap || 0}"></label>
        <label class="f">Motif <span class="hint">Affiché sous le classement</span><input type="text" name="handicapReason" maxlength="60" placeholder="Ex. retard, carton, fair-play" value="${x?.handicapReason || ''}"></label></div>
        <p class="hint" style="margin:0">S’ajoute aux points gagnés en match : le total peut devenir négatif. 0 pour aucun handicap.</p></fieldset>
      <label class="f">Malus de départ par set <span class="hint">Ex. 3 pour une équipe sans fille : chaque set démarre à −3. 0 pour aucun.</span><input type="number" name="setMalus" step="1" min="0" max="20" inputmode="numeric" value="${setMalusOf(ctx.t, x?.id) || 0}"></label>`,
    ok: x ? 'Enregistrer' : 'Ajouter l’équipe',
  });
  if (!r) return;
  const data = { name: r.name.trim(), captain: r.captain, phone: r.phone, email: r.email, level: +r.level, players: r.players.split('\n').map((s) => s.trim()).filter(Boolean), handicap: Math.max(-999, Math.min(999, Math.round(+r.handicap || 0))), handicapReason: (r.handicapReason || '').trim().slice(0, 60), setMalus: Math.max(0, Math.min(20, Math.round(+r.setMalus || 0))) };
  await save(ctx, (d) => {
    if (d.teams.some((y) => y.id !== x?.id && y.name.toLowerCase() === data.name.toLowerCase())) throw new Error('Ce nom d’équipe existe déjà');
    if (x) {
      const y = d.teams.find((z) => z.id === x.id);
      const key = (y.playerIds || []).slice().sort().join(',');
      const dt = key && d.draft?.teams?.find((z) => Array.isArray(z.ids) && z.ids.slice().sort().join(',') === key);
      if (dt && !d.draft.teams.some((z) => z !== dt && String(z.name).toLowerCase() === data.name.toLowerCase())) dt.name = data.name;
      Object.assign(y, data);
    }
    else {
      const full = d.teams.filter((y) => y.status === 'confirmed').length >= d.registration.maxTeams;
      d.teams.push(makeTeam(data.name, { ...data, status: full ? 'waitlist' : 'confirmed', payment: d.registration.fee ? 'unpaid' : 'free' }));
    }
  }, x ? 'Équipe modifiée' : 'Équipe ajoutée');
  ctx.rerender();
}

/**
 * Saisie express : tous les scores d'une rotation sur un seul écran (scores notés sur papier, pas de
 * téléphone sur les terrains). Entrée passe à la case suivante ; une ligne laissée vide n'est pas touchée.
 */
async function quickScores(ctx, slot) {
  const { t, resolved } = ctx;
  const ms = t.matches.filter((m) => m.slot === slot && m.status !== 'bye' && !resolved[m.id]?.skip)
    .filter((m) => { const s = sides(t, m, resolved); return s.a && s.b && s.a !== BYE && s.b !== BYE; })
    .sort((a, b) => t.courts.findIndex((c) => c.id === a.courtId) - t.courts.findIndex((c) => c.id === b.courtId));
  if (!ms.length) return toast('Les équipes de cette rotation ne sont pas encore connues', 'err');
  const nSetsOf = (m) => { const sc = scoringFor(t, m); return sc.mode === 'time' || sc.setsToWin === 1 ? 1 : sc.setsToWin * 2 - 1; };
  const r = await modal({
    title: `Saisie express · ${slotTitle(t, slot)}`,
    wide: true,
    ok: 'Enregistrer les scores',
    body: html`<p class="hint" style="margin:0">Tapez les scores à la suite : <b>Entrée</b> passe à la case suivante. Une ligne vide n’est pas modifiée.</p>
      <div class="qs">${ms.map((m) => {
        const s = sides(t, m, resolved), c = t.courts.find((x) => x.id === m.courtId), n = nSetsOf(m);
        return html`<div class="qs-row" style="--c:${c?.color}"><span class="qs-court">${c?.name.replace(/^Terrain\s*/i, 'T')} ${sportIcon(c)}</span>
          <span class="qs-a">${s.nameA}</span>
          <span class="qs-sets">${Array.from({ length: n }, (_, i) => html`<span class="qs-set"><input type="number" min="-99" max="999" inputmode="numeric" name="${m.id}|${i}|0" value="${m.status === 'done' ? m.sets?.[i]?.[0] ?? '' : ''}" placeholder="${m.status === 'live' ? m.sets?.[i]?.[0] ?? '' : ''}" aria-label="${s.nameA}${n > 1 ? ` set ${i + 1}` : ''}"><i>–</i><input type="number" min="-99" max="999" inputmode="numeric" name="${m.id}|${i}|1" value="${m.status === 'done' ? m.sets?.[i]?.[1] ?? '' : ''}" placeholder="${m.status === 'live' ? m.sets?.[i]?.[1] ?? '' : ''}" aria-label="${s.nameB}${n > 1 ? ` set ${i + 1}` : ''}"></span>`)}</span>
          <span class="qs-b">${s.nameB}</span>${m.status === 'done' ? html`<span class="pill ok small">déjà saisi</span>` : m.status === 'live' ? html`<span class="pill live small">en cours</span>` : ''}</div>`;
      })}</div>`,
    onOpen(d) {
      const inputs = [...d.querySelectorAll('.qs input')];
      inputs.find((i) => i.value === '')?.focus();
      d.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
        const i = inputs.indexOf(e.target);
        if (i >= 0 && i < inputs.length - 1) { e.preventDefault(); inputs[i + 1].focus(); inputs[i + 1].select(); }
      });
    },
  });
  if (!r) return;
  const updates = {};
  for (const m of ms) {
    const sets = [];
    for (let i = 0; i < nSetsOf(m); i++) {
      const a = r[`${m.id}|${i}|0`], b = r[`${m.id}|${i}|1`];
      if (a === '' && b === '') continue;
      sets.push([Math.max(-99, +a || 0), Math.max(-99, +b || 0)]);
    }
    if (sets.length) updates[m.id] = sets;
  }
  const ids = Object.keys(updates);
  if (!ids.length) return toast('Aucun score saisi');
  const ties = ms.filter((m) => updates[m.id] && m.phase === 'bracket' && !m.tieWinner && (() => { const x = { ...m, sets: updates[m.id], status: 'done' }; return matchResult(x, scoringFor(t, m)).winner === 'D'; })());
  await save(ctx, (d) => {
    for (const id of ids) {
      if (ties.some((m) => m.id === id)) continue;
      const x = d.matches.find((y) => y.id === id);
      x.sets = updates[id]; x.status = 'done'; x.validated = true; x.submittedBy = 'Organisation';
      x.finishedAt ??= new Date().toISOString();
      if (x.timer?.running) x.timer = { ...x.timer, running: false, elapsed: x.timer.elapsed + Math.max(0, Date.now() - x.timer.since), since: Date.now() };
    }
  }, null);
  toast(`${plural(ids.length - ties.length, 'score enregistré', 'scores enregistrés')}${ties.length ? ` · ${plural(ties.length, 'match')} de phase finale à égalité : choisissez le vainqueur avec « Modifier »` : ''}`, ties.length ? '' : 'ok');
  ctx.rerender();
}

async function editScore(ctx, m) {
  const { t, resolved } = ctx;
  const s = sides(t, m, resolved);
  const sc = scoringFor(t, m);
  const nSets = sc.mode === 'time' ? 1 : sc.setsToWin * 2 - 1;
  const sets = Array.from({ length: nSets }, (_, i) => m.sets?.[i] || ['', '']);
  const r = await modal({
    title: `${s.nameA} – ${s.nameB}`,
    body: html`<p class="hint" style="margin:0">${sc.mode === 'time' ? `Match au temps (${sc.durationMin} min)` : `${sc.setsToWin} set${sc.setsToWin > 1 ? 's' : ''} gagnant${sc.setsToWin > 1 ? 's' : ''} de ${sc.pointsPerSet}${sc.setsToWin > 1 ? `, set décisif à ${sc.tiebreakPoints}` : ''}`}</p>
      ${sets.map((st, i) => html`<div class="setinput"><span class="small muted" style="width:52px">${sc.mode === 'time' ? 'Score' : `Set ${i + 1}`}</span><input type="number" min="-99" name="a${i}" value="${st[0]}" aria-label="${s.nameA} set ${i + 1}"><span>–</span><input type="number" min="-99" name="b${i}" value="${st[1]}" aria-label="${s.nameB} set ${i + 1}"><span></span></div>`)}
      ${m.phase === 'bracket' ? html`<label class="f">En cas d’égalité, vainqueur<select name="tie"><option value="">—</option><option value="A" ${m.tieWinner === 'A' ? raw('selected') : ''}>${s.nameA}</option><option value="B" ${m.tieWinner === 'B' ? raw('selected') : ''}>${s.nameB}</option></select></label>` : ''}
      <label class="f">Forfait<select name="forfeit"><option value="">Aucun</option><option value="A" ${m.forfeit === 'A' ? raw('selected') : ''}>${s.nameA} déclare forfait</option><option value="B" ${m.forfeit === 'B' ? raw('selected') : ''}>${s.nameB} déclare forfait</option></select></label>
      <label class="f">État<select name="status"><option value="done" ${m.status !== 'live' ? raw('selected') : ''}>Terminé</option><option value="live" ${m.status === 'live' ? raw('selected') : ''}>En cours</option><option value="scheduled">À venir (effacer)</option></select></label>`,
    ok: 'Enregistrer le score',
  });
  if (!r) return;
  const newSets = sets.map((_, i) => [r[`a${i}`], r[`b${i}`]]).filter(([a, b]) => a !== '' || b !== '').map(([a, b]) => [+a || 0, +b || 0]);
  await save(ctx, (d) => {
    const x = d.matches.find((y) => y.id === m.id);
    x.sets = r.status === 'scheduled' ? [] : newSets;
    x.status = r.status;
    x.tieWinner = r.tie || null;
    x.forfeit = r.forfeit || null;
    x.validated = true;
    if (r.status === 'done') x.finishedAt ??= new Date().toISOString();
    x.submittedBy = 'Organisation';
  }, 'Score enregistré');
  ctx.rerender();
}

function importTeams(ctx, text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const sep = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length ? ';' : lines[0].includes('\t') ? '\t' : ',';
  const rows = lines.map((l) => l.split(sep).map((c) => c.replace(/^"|"$/g, '').trim()));
  const head = rows[0].map((h) => h.toLowerCase());
  const col = (...names) => head.findIndex((h) => names.some((n) => h.includes(n)));
  const hasHead = col('équipe', 'equipe', 'nom', 'team') >= 0;
  const iName = hasHead ? col('équipe', 'equipe', 'nom', 'team') : 0;
  const iCap = hasHead ? col('capitaine', 'captain', 'responsable') : -1;
  const iMail = hasHead ? col('mail') : -1;
  const iTel = hasHead ? col('tél', 'tel', 'phone', 'portable') : -1;
  const iLvl = hasHead ? col('niveau', 'level') : -1;
  const iPl = hasHead ? col('joueur', 'player') : -1;
  const data = rows.slice(hasHead ? 1 : 0).filter((r) => r[iName]);
  save(ctx, (d) => {
    for (const r of data) {
      if (d.teams.some((x) => x.name.toLowerCase() === r[iName].toLowerCase())) continue;
      d.teams.push(makeTeam(r[iName], { captain: r[iCap] || '', email: r[iMail] || '', phone: r[iTel] || '', level: +r[iLvl] || 2, players: iPl >= 0 ? r.slice(iPl).filter(Boolean) : [], payment: d.registration.fee ? 'unpaid' : 'free' }));
    }
  }, `${plural(data.length, 'équipe importée', 'équipes importées')}`).then(() => ctx.rerender());
}

const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
function teamsCsv(t) {
  const head = ['Équipe', 'Capitaine', 'E-mail', 'Téléphone', 'Niveau', 'Statut', 'Paiement', 'Arrivée', 'PIN', 'Référence', 'Joueurs'];
  const rows = t.teams.map((x) => [x.name, x.captain, x.email, x.phone, x.level, x.status, x.payment, x.checkedIn ? 'oui' : 'non', x.pin, x.ref || '', (x.players || []).join(', ')]);
  return '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n');
}

/** Classeur Excel (format XML 2003, lisible par Excel, LibreOffice et Numbers) avec 3 feuilles. */
function excelExport(ctx) {
  const { t, resolved, standings } = ctx;
  const x = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cell = (v) => (typeof v === 'number' ? `<Cell><Data ss:Type="Number">${v}</Data></Cell>` : `<Cell><Data ss:Type="String">${x(v)}</Data></Cell>`);
  const sheet = (name, rows) => `<Worksheet ss:Name="${x(name)}"><Table>${rows.map((r, i) => `<Row${i === 0 ? ' ss:StyleID="h"' : ''}>${r.map(cell).join('')}</Row>`).join('')}</Table></Worksheet>`;
  const teams = [['Équipe', 'Capitaine', 'E-mail', 'Téléphone', 'Niveau', 'Statut', 'Paiement', 'Arrivée', 'Joueurs'], ...t.teams.map((y) => [y.name, y.captain, y.email, y.phone, y.level, y.status, y.payment, y.checkedIn ? 'oui' : 'non', (y.players || []).join(', ')])];
  const matches = [['Heure', 'Terrain', 'Sport', 'Phase', 'Équipe A', 'Équipe B', 'Score', 'Détail', 'Vainqueur', 'Arbitre', 'État'], ...t.matches.filter((m) => m.status !== 'bye').sort((a, b) => a.slot - b.slot).map((m) => {
    const s = sides(t, m, resolved);
    const c = t.courts.find((y) => y.id === m.courtId);
    const sc = scoreText(t, m);
    return [matchTime(t, m), c?.name || '', c ? SPORTS[c.sport]?.label : '', m.phase === 'pool' ? (m.pool ? `Poule ${m.pool}` : '') : m.label, s.nameA, s.nameB, sc.main, sc.detail, s.winner ? teamName(t, s.winner) : '', m.referee ? teamName(t, m.referee) : '', ({ scheduled: 'À venir', live: 'En cours', done: 'Terminé' })[m.status]];
  })];
  const rank = [['Poule', 'Rang', 'Équipe', 'Points', 'Joués', 'V', 'N', 'D', 'Sets +', 'Sets -', 'Points +', 'Points -']];
  for (const [L, rows] of Object.entries(standings)) for (const r of rows) rank.push([L, r.rank, teamName(t, r.team), r.rankPts, r.played, r.won, r.drawn, r.lost, r.setsFor, r.setsAgainst, r.ptsFor, r.ptsAgainst]);
  return `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles><Style ss:ID="h"><Font ss:Bold="1"/></Style></Styles>
${sheet('Équipes', teams)}${sheet('Matchs', matches)}${sheet('Classements', rank)}</Workbook>`;
}

/** Règles du jeu affichées sur chaque terrain : un modèle par sport, réécrit si besoin. */
function gameRulesCard(t) {
  const sports = playedSports(t);
  return html`<form class="card stack" data-nosubmit>
    <div class="row between"><h2 style="margin:0">Règles du jeu sur les terrains</h2><div class="row"><a class="btn ghost sm" href="#/live/${t.id}?regles=1" target="_blank">Afficher sur le grand écran</a><a class="btn ghost sm" href="#/print/${t.id}/jeu" target="_blank">Imprimer une affiche par terrain</a></div></div>
    <p class="hint" style="margin:0">Un rappel des règles s’affiche sur la feuille de match du terrain, dans le portail des joueurs et sur les affiches. Choisissez un modèle, ou réécrivez les règles à votre façon (une règle par ligne).</p>
    ${sports.map((sp) => {
      const r = gameRulesFor(t, sp);
      const presets = GAME_RULES[sp] || GAME_RULES.autre;
      return html`<div class="card flat stack" style="gap:.6rem">
        <div class="row between"><b>${sportIcon(sp)} ${SPORTS[sp]?.label || sp}</b>${r.custom ? html`<span class="pill">Texte du club</span>` : ''}</div>
        ${presets.length > 1 ? html`<label class="f">Modèle<select data-path="gameRules.${sp}.preset">${presets.map((p) => html`<option value="${p.id}" ${r.preset === p.id ? raw('selected') : ''}>${p.label}</option>`)}</select></label>` : ''}
        <label class="f">Règles <span class="hint">une par ligne</span><textarea data-path="gameRules.${sp}.text" rows="${Math.min(10, r.lines.length + 1)}" maxlength="3000">${r.lines.join('\n')}</textarea></label>
        ${r.custom ? html`<div><button type="button" class="linkbtn small" data-act="rules-reset" data-sport="${sp}">Revenir au modèle « ${(presets.find((p) => p.id === r.preset) || presets[0]).label} »</button></div>` : ''}
      </div>`;
    })}
  </form>`;
}
