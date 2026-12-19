// Feuille de match sur téléphone : ouverte par le QR code d'un terrain ou depuis le portail.
import { store } from '../store.js';
import { html, raw, toast, modal, sides, matchTime, teamName, sportOf, phaseLabel, $, contrastInk, esc } from '../ui.js';
import { scoringFor, setFinished, setTarget, matchResult, liveResult, BYE, setStart } from '../engine.js';
import { fmtClock, gameRulesBox } from './components.js';
import { netBadge } from './shell.js';
import { clock, elapsedOf } from '../time.js';
import { glyph, sportIcon } from '../icons.js';

/** #/court/:id/:courtId?k=jeton : le match en cours (ou le prochain) sur ce terrain. */
const alarmed = new Set();

export async function courtView(ctx) {
  const { t, resolved } = ctx;
  const court = t.courts.find((c) => c.id === ctx.route.params[1]);
  if (ctx.route.query.k) sessionStorage.setItem(`rot:k:${court?.id}`, ctx.route.query.k);
  if (court && ctx.route.query.kiosque) localStorage.setItem(`rot:kiosk:${t.id}:${court.id}`, ctx.route.query.kiosque === '1' ? '1' : '');
  const kiosk = !!court && localStorage.getItem(`rot:kiosk:${t.id}:${court.id}`) === '1';
  if (!court) return { html: html`<main class="sheet"><div class="empty">Terrain introuvable.</div></main>` };
  const ms = t.matches.filter((m) => m.courtId === court.id && m.status !== 'bye').sort((a, b) => a.slot - b.slot);
  const ready = (m) => { const s = sides(t, m, resolved); return s.a && s.b && s.a !== BYE && s.b !== BYE; };
  // Poules autonomes (jeu aux points) : dès qu'un score est validé, le terrain enchaîne sur son prochain match
  // dont les deux équipes sont libres, sans attendre la rotation des autres terrains.
  const busy = new Set(t.matches.filter((x) => x.status === 'live' && x.courtId !== court.id).flatMap((x) => { const s = sides(t, x, resolved); return [s.a, s.b]; }));
  const free = (x) => { const s = sides(t, x, resolved); return !busy.has(s.a) && !busy.has(s.b); };
  const firstReady = ms.find((x) => x.status === 'scheduled' && ready(x));
  const m = ms.find((x) => x.status === 'live')
    || (firstReady && scoringFor(t, firstReady).mode === 'points' && !free(firstReady) ? ms.find((x) => x.status === 'scheduled' && ready(x) && free(x) && scoringFor(t, x).mode === 'points' && x.phase === firstReady.phase) : null)
    || firstReady;
  if (!m) {
    const waiting = ms.find((x) => x.status === 'scheduled');
    const ws = waiting && sides(t, waiting, resolved);
    return { title: court.name, bodyClass: kiosk ? 'kiosk' : '', mount: kiosk ? kioskMount : undefined, html: html`<main class="sheet"><div class="court ${contrastInk(court.color)}" style="--c:${court.color}"><div class="ch"><span>${court.name}</span><span>${sportIcon(court)} ${sportOf(court).label}</span></div><div class="idle">${waiting ? html`Le prochain match attend la fin des matchs précédents.${ws ? html`<br><b>${ws.nameA || '?'} – ${ws.nameB || '?'}</b> · ${matchTime(t, waiting)}` : ''}` : 'Plus de match prévu sur ce terrain.'}</div></div>${gameRulesBox(t, court.sport, { open: !kiosk })}
      ${kiosk ? kioskFoot(t, court) : html`<p style="text-align:center;margin-top:1rem"><a href="#/t/${t.id}">Voir tous les matchs et classements</a></p>`}</main>` };
  }
  return sheetFor(ctx, m, { token: sessionStorage.getItem(`rot:k:${court.id}`), court, kiosk });
}

/** #/match/:id/:matchId?k=jeton */
export async function matchView(ctx) {
  const { t } = ctx;
  const m = t.matches.find((x) => x.id === ctx.route.params[1]);
  if (!m) return { html: html`<main class="sheet"><div class="empty">Match introuvable.</div></main>` };
  if (ctx.route.query.k) sessionStorage.setItem(`rot:mk:${m.id}`, ctx.route.query.k);
  return sheetFor(ctx, m, { token: sessionStorage.getItem(`rot:mk:${m.id}`) });
}

/* ---------- Mode tablette (kiosque) : un appareil posé au bord du terrain ---------- */
let wakeLock = null;
async function keepAwake() {
  if (wakeLock && !wakeLock.released) return;
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && document.body.classList.contains('kiosk')) keepAwake(); });
/** Garde l'écran allumé tant que la tablette reste sur une vue terrain en mode kiosque. */
const releaseLater = () => setTimeout(() => { if (!document.body.classList.contains('kiosk')) { wakeLock?.release?.(); wakeLock = null; } }, 800);
function kioskMount() { keepAwake(); this.cleanup = releaseLater; }
const kioskFoot = (t, court) => html`<p class="kioskfoot small">Tablette du terrain ${court.name} · l’écran reste allumé · <a href="#/court/${t.id}/${court.id}?kiosque=0">Quitter le mode tablette</a></p>`;

/** Écran de victoire bref (2,5 s) après l'envoi du score, avant d'enchaîner sur le match suivant du terrain. */
function winFlash(winner, score) {
  const el = document.createElement('div');
  el.className = 'winflash';
  el.setAttribute('role', 'status');
  el.innerHTML = `<div><small>Score envoyé</small><b>${winner ? esc(winner) : 'Match nul'}</b>${winner ? '<span>remporte le match</span>' : ''}<em class="num">${esc(score)}</em><small>Le match suivant arrive…</small></div>`;
  document.body.append(el);
  const close = () => el.remove();
  el.addEventListener('click', close);
  setTimeout(close, 2600);
}

// État local de la feuille (survit aux mises à jour en direct)
let local = null;
let sendChain = Promise.resolve(); // envois de score faits l’un après l’autre

function sheetFor(ctx, m, { token, court, kiosk = false }) {
  const { t, resolved } = ctx;
  court ??= t.courts.find((c) => c.id === m.courtId);
  const s = sides(t, m, resolved);
  const sc = scoringFor(t, m);
  const role = store.role(t.id);
  const canTimer = store.isAdmin(t) || t.timerControl === 'players';
  const allowed = m.status !== 'cancelled' && (!!token || t.openScoring === true || store.isAdmin(t) || role?.role === 'volunteer' || (role?.role === 'team' && [s.a, s.b, s.referee].includes(role.teamId)));
  const start = setStart(t, s.a, s.b); // malus de départ de chaque set (0 en général)
  if (!local || local.id !== m.id) local = { id: m.id, sets: structuredClone(m.sets?.length ? m.sets : [start]), swapped: false, dirty: false, timer: m.timer || null };
  // Rien en cours sur ce téléphone : on reprend l'état du serveur (qui inclut les points marqués ailleurs)
  if (!local.dirty) { local.sets = structuredClone(m.sets?.length ? m.sets : [start]); local.sent = structuredClone(local.sets); local.timer = m.timer || null; }
  const sets = local.sets;
  const cur = sets.length - 1;
  const [pa, pb] = sets[cur];
  const res = liveResult(sc, sets);
  const finishedSet = sc.mode === 'points' && setFinished(sc, cur, pa, pb);
  const matchOver = sc.mode === 'points' && (res.setsA >= sc.setsToWin || res.setsB >= sc.setsToWin);
  const rules = sc.mode === 'time'
    ? `Match au temps : ${sc.durationMin} minutes${m.phase === 'bracket' ? ', un vainqueur obligatoire' : ', match nul possible'}`
    : `${sc.setsToWin > 1 ? `${sc.setsToWin} sets gagnants · ` : ''}set de ${setTarget(sc, cur)} points${sc.winBy2 !== false ? ', 2 points d’écart' : ''}${sc.cap ? `, plafond ${sc.cap}` : ''}`;
  const L = local.swapped ? 'B' : 'A', R = local.swapped ? 'A' : 'B';
  const name = (k) => (k === 'A' ? s.nameA : s.nameB);
  const pts = (k) => (k === 'A' ? pa : pb);
  const floor = (k) => (k === 'A' ? start[0] : start[1]);
  const setsWon = (k) => (k === 'A' ? res.setsA : res.setsB);
  const sendTo = { matchId: m.id, ...(token ? { token } : {}), ...(role?.pin ? { pin: role.pin } : {}) };

  const side = (k, cls) => html`<div class="side ${cls}">
    <div class="nm">${name(k)}${floor(k) ? html` <span class="malus" title="Malus de départ à chaque set">−${-floor(k)} par set</span>` : ''}</div>
    <button class="plus" data-act="plus" data-k="${k}" ${!allowed || m.status === 'done' || matchOver || finishedSet ? raw('disabled style="opacity:.55"') : ''} aria-label="Point pour ${name(k)}, score ${pts(k)}">${sc.mode === 'points' && sc.setsToWin > 1 ? html`<small>Sets ${setsWon(k)}</small>` : ''}${pts(k)}<span class="plus1">+1</span></button>
    <button class="minus" data-act="minus" data-k="${k}" ${!allowed || m.status === 'done' || pts(k) <= floor(k) ? raw('disabled') : ''} aria-label="Retirer un point à ${name(k)}">−1</button>
  </div>`;

  let banner = '';
  const fresh = m.status === 'scheduled' && pa === start[0] && pb === start[1] && sets.length <= 1;
  if (fresh && court) banner = html`<div class="callbar" role="status"><span class="cstate next">À venir</span><span>Appelez <b>${s.nameA}</b> et <b>${s.nameB}</b>${s.referee ? html` · arbitre <b>${teamName(t, s.referee)}</b>` : ''}</span></div>`;
  if (m.status === 'cancelled') banner = html`<div class="card" style="text-align:center"><b>Match annulé</b><br><span class="small">L’organisation a arrêté le tournoi avant la fin. Le classement final est sur le portail.</span></div>`;
  else if (m.status === 'done') banner = html`<div class="card" style="text-align:center;background:var(--win-bg)"><b>Match terminé et envoyé ✓</b><br><span class="small">${m.submittedBy ? `Saisi par ${m.submittedBy}` : ''}</span>${!court && m.courtId ? html`<p style="margin:.6rem 0 0"><a class="btn" href="#/court/${t.id}/${m.courtId}">Match suivant sur ce terrain</a></p>` : ''}</div>`;
  else if (matchOver) banner = html`<div class="next-step" style="justify-content:center;text-align:center"><b>${res.winner === 'A' ? s.nameA : s.nameB} remporte le match ${res.setsA}-${res.setsB}</b></div>`;
  else if (finishedSet) banner = html`<div class="next-step" style="justify-content:space-between"><b>Set gagné par ${pa > pb ? s.nameA : s.nameB}</b><button class="btn" data-act="next-set">Set suivant</button></div>`;

  const timerBlock = sc.mode === 'time' ? html`<div class="timer" data-dur="${sc.durationMin}"><div class="clock" data-clock>--:--</div>
    ${!canTimer && m.status !== 'done' ? html`<p class="small" style="margin:.4rem 0 0;opacity:.8">${local.timer ? (local.timer.running ? 'Chrono lancé par l’organisation' : 'Chrono en pause') : 'Le chrono démarre quand l’organisation lance la rotation'}</p>` : ''}
    ${canTimer && allowed && m.status !== 'done' ? html`<div class="row" style="justify-content:center;margin-top:.5rem"><button class="btn ball sm" data-act="timer-toggle">${local.timer?.running ? 'Pause' : local.timer?.elapsed ? 'Reprendre' : 'Lancer le chrono'}</button>${local.timer ? html`<button class="btn ghost sm" style="color:#fff;border-color:rgba(255,255,255,.3)" data-act="timer-reset">Remettre à zéro</button>` : ''}</div>` : ''}</div>` : '';

  return {
    title: `${s.nameA} – ${s.nameB}`,
    html: html`<main class="sheet"><h1 class="sr">Feuille de match : ${s.nameA} contre ${s.nameB}</h1>
      <div class="sheethead"><span class="pill cc" style="--c:${court?.color}">${sportIcon(court)} ${court?.name}</span><span class="muted small">${phaseLabel(t, m)} · ${matchTime(t, m)}</span><span class="spacer"></span><span class="sheetnet">${netBadge()}</span></div>
      <div class="rules"><span>${glyph('clipboard')} ${rules}${s.referee ? html`<br><span class="muted">Arbitre : <b>${teamName(t, s.referee)}</b></span>` : ''}</span></div>
      ${kiosk && s.referee && m.status !== 'done' ? html`<div class="kioskref"><span class="kr-tag">Arbitre</span><span><b>${teamName(t, s.referee)}</b>, à vous de tenir la tablette : touchez le score de l’équipe qui marque.</span></div>` : ''}
      ${timerBlock}
      ${sc.mode === 'time' && allowed && m.status !== 'done' ? html`<div class="timeup-msg" hidden>Temps écoulé : vérifiez le score puis touchez « Terminer le match ».</div>` : ''}
      ${sc.mode === 'points' && sets.length > 1 ? html`<div class="setstrip">${sets.map((x, i) => html`<span class="${i === cur ? 'cur' : ''}">${x[0]}-${x[1]}</span>`)}</div>` : ''}
      <div class="scorepad">${side(L, L === 'A' ? 'a' : 'b')}${side(R, R === 'A' ? 'a' : 'b')}</div>
      <div style="margin-top:12px">${banner}</div>
      ${allowed && m.status === 'scheduled' ? html`<p class="hint" style="text-align:center;margin:.6rem 0 0">Touchez le score d’une équipe à chaque point marqué : le match démarre au premier point.</p>` : ''}
      ${allowed ? '' : html`<div class="card" style="margin-top:1rem;text-align:center"><p><b>Lecture seule.</b> Scannez le QR code du terrain ou connectez-vous avec le code de votre équipe pour saisir le score.</p><a class="btn" href="#/t/${t.id}">Se connecter au portail</a></div>`}
      ${court ? gameRulesBox(t, court.sport) : ''}
      <div class="row sheetlinks"><button class="linkbtn small" data-act="swap">Inverser les côtés</button>${kiosk ? '' : html`<a class="small" href="#/t/${t.id}">Matchs et classements</a>`}</div>
      ${kiosk ? kioskFoot(t, court) : ''}
      ${allowed && m.status !== 'done' ? html`<div class="stickyspace" aria-hidden="true"></div><div class="stickyact">
        <button class="btn ${matchOver ? 'ball' : ''}" data-act="finish" ${sc.mode === 'points' && !matchOver ? raw('data-early="1"') : ''} ${m.status === 'scheduled' && !(pa + pb) ? raw('disabled') : ''}>Terminer le match</button>
      </div>` : ''}
    </main>`,
    keep: () => local?.busy,
    bodyClass: kiosk ? 'kiosk' : '',
    mount(root) {
      if (kiosk) keepAwake();
      // Chrono (matchs au temps)
      const tick = () => {
        const el = $('[data-clock]', root);
        if (!el) return;
        const dur = sc.durationMin * 60000;
        const tm = local.timer;
        const elapsed = elapsedOf(tm);
        const left = dur - elapsed;
        el.textContent = fmtClock(Math.max(0, left));
        el.parentElement.classList.toggle('over', left <= 0);
        const up = left <= 0 && !!tm && m.status !== 'done';
        const msg = $('.timeup-msg', root); if (msg) msg.hidden = !up;
        $('[data-act="finish"]', root)?.classList.toggle('pulse', up);
        // une seule alerte par chrono, même si la page est redessinée entre-temps (à chaque point marqué)
        const key = `${m.id}:${tm?.since}`;
        if (left <= 0 && tm?.running && !alarmed.has(key)) { alarmed.add(key); navigator.vibrate?.([400, 150, 400, 150, 400]); toast('Temps écoulé', 'ann'); }
      };
      tick();
      const h = setInterval(tick, 500);
      this.cleanup = () => { clearInterval(h); if (kiosk) releaseLater(); };

      /**
       * Envoi d'un score : chaque envoi part de ce que ce téléphone a envoyé juste avant (base → sets).
       * Le serveur additionne les écarts : deux téléphones sur le même match ne s'écrasent pas,
       * et un envoi rejoué après une coupure n'est jamais compté deux fois. Envois faits l'un après l'autre.
       */
      const sendNow = (extra = {}) => {
        const me = local;
        const run = () => {
          const sets = structuredClone(me.sets), base = me.sent;
          me.sent = structuredClone(sets);
          return store.submitScore(t.id, { ...sendTo, base, sets, status: m.status === 'scheduled' ? 'live' : m.status, timer: me.timer, ...extra });
        };
        const p = sendChain.then(run, run);
        sendChain = p.catch(() => {});
        return p;
      };
      const push = (extra = {}, now = false) => {
        const me = local;
        me.dirty = true;
        const n = (me.n = (me.n || 0) + 1);
        clearTimeout(me.pt); me.pt = null;
        me.extra = { ...(me.extra || {}), ...extra };
        const go = async () => {
          me.pt = null;
          const ex = me.extra || {}; me.extra = null;
          try {
            const r = await sendNow(ex);
            if (r?.queued && !me.warned) { me.warned = true; toast('Pas de réseau : les points sont gardés sur le téléphone et partiront dès le retour de la connexion'); }
          } catch (e) { toast(e.message, 'err'); me.n++; me.dirty = false; ctx.rerender(); return; }
          if (me.n === n && !me.pt) me.dirty = false;
        };
        if (now) return go();
        me.pt = setTimeout(go, 400);
      };

      root.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const k = b.dataset.k === 'A' ? 0 : 1;
        const wasDirty = local.dirty;
        local.dirty = true;
        const c = local.sets[local.sets.length - 1];
        switch (b.dataset.act) {
          case 'plus':
            c[k]++; navigator.vibrate?.(15);
            if (m.status === 'scheduled') m.status = 'live';
            ctx.repaint(); push(); break;
          case 'minus': if (c[k] > start[k]) { c[k]--; ctx.repaint(); push(); } break;
          case 'next-set': local.sets.push([...start]); ctx.repaint(); push(); break;
          case 'swap': local.swapped = !local.swapped; local.dirty = wasDirty; ctx.repaint(); break;
          case 'start':
            m.status = 'live';
            if (sc.mode === 'time' && !local.timer && canTimer) local.timer = { running: true, elapsed: 0, since: clock.now() };
            await push({ status: 'live' }, true); ctx.rerender(); break;
          case 'timer-toggle': {
            const tm = local.timer || { running: false, elapsed: 0, since: 0 };
            local.timer = tm.running ? { running: false, elapsed: tm.elapsed + clock.now() - tm.since, since: 0 } : { running: true, elapsed: tm.elapsed, since: clock.now() };
            if (m.status === 'scheduled') m.status = 'live';
            ctx.rerender(); push({}, true); break;
          }
          case 'timer-reset': local.timer = null; ctx.rerender(); push({}, true); break;
          case 'finish': {
            const r = matchResult({ sets: local.sets }, sc);
            const finalSets = local.sets.map((x) => [...x]);
            const needTie = r.winner === 'D' && m.phase === 'bracket';
            const ok = await modal({
              title: 'Valider le score final ?',
              body: html`<p style="font-size:1.2rem;text-align:center"><b>${s.nameA}</b> <span class="num" style="font-size:1.8rem">${sc.mode === 'time' || local.sets.length === 1 ? `${local.sets[0][0]} - ${local.sets[0][1]}` : `${r.setsA} - ${r.setsB}`}</span> <b>${s.nameB}</b></p>
                ${local.sets.length > 1 ? html`<p class="small muted" style="text-align:center;margin-top:-.5rem">${local.sets.map((x) => `${x[0]}-${x[1]}`).join(' · ')}</p>` : ''}
                ${b.dataset.early ? html`<p class="pill warn">Le match n’est pas allé au bout des sets prévus : vérifiez avant de valider.</p>` : ''}
                ${needTie ? html`<label class="f">Égalité : qui gagne (tirs au but, point en or…) ?<select name="tie" required><option value="">Choisir…</option><option value="A">${s.nameA}</option><option value="B">${s.nameB}</option></select></label>` : ''}
                <div class="grid2"><label class="f">Capitaine ${s.nameA}<input type="text" name="sigA" placeholder="Prénom (facultatif)" maxlength="40"></label><label class="f">Capitaine ${s.nameB}<input type="text" name="sigB" placeholder="Prénom (facultatif)" maxlength="40"></label></div>
                <p class="hint" style="margin:0">Une fois validé, le score part au classement et sur le grand écran.</p>`,
              ok: 'Valider et envoyer',
            });
            if (!ok) return;
            clearTimeout(local.pt); local.pt = null; local.extra = null;
            local.busy = true;
            try {
              const r2 = await sendNow({ status: 'done', tieWinner: ok.tie || null, signatures: { A: ok.sigA, B: ok.sigB }, submittedBy: [ok.sigA, ok.sigB].filter(Boolean).join(' & ') || (role?.role === 'team' ? teamName(t, role.teamId) : 'Feuille du terrain'), timer: local.timer ? { ...local.timer, running: false } : null });
              toast(r2?.queued ? 'Score enregistré sur le téléphone, envoi dès le retour du réseau' : court ? 'Score envoyé ✓ Le match suivant s’affiche' : 'Score envoyé ✓', r2?.queued ? '' : 'ok');
              m.status = 'done';
              local = null;
              if (court) winFlash(r.winner === 'A' ? s.nameA : r.winner === 'B' ? s.nameB : ok.tie === 'A' ? s.nameA : ok.tie === 'B' ? s.nameB : null, finalSets.length === 1 ? `${finalSets[0][0]} - ${finalSets[0][1]}` : `${r.setsA} sets à ${r.setsB}`);
            } catch (err) { toast(err.message, 'err'); local.busy = false; }
            ctx.rerender();
            break;
          }
          default: break;
        }
      });
    },
  };
}
