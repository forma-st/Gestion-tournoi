import { store } from '../store.js';
import { netBadge } from './shell.js';
import { activeSponsors, html, euros, sides, matchTime, teamName, sportOf, scoreText, clubMark, $ } from '../ui.js';
import { qrSvg } from '../qr.js';
import { slotTime, finalPodium, currentSlot, scoringFor, slotTitle, SPORTS, rankingSuspense, isFinalsSlot, earlyRanking } from '../engine.js';
import { isMelee, meleeStandings } from '../formats/melee.js';
import { courtsInPlay, courtTile, focusSlot, hcap, startTimers, watchHorn, soundButton, onSoundClick, rulesStrip } from './components.js';
import { unlock, soundWanted } from '../sound.js';
import { charityOf, charityShown } from './charity.js';
import { tournamentRules, appSteps, hasStarted, gameRulesFor, playedSports } from '../rules.js';
import { sportIcon, ruleIcon } from '../icons.js';
import { meterBar, tracker, reveal } from '../charts.js';
import { filRougeOn } from '../money.js';
import { moduleScenes, moduleTakeover } from '../modules/scenes.js';
import { overlayBar, tickOverlays } from './overlays.js';

let panelIdx = 0;
let welcomeIdx = 0;
let rotTimer = null;
// Le dernier contexte affiché : la rotation des panneaux redessine avec les données les plus fraîches.
// Le minuteur n'est PAS relancé à chaque mise à jour (sinon, un point marqué toutes les quelques
// secondes empêchait le panneau de changer : le classement n'apparaissait presque jamais).
let rotCtx = null, rotKind = null;
function keepRotating(ctx, kind, ms, step) {
  rotCtx = ctx;
  if (rotTimer && rotKind === kind) return;
  clearInterval(rotTimer);
  rotKind = kind;
  rotTimer = setInterval(() => { step(); rotCtx?.repaint(); }, ms);
}

export async function view(ctx) {
  const { t } = ctx;
  const only = ctx.route.query.terrain;
  // Poules autonomes (une poule par terrain, jeu aux points) : chaque terrain avance à son rythme,
  // l'écran montre donc le match en cours ou le prochain de chaque terrain, sans notion de rotation commune.
  const autonomous = isAutonomous(t);
  const fs = autonomous ? null : focusSlot(t);
  const fsMatches = fs == null ? [] : t.matches.filter((m) => m.slot === fs && m.status !== 'bye' && !ctx.resolved?.[m.id]?.skip);
  const fsLive = fsMatches.some((m) => m.status === 'live' || m.status === 'done');
  const used = new Set(fsMatches.map((m) => m.courtId));
  const courts = only ? t.courts.filter((c) => c.id === only) : fs != null && used.size ? t.courts.filter((c) => c.active !== false && used.has(c.id)) : courtsInPlay(ctx);
  const panels = buildPanels(ctx, await moduleScenes(ctx));
  const take = only ? null : await moduleTakeover(ctx);
  const p = panels[panelIdx % panels.length];
  const ch = charityShown(t) ? charityOf(t) : null;
  const last = t.matches.filter((m) => m.status === 'done' && m.finishedAt).sort((a, b) => b.finishedAt.localeCompare(a.finishedAt)).slice(0, 4);
  const ann = (t.announcements || []).at(-1);
  const annFresh = ann && Date.now() - new Date(ann.at).getTime() < 15 * 60000;
  const portal = `${store.baseUrl()}#/t/${t.id}`;
  // Règles du jeu de chaque sport, en grand (?regles=1)
  if (ctx.route.query.regles === '1') return rulesScreen(ctx);
  // Avant le premier match (ou ?accueil=1) : écran d'accueil avec les règles et le mode d'emploi
  // (le lien « écran d'accueil » bascule tout seul sur les terrains dès le lancement de la 1re rotation)
  if (!hasStarted(t) && ctx.route.query.accueil !== '0' && !only) return welcome(ctx, portal);
  return {
    title: `${t.name} · grand écran`,
    bodyClass: 'tv',
    html: html`<div class="tvwrap">
      <header class="tvhead"><span class="tvmark">${clubMark(t)}</span><h1>${t.name}</h1>
        ${ch ? html`<div style="min-width:26vw"><div style="font-size:1.8vh;opacity:.75">${t.charity.label}${ch.goal ? ` · objectif ${euros(ch.goal)}` : ''}${ch.pledgeOn ? ` · ${ch.points} points = ${euros(ch.pledge)}` : ''}</div><div class="num" style="font-size:4.4vh;color:var(--ball)">${euros(ch.total)}</div>${ch.goal ? html`<div class="places"><i style="width:${ch.pct}%"></i></div>` : ''}</div>` : ''}
        ${autonomous ? html`<div style="text-align:right;font-size:2vh;opacity:.8">Poules autonomes<br>chaque terrain à son rythme</div>` : rotClock(t)}<span class="clock" data-clock></span><span class="tvstatus">${netBadge()}${soundButton('tvsound')}</span></header>
      <div class="tvmain" style="${only ? 'grid-template-columns:1fr' : ''}">
        <section class="tvplay" aria-label="Terrains">
          ${fs != null && !only ? html`<div class="tvsect ${fsLive ? 'now' : 'soon'}"><b>${fsLive ? 'En cours' : 'Prochaine rotation'}</b><span>${slotTitle(t, fs)}</span><span class="num">${slotTime(t, fs)}</span>${fsLive ? html`<span class="tvsect-n">${fsMatches.filter((m) => m.status === 'done').length}/${fsMatches.length} terminés</span>` : ''}${tvTracker(t, fs)}</div>` : ''}
          <div class="tvcourts">${courts.map((c) => courtTile(ctx, c, { big: true, slot: only ? null : fs, qr: c.token || t.openScoring ? qrSvg(`${store.baseUrl()}#/court/${t.id}/${c.id}${c.token ? `?k=${c.token}` : ''}`) : '' }))}</div>
          ${only ? '' : nextBand(ctx, fs, fsLive)}
        </section>
        ${only ? '' : html`<section class="tvside fade-in" aria-live="polite">${overlayBar(t)}<h2>${p.title}</h2><div style="flex:1;min-height:0;overflow:hidden">${p.body}</div>
          <div class="row" style="gap:1.6vw;margin-top:1.2vh;align-items:center;flex-wrap:nowrap;background:#fff;color:var(--ink);border-radius:1.2vh;padding:1.2vh 1.2vw"><div style="width:19vh;flex:none">${qrSvg(portal)}</div><div style="font-size:2.3vh;line-height:1.3;flex:1;min-width:0"><b style="font-size:2.8vh;font-family:var(--display)">Vos matchs sur votre téléphone</b><br>Scannez, puis « ${isMelee(t) ? 'Je suis un joueur' : 'Je suis une équipe'} »</div></div></section>`}
      </div>
      <footer class="tvticker">${annFresh ? html`<b class="tvann">Annonce</b><span>${ann.text}</span>`
        : last.length ? html`<b>Derniers résultats</b>${last.map((m) => { const s = sides(t, m, ctx.resolved); return html`<span>${s.nameA} <b class="num">${scoreText(t, m).main}</b> ${s.nameB}</span>`; })}`
        : html`<span>Bienvenue ! Les scores s’affichent ici en direct.</span>`}
        ${activeSponsors(t).length ? html`<span class="spacer"></span><span class="tvsponsors"><span style="opacity:.7">Merci à</span>${activeSponsors(t).map((s) => (s.logo ? html`<img src="${s.logo}" alt="${s.name}">` : html`<b>${s.name}</b>`))}</span>` : ''}</footer>
      ${take ? take.html : ''}
    </div>`,
    mount(root) {
      flagFreshCourts(root, t.id);
      const stopOv = tickOverlays(root, () => ctx.repaint());
      const stopTake = take ? take.mount(root, () => ctx.repaint()) : () => {};
      reveal($('.tvside', root), `tv:${t.id}:${panelIdx}`);
      const stopTimers = startTimers(root);
      const stopHorn = watchHorn(t);
      if (soundWanted()) unlock(); // déjà autorisé sur cet écran : on réarme si le navigateur le permet
      root.addEventListener('click', (e) => onSoundClick(e));
      const clock = () => { const el = $('[data-clock]', root); if (el) el.textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); };
      clock();
      // Une rotation à venir qui ne tient pas en entier est masquée plutôt que coupée
      requestAnimationFrame(() => {
        const box = $('.upblock', root)?.parentElement;
        if (!box) return;
        const lim = box.getBoundingClientRect().bottom;
        box.querySelectorAll('.upblock').forEach((b, i) => { if (i && b.getBoundingClientRect().bottom > lim + 1) b.style.display = 'none'; });
      });
      const h = setInterval(clock, 10000);
      // rotation des panneaux : on redessine avec les données déjà là (aucune requête réseau)
      keepRotating(ctx, 'tv', 12000, () => { panelIdx++; });
      // Sans serveur (mode autonome), on relit régulièrement le stockage local
      const poll = store.mode === 'local' ? setInterval(() => ctx.rerender(), 5000) : null;
      this.cleanup = () => { stopTimers(); stopHorn(); clearInterval(h); clearInterval(poll); stopOv(); stopTake(); };
      root.addEventListener('dblclick', () => { unlock(); document.documentElement.requestFullscreen?.().catch(() => {}); });
    },
  };
}

// Quitter l'écran TV arrête la rotation des panneaux
addEventListener('hashchange', () => { if (!location.hash.includes('/live/')) { clearInterval(rotTimer); rotTimer = null; rotCtx = null; } });

/** Grand écran : les règles du jeu de chaque sport joué, côte à côte. */
function rulesScreen(ctx) {
  const { t } = ctx;
  const sports = playedSports(t);
  return {
    title: `${t.name} · règles du jeu`,
    bodyClass: 'tv',
    html: html`<div class="tvwrap" style="grid-template-rows:auto 1fr">
      <header class="tvhead"><span class="tvmark">${clubMark(t)}</span><h1>Les règles du jeu</h1><span class="clock" data-clock></span></header>
      <div class="tvgamerules" style="--n:${Math.min(3, sports.length) || 1}">${sports.map((sp) => {
        const r = gameRulesFor(t, sp);
        const courts = t.courts.filter((c) => c.active !== false && c.sport === sp);
        return html`<section class="tvside"><h2>${sportIcon(sp)} ${SPORTS[sp]?.label || sp}</h2>
          <p class="tvgr-courts">${courts.map((c) => html`<span class="tvgr-court" style="--c:${c.color}">${c.name}</span>`)} <span>${r.label}</span></p>
          <ul class="tvgr-list">${r.lines.map((l) => html`<li>${l}</li>`)}</ul>
          ${r.score ? html`<p class="tvgr-score"><b>Au score :</b> ${r.score}</p>` : ''}</section>`;
      })}</div></div>`,
    mount(root) {
      clearInterval(rotTimer); rotTimer = null; // pas de défilement hérité de l'écran principal
      const clock = () => { const el = $('[data-clock]', root); if (el) el.textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); };
      clock();
      const h = setInterval(clock, 10000);
      this.cleanup = () => clearInterval(h);
      root.addEventListener('dblclick', () => document.documentElement.requestFullscreen?.().catch(() => {}));
    },
  };
}

/** Écran d'accueil (avant le début) : règles du tournoi, mode d'emploi en 4 étapes, très grand QR du portail. */
function welcome(ctx, portal) {
  const { t } = ctx;
  const rules = tournamentRules(t);
  const steps = appSteps(t);
  const up = upcomingBody(ctx, 3);
  // alternance : les équipes d'abord, puis les premiers matchs, puis les règles
  const panels = [t.teams.some((x) => x.status === 'confirmed') && 'teams', up && 'matches', 'rules'].filter(Boolean);
  const panel = panels[welcomeIdx % panels.length];
  return {
    title: `${t.name} · bienvenue`,
    bodyClass: 'tv',
    html: html`<div class="tvwrap" style="grid-template-rows:auto 1fr">
      <header class="tvhead"><span class="tvmark">${clubMark(t)}</span><h1>Bienvenue au ${t.name}</h1>
        <div style="text-align:right;font-size:2.2vh;opacity:.85">Premier match à<br><b class="num" style="font-size:4vh;color:var(--ball)">${t.startTime}</b></div><span class="clock" data-clock></span></header>
      <div class="welcome">
        ${panel === 'teams' ? teamsPanel(t)
        : panel === 'matches' ? html`<section class="tvside fade-in"><h2>Les premiers matchs</h2><div style="flex:1;min-height:0;overflow:hidden">${up}</div></section>`
        : html`<section class="tvside fade-in"><h2>Les règles du tournoi</h2>
          <div class="wrules">${rules.filter((r) => r.title !== 'À savoir').map((r) => html`<div><span class="wic">${ruleIcon(r)}</span><div><b>${r.title}</b><p>${r.text}</p></div></div>`)}</div></section>`}
        <section class="tvside"><h2>Comment ça marche ?</h2>
          <div class="wqr"><div class="qr">${qrSvg(portal)}</div><div><b>Scannez ce QR code</b><br>avec l’appareil photo de votre téléphone</div></div>
          <ol class="wsteps">${steps.map((s) => html`<li><b>${s.title}</b><span>${s.text}</span></li>`)}</ol>
          ${t.infos ? html`<div class="wrules" style="margin-top:1.6vh"><div><span class="wic">ℹ️</span><div><b>À savoir</b><p>${t.infos}</p></div></div></div>` : ''}</section>
      </div>
    </div>`,
    mount(root) {
      const clock = () => { const el = $('[data-clock]', root); if (el) el.textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); };
      clock();
      // Une rotation à venir qui ne tient pas en entier est masquée plutôt que coupée
      requestAnimationFrame(() => {
        const box = $('.upblock', root)?.parentElement;
        if (!box) return;
        const lim = box.getBoundingClientRect().bottom;
        box.querySelectorAll('.upblock').forEach((b, i) => { if (i && b.getBoundingClientRect().bottom > lim + 1) b.style.display = 'none'; });
      });
      const h = setInterval(clock, 10000);
      const poll = store.mode === 'local' ? setInterval(() => ctx.rerender(), 5000) : null;
      // alternance premiers matchs / règles, avec les données déjà là (aucune requête réseau)
      if (panels.length > 1) keepRotating(ctx, 'welcome', 15000, () => { welcomeIdx++; });
      else { clearInterval(rotTimer); rotTimer = null; }
      this.cleanup = () => { clearInterval(h); clearInterval(poll); };
      root.addEventListener('dblclick', () => document.documentElement.requestFullscreen?.().catch(() => {}));
    },
  };
}

/** Écran d'accueil : les équipes (par poule quand il y en a), avec leurs joueurs, pour que chacun se repère. */
function teamsPanel(t) {
  const conf = t.teams.filter((x) => x.status === 'confirmed');
  const byId = Object.fromEntries(conf.map((x) => [x.id, x]));
  const all = Object.entries(t.pools || {}).filter(([, ids]) => ids.some((id) => byId[id]));
  const pools = all.length > 1 ? all : []; // championnat : une seule « poule », pas de regroupement
  const pin = t.format?.pinPoolsToCourts;
  const courts = t.courts.filter((c) => c.active !== false);
  const groups = pools.length ? pools.map(([L, ids], i) => ({ title: `Poule ${L}`, court: pin ? courts[i] : null, list: ids.map((id) => byId[id]).filter(Boolean) }))
    : [{ title: '', list: conf.slice().sort((a, b) => a.name.localeCompare(b.name, 'fr')) }];
  const n = conf.length;
  return html`<section class="tvside fade-in"><h2>Les équipes <span class="wt-n">${n} équipes</span></h2>
    <div class="wteams ${groups.length > 1 ? 'pooled' : ''} ${n > 10 ? 'dense' : n <= 8 ? 'roomy' : ''}">${groups.map((g) => html`<div class="wt-group">
      ${g.title ? html`<div class="wt-head" style="${g.court ? `--c:${g.court.color}` : ''}"><b>${g.title}</b>${g.court ? html`<span>${g.court.name}</span>` : ''}</div>` : ''}
      ${g.list.map((x) => html`<div class="wt-team"><b>${x.name}</b>${x.players?.length ? html`<span>${x.players.join(' · ')}</span>` : ''}</div>`)}</div>`)}</div></section>`;
}

/** Poules autonomes : une poule par terrain, jeu aux points, poules pas finies. Chaque terrain avance à son rythme. */
function isAutonomous(t) {
  return !!t.format?.pinPoolsToCourts && t.matches.some((m) => m.phase === 'pool' && m.status !== 'done' && m.status !== 'bye' && scoringFor(t, m).mode === 'points');
}

/** « Ensuite » en poules autonomes : la file de chaque terrain, après le match affiché sur sa tuile. */
function autonomousUpBody(ctx) {
  const { t, resolved } = ctx;
  const rows = t.courts.filter((c) => c.active !== false).map((c) => {
    const ms = t.matches.filter((m) => m.courtId === c.id && m.status === 'scheduled' && !resolved?.[m.id]?.skip).sort((a, b) => a.slot - b.slot);
    const live = t.matches.some((m) => m.courtId === c.id && m.status === 'live');
    return { c, list: ms.slice(live ? 0 : 1, (live ? 0 : 1) + 2) };
  }).filter((r) => r.list.length);
  if (!rows.length) return '';
  return html`${rows.map(({ c, list }) => html`<div class="upblock"><div class="uprot"><b>${c.name}</b><span class="num">ensuite</span></div>
    ${list.map((m) => { const s = sides(t, m, resolved); return html`<div class="up2"><span class="ccourt" style="--c:${c.color}">${c.name.replace(/^Terrain\s*/i, 'T')} ${sportIcon(c)}</span><span><b>${s.nameA}</b> – <b>${s.nameB}</b>${s.referee ? html`<br><small style="opacity:.65">Arbitre : ${teamName(t, s.referee)}</small>` : ''}</span></div>`; })}</div>`)}`;
}

/**
 * Un terrain qui passe au match suivant est mis en avant quelques secondes : les équipes appelées
 * le repèrent de loin. Rien au premier affichage (on ne sait pas encore ce qui est nouveau).
 */
const shownOnCourt = new Map();
let shownFor = null;
function flagFreshCourts(root, tid) {
  const first = shownFor !== tid;
  if (first) { shownOnCourt.clear(); shownFor = tid; }
  for (const el of root.querySelectorAll('.tvcourts .court[data-court]')) {
    const cid = el.dataset.court, mid = el.dataset.mid || '';
    const prev = shownOnCourt.get(cid);
    if (!first && prev && prev.mid !== mid && el.classList.contains('is-next')) shownOnCourt.set(cid, { mid, until: Date.now() + 12000 });
    else if (!prev || prev.mid !== mid) shownOnCourt.set(cid, { mid, until: 0 });
    const cur = shownOnCourt.get(cid);
    if (cur.until > Date.now()) {
      el.classList.add('fresh');
      setTimeout(() => el.classList.remove('fresh'), cur.until - Date.now());
    }
  }
}

function rotClock(t) {
  const slot = currentSlot(t);
  if (slot == null) return '';
  const m = t.matches.find((x) => x.slot === slot && x.status === 'live' && x.timer);
  if (!m) return html`<div style="text-align:right;font-size:2vh;opacity:.8">${slotTitle(t, slot)}<br>${slotTime(t, slot)}</div>`;
  return html`<div style="text-align:right"><div style="font-size:1.8vh;opacity:.75">${slotTitle(t, slot)}</div><div class="num" style="font-size:6vh;line-height:1;color:var(--ball)" data-timer="${JSON.stringify(m.timer)}" data-dur="${scoringFor(t, m).durationMin}">--:--</div></div>`;
}

/** Les prochaines rotations (2 au plus) : terrain, équipes, arbitre. Vide s'il n'y a plus de match à venir. */
function upcomingBody(ctx, nSlots = 2, after = -1) {
  const { t, resolved } = ctx;
  const up = t.matches.filter((m) => m.status === 'scheduled' && m.slot > after).sort((a, b) => a.slot - b.slot);
  if (!up.length) return '';
  const slots = [...new Set(up.map((m) => m.slot))].slice(0, nSlots);
  return html`${slots.map((sl) => html`<div class="upblock"><div class="uprot"><b>${slotTitle(t, sl)}</b><span class="num">${slotTime(t, sl)}</span></div>
      ${t.matches.filter((m) => m.slot === sl && m.status === 'scheduled').sort((a, b) => t.courts.findIndex((c) => c.id === a.courtId) - t.courts.findIndex((c) => c.id === b.courtId)).map((m) => {
        const s = sides(t, m, resolved); const c = t.courts.find((x) => x.id === m.courtId);
        return html`<div class="up2"><span class="ccourt" style="--c:${c?.color}">${c?.name.replace(/^Terrain\s*/i, 'T')} ${sportIcon(c)}</span><span><b>${s.nameA}</b> – <b>${s.nameB}</b>${s.referee ? html`<br><small style="opacity:.65">Arbitre : ${teamName(t, s.referee)}</small>` : ''}</span></div>`;
      })}</div>`)}`;
}

/** Bandeau « À suivre » : la rotation d'après, bien séparée des matchs en cours. */
function nextBand(ctx, fs, fsLive) {
  const { t, resolved } = ctx;
  if (fs == null) return '';
  const slots = [...new Set(t.matches.filter((m) => m.slot != null && m.status === 'scheduled').map((m) => m.slot))].sort((a, b) => a - b);
  const nx = slots.find((s) => (fsLive ? s > fs : s > fs));
  if (nx == null) return '';
  const ms = t.matches.filter((m) => m.slot === nx && m.status === 'scheduled' && !resolved?.[m.id]?.skip)
    .sort((a, b) => t.courts.findIndex((c) => c.id === a.courtId) - t.courts.findIndex((c) => c.id === b.courtId));
  return html`<div class="tvnext"><div class="tvsect soon"><b>À suivre</b><span>${slotTitle(t, nx)}</span><span class="num">${slotTime(t, nx)}</span></div>
    <div class="tvnext-list">${ms.map((m) => { const s = sides(t, m, resolved); const c = t.courts.find((x) => x.id === m.courtId); return html`<div class="tvnext-row" style="--c:${c?.color}"><span class="tvnext-court">${c?.name.replace(/^Terrain\s*/i, 'T')} ${sportIcon(c)}</span><span class="tvnext-teams"><b>${s.nameA}</b> – <b>${s.nameB}</b></span>${s.referee ? html`<span class="tvnext-ref">Arb. ${teamName(t, s.referee)}</span>` : ''}</div>`; })}</div></div>`;
}

/** Les rotations du tournoi en petits blocs (jouées, en cours, à venir) : on voit où on en est de la soirée. */
function tvTracker(t, fs) {
  const slots = [...new Set(t.matches.filter((m) => m.status !== 'bye' && m.slot != null).map((m) => m.slot))].sort((a, b) => a - b);
  if (slots.length < 3) return '';
  return html`<span class="tvtrk">${tracker(slots.map((k) => {
    const ms = t.matches.filter((m) => m.slot === k && m.status !== 'bye');
    const st = ms.every((m) => m.status === 'done') ? 'done' : k === fs ? 'live' : 'todo';
    return { state: isFinalsSlot(t, k) ? `final ${st}` : st, label: '', title: slotTitle(t, k) };
  }), { label: 'Rotations du tournoi' })}</span>`;
}

/** Scènes du panneau latéral : celles du noyau (prochains matchs, classements, phases finales…) puis celles des modules actifs. */
function buildPanels(ctx, extra = []) {
  const { t, resolved, standings } = ctx;
  const out = [];
  const secret = rankingSuspense(t).hidden;
  const podium = secret ? [] : finalPodium(t, resolved);
  if (secret) out.push({ title: 'Classement', body: html`<div class="tvsecret"><div class="tvsecret-mark" aria-hidden="true">?</div><p style="font-size:3.4vh;margin:2vh 0 1vh"><b>Le classement est secret</b></p><p style="font-size:2.3vh;opacity:.8;margin:0">${t.endedEarly ? 'Le tournoi est terminé : place à l’annonce des résultats.' : 'Suspense jusqu’à l’annonce des résultats. Tout se joue maintenant !'}</p></div>` });
  if (podium.length) out.push({ title: 'Podium', body: html`<div style="display:grid;gap:2vh;margin-top:2vh">${podium.map((id, i) => html`<div style="display:flex;gap:1.5vw;align-items:center"><span class="medal m${i + 1}" style="font-size:5vh">${i + 1}</span><span class="num" style="font-size:5vh">${teamName(t, id)}</span></div>`)}</div>` });

  // le bandeau sous les terrains montre déjà la rotation suivante : ce panneau montre celles d'après
  const fs = focusSlot(t);
  const shown = fs == null ? -1 : Math.max(fs, ...t.matches.filter((m) => m.status === 'scheduled' && m.slot > fs).map((m) => m.slot).sort((a, b) => a - b).slice(0, 1));
  const upBody = isAutonomous(t) ? autonomousUpBody(ctx) : upcomingBody(ctx, 2, shown);
  const upPanel = upBody ? { title: 'Ensuite', body: upBody, up: true } : null;

  // Brassage puis niveaux : dès que les poules de niveau sont formées, ce sont elles qu'on affiche
  // (le classement du brassage n'est plus d'actualité)
  const { standings2 = {}, poolDone = {} } = ctx;
  const phase1Over = Object.keys(t.pools || {}).length && Object.keys(t.pools).every((L) => poolDone[L]);
  const lvl = phase1Over && Object.keys(standings2).length;
  const tables = lvl ? Object.entries(standings2).map(([P, rows]) => [`Classement · niveau ${P.slice(1)}`, rows, true])
    : Object.entries(standings).map(([L, rows]) => [t.format.type === 'roundrobin' || t.format.type === 'swiss' ? 'Classement' : `Classement · poule ${L}`, rows, false]);
  if (isMelee(t) && !secret) {
    const rows = meleeStandings(t).filter((r) => r.played).slice(0, 10);
    if (rows.length) out.push({ title: 'Classement des joueurs', body: html`<table><thead><tr><th>#</th><th>Joueur</th><th class="n">Pts/m</th><th class="n">J</th><th class="n">V</th></tr></thead><tbody>${rows.map((r, i) => html`<tr style="--i:${i}"><td class="num">${r.rank}</td><td class="tvrk"><span class="tvrk-n">${r.name}</span></td><td class="n num" style="color:var(--ball)">${(Math.round(r.avg * 100) / 100).toLocaleString('fr-FR')}</td><td class="n">${r.played}</td><td class="n">${r.won}</td></tr>`)}</tbody></table>` });
  }
  if (t.endedEarly && !secret && !isMelee(t)) {
    const rows = earlyRanking(t).slice(0, 10);
    out.push({ title: 'Classement final', body: html`<table><thead><tr><th>#</th><th>Équipe</th><th class="n">Pts/m</th><th class="n">J</th><th class="n">V</th></tr></thead><tbody>${rows.map((r, i) => html`<tr style="--i:${i}"><td class="num">${r.rank}</td><td class="tvrk"><span class="tvrk-n">${teamName(t, r.team)}</span></td><td class="n num" style="color:var(--ball)">${r.played ? (Math.round(r.avgPts * 100) / 100).toLocaleString('fr-FR') : '–'}</td><td class="n">${r.played}</td><td class="n">${r.won}</td></tr>`)}</tbody></table>` });
  }
  for (const [title, rows, always] of secret || t.endedEarly ? [] : tables) {
    if (!always && !rows.some((r) => r.played)) continue;
    const top = rows.slice(0, 10);
    const lead = Math.max(0, ...top.map((r) => +r.rankPts || 0));
    out.push({ title, body: html`<table><thead><tr><th>#</th><th>Équipe</th><th class="n">Pts</th><th class="n">J</th><th class="n">V</th><th class="n">Diff</th></tr></thead><tbody>${top.map((r, i) => html`<tr style="--i:${i}"><td class="num">${r.rank}</td><td class="tvrk"><span class="tvrk-bar grow" style="--w:${lead > 0 ? Math.round((100 * Math.max(0, r.rankPts)) / lead) : 0}%"></span><span class="tvrk-n">${teamName(t, r.team)}</span></td><td class="n num" style="color:var(--ball)">${r.rankPts}${hcap(t, r)}</td><td class="n">${r.played}</td><td class="n">${r.won}</td><td class="n">${r.ptsFor - r.ptsAgainst > 0 ? '+' : ''}${r.ptsFor - r.ptsAgainst}</td></tr>`)}</tbody></table>` });
  }

  const br = t.matches.filter((m) => m.phase === 'bracket' && m.status !== 'bye' && !resolved[m.id]?.skip).sort((a, b) => a.slot - b.slot);
  if (br.length) out.push({ title: 'Phases finales', body: html`${br.slice(-8).map((m) => { const s = sides(t, m, resolved); const sc = scoreText(t, m); return html`<div class="up"><span class="num">${m.status === 'done' ? sc.main : matchTime(t, m)}</span><span></span><span><b style="${s.winner === s.a ? 'color:var(--ball)' : ''}">${s.nameA}</b> – <b style="${s.winner === s.b ? 'color:var(--ball)' : ''}">${s.nameB}</b> <span style="opacity:.6">· ${m.label}</span></span></div>`; })}` });

  const ch = charityShown(t) ? charityOf(t) : null;
  if (ch) {
    const miles = (filRougeOn(t.charity) ? t.charity.milestones || [] : []).filter((m) => m.amount);
    const cmax = Math.max(ch.goal || 0, ...miles.map((m) => +m.amount), ch.total, 1);
    out.push({ title: `Cagnotte ${t.charity.label || ''}`, body: html`<div class="num" style="font-size:${ch.goal || miles.length ? 6.5 : 8}vh;color:var(--ball);line-height:1"><span data-count="tvch" data-to="${ch.total}" data-fmt="eur">${euros(ch.total)}</span></div>
      ${ch.goal || miles.length ? html`<div class="tvmeter">${meterBar(ch.total, cmax, { big: true, marks: miles.map((m) => ({ at: +m.amount, label: m.label })), label: 'Progression de la cagnotte' })}${ch.goal ? html`<span>${Math.round(ch.pct)} % de ${euros(ch.goal)}</span>` : ''}</div>` : ''}
      ${ch.next ? html`<p style="font-size:2.3vh;margin:1vh 0">Prochain défi à <b style="color:var(--ball)">${euros(ch.next.amount)}</b> : ${ch.next.label}</p>` : ''}
      ${ch.reached.length ? html`<p style="font-size:1.9vh;opacity:.8;margin:0 0 1vh">✓ ${ch.reached.map((m) => m.label).join(' · ')}</p>` : ''}
      ${ch.pledgeOn ? html`<p style="font-size:2.1vh;margin:0 0 1vh">Chaque point = ${euros(t.charity.pointPledge)}${t.charity.pledgeSponsor ? ` (${t.charity.pledgeSponsor})` : ''} : ${ch.points} points, ${euros(ch.pledge)}</p>` : ''}
      <div class="row" style="gap:1.2vw;margin:1.2vh 0;align-items:center;flex-wrap:nowrap;background:#fff;color:var(--ink);border-radius:1.2vh;padding:1vh 1vw"><div style="width:13vh;flex:none">${qrSvg(`${store.baseUrl()}#/don/${t.id}`)}</div><div style="font-size:2.2vh;flex:1;min-width:0"><b style="font-family:var(--display);font-size:2.8vh">Scannez pour donner</b><br>Paiement au club, qui reverse au ${t.charity.label || 'profit de la cause'}</div></div>
      <div class="tvdon">${ch.feed.slice(0, ch.goal || miles.length ? 3 : 5).map((d) => html`<div><span>${d.name}${d.message ? html` <i style="opacity:.7">« ${d.message} »</i>` : ''}</span><b>${euros(d.amount)}</b></div>`)}</div>` });
  }
  out.push(...extra);
  const steps = appSteps(t);
  out.push({ title: 'Comment ça marche ?', body: html`<ol class="wsteps" style="font-size:2.1vh">${steps.map((s) => html`<li><b>${s.title}</b><span>${s.text}</span></li>`)}</ol>` });
  if (!upPanel && !out.length) out.push({ title: 'Bienvenue', body: html`<p style="font-size:2.4vh">Le tournoi commence à ${t.startTime}.</p>` });
  if (!upPanel) return out;
  // la rotation suivante est toujours visible sous les terrains : le panneau « prochains matchs » revient moins souvent
  return out.length ? [upPanel, ...out] : [upPanel];
}
