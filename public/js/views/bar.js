// Buvette (caisse tactile + gestion) et cagnotte solidaire.
import { store } from '../store.js';
import { html, raw, toStr, toast, modal, confirmBox, euros, plural, qrSvg, download, logo, clubMark, safeUrl, $ } from '../ui.js';
import { uid, slotTime, slotTitle } from '../engine.js';
import { courtTile, focusSlot, startTimers } from './components.js';
import { sides, teamName, sportOf } from '../ui.js';
import { buvetteStats, charityTotals, feesSummary, PAY_METHODS, MONEY_METHODS, ingredientStats, productCost, productPoints, DEFAULT_PACKS, cardsSummary, filRougeOn, formulaById, formulaPoints, activeFormulas, productById, consumed } from '../money.js';
import { sportIcon } from '../icons.js';
import { glyph } from '../icons.js';
import { stat, stats, meterBar, barList, donut, areaChart, salesByHalfHour, reveal } from '../charts.js';

const CATS = ['Boissons', 'Snacks', 'Sucré', 'Salé', 'Autre'];
const CAT_COLORS = { Boissons: '#00A6D6', Snacks: '#F2545B', Sucré: '#8E6CEF', Salé: '#FF8C42', Autre: '#3BB273' };

export const charityOf = (t) => t._charity || charityTotals(t);
/** Cagnotte visible du public (portail, grand écran, affiches) : active et pas masquée par l'organisation. */
export const charityShown = (t) => !!t.charity?.enabled && !t.charity.hidden;

// ------------------------------------------------------------------ widget cagnotte (portail, promo)
export function charityCard(t, { donate = true } = {}) {
  const c = t.charity;
  if (!charityShown(t)) return '';
  const x = charityOf(t);
  return html`<div class="card stack dark" style="background:var(--night);color:#fff">
    <h3 style="color:var(--ball);margin:0">${c.label || 'Cagnotte solidaire'}</h3>
    <div class="num" style="font-size:2.6rem;line-height:1">${euros(x.total)} ${x.goal ? html`<span style="font-size:1.1rem;opacity:.7">sur ${euros(x.goal)}</span>` : ''}</div>
    ${x.goal ? html`<div class="places"><i style="width:${x.pct}%"></i></div>` : ''}
    ${x.pledgeOn ? html`<p style="margin:0">Chaque point marqué rapporte ${euros(c.pointPledge)}${c.pledgeSponsor ? ` grâce à ${c.pledgeSponsor}` : ''} : <b>${x.points} points</b> marqués, soit <b>${euros(x.pledge)}</b>.</p>` : ''}
    ${x.next ? html`<p style="margin:0">Prochain palier : <b>${euros(x.next.amount)}</b> → ${x.next.label}</p>` : ''}
    ${x.reached.length ? html`<p style="margin:0;opacity:.85">Défis débloqués : ${x.reached.map((m) => m.label).join(' · ')}</p>` : ''}
    ${donate ? html`<div class="row"><a class="btn ball" href="#/don/${t.id}">Faire un don</a><button class="btn ghost" style="color:#fff;border-color:rgba(255,255,255,.35)" data-act="declare-don">J’ai donné, je le signale</button></div>` : ''}
  </div>`;
}

/** Réglages : comment les dons sont versés au club (qui collecte puis reverse). */
export function donSettings(t) {
  const c = t.charity || {};
  return html`<div class="card flat stack"><b>Recevoir les dons (le club collecte, puis reverse)</b>
    <label class="f">Lien de paiement du club <span class="hint">HelloAsso (formulaire de don, 0 % de frais), SumUp, Lydia Pro, PayPal…</span><input type="url" data-path="charity.payUrl" value="${c.payUrl || ''}" placeholder="https://www.helloasso.com/associations/…/formulaires/…"></label>
    <label class="f">Numéro Wero / Lydia du club <span class="hint">facultatif : les donateurs envoient au numéro affiché</span><input type="tel" data-path="charity.payPhone" value="${c.payPhone || ''}" placeholder="06 12 34 56 78"></label>
    <label class="f">Bénéficiaire affiché <span class="hint">à qui libeller le paiement</span><input type="text" data-path="charity.payee" value="${c.payee || ''}" placeholder="${t.organizer || 'Nom du club'}"></label>
    <div class="qrbox"><div class="qr" style="width:140px">${qrSvg(`${store.baseUrl()}#/don/${t.id}`)}</div><span class="hint">QR affiché sur le grand écran : il ouvre la page « Faire un don » du tournoi, avec ces moyens de paiement.</span> <a class="small" href="#/don/${t.id}" target="_blank">Voir la page</a></div>
  </div>`;
}

/** Page publique « Faire un don » : paiement au club (lien, Wero/Lydia, sur place) puis signalement du don. */
export async function donView(ctx) {
  const { t } = ctx;
  const c = t.charity || {};
  if (!c.enabled) return { title: 'Dons', html: html`<main class="sheet"><div class="empty">Pas de cagnotte pour ce tournoi.</div></main>` };
  const payee = c.payee || t.organizer || 'le club';
  return {
    title: `Faire un don · ${t.name}`,
    html: html`<main class="sheet" style="max-width:520px"><h1 class="sr">Faire un don · ${t.name}</h1>
      ${charityCard(t, { donate: false })}
      <div class="card stack"><h2 style="margin:0">Faire un don</h2>
        <p style="margin:0">Les dons sont collectés par <b>${payee}</b>, qui reverse l’intégralité au ${c.label || 'profit de la cause'}.</p>
        ${safeUrl(c.payUrl) ? html`<a class="btn ball block" style="min-height:54px;font-size:1.1rem" href="${safeUrl(c.payUrl)}" target="_blank" rel="noopener noreferrer">Donner en ligne (carte bancaire)</a>` : ''}
        ${c.payPhone ? html`<div class="card flat stack" style="gap:.4rem"><b>Par Wero ou Lydia</b><span>Envoyez votre don au <b class="num" style="font-size:1.4rem">${c.payPhone}</b> (${payee}), avec « ${c.label || 'Don'} » en message.</span><div><button class="btn ghost sm" data-copy="${c.payPhone.replace(/\s/g, '')}">Copier le numéro</button></div></div>` : ''}
        <div class="card flat stack" style="gap:.4rem"><b>Sur place</b><span>En espèces ou par carte, à l’accueil ou à la buvette.</span></div>
        <button class="btn ghost block" data-act="declare-don">J’ai donné : je le signale pour l’afficher à l’écran</button>
        <p class="hint" style="margin:0">Votre don apparaît sur le grand écran après vérification par l’organisation.</p>
      </div>
      <p class="small muted" style="text-align:center"><a href="#/t/${t.id}">Matchs et classements</a></p>
    </main>`,
    mount(root) {
      root.addEventListener('click', async (e) => {
        if (e.target.closest('[data-act=declare-don]')) declareDonation(t);
        const cp = e.target.closest('[data-copy]');
        if (cp) { try { await navigator.clipboard.writeText(cp.dataset.copy); toast('Numéro copié', 'ok'); } catch { toast(cp.dataset.copy); } }
      });
    },
  };
}

export async function declareDonation(t) {
  const r = await modal({
    title: `Signaler un don au ${t.charity.label || 'profit de la cause'}`,
    body: html`<p class="hint" style="margin:0">Vous avez donné en ligne, dans l’urne ou à la buvette ? Signalez-le : après vérification, votre don s’affiche sur le grand écran.</p>
      <div class="grid2"><label class="f">Prénom ou équipe<input type="text" name="name" maxlength="60" required></label><label class="f">Montant (€)<input type="number" name="amount" min="1" step="1" required></label></div>
      <label class="f">Comment ?<select name="method"><option value="online">En ligne</option><option value="cash">Espèces (urne)</option><option value="card">Carte</option><option value="lydia">Lydia / Wero</option></select></label>
      <label class="f">Un petit mot <span class="hint">Facultatif, affiché sur l’écran</span><input type="text" name="message" maxlength="140"></label>
      <label class="check"><input type="checkbox" name="anonymous"> Rester anonyme à l’écran</label>`,
    ok: 'Signaler mon don',
  });
  if (!r) return;
  try { await store.donate(t.id, { name: r.name, amount: +r.amount, method: r.method, message: r.message, anonymous: r.anonymous }); toast('Merci ! Votre don sera affiché après vérification', 'ok'); }
  catch (e) { toast(e.message, 'err'); }
}

// ------------------------------------------------------------------ connexion buvette / accueil
const barPinKey = (t) => `rot:barpin:${t.id}`;
const staffNav = (t, on) => html`<nav class="seg staffnav" aria-label="Écrans bénévoles"><a href="#/accueil/${t.id}" class="${on === 'accueil' ? 'on' : ''}" ${on === 'accueil' ? raw('aria-current="page"') : ''}>Accueil</a><a href="#/caisse/${t.id}" class="${on === 'caisse' ? 'on' : ''}" ${on === 'caisse' ? raw('aria-current="page"') : ''}>Caisse</a><a href="#/rotations/${t.id}" class="${on === 'matchs' ? 'on' : ''}" ${on === 'matchs' ? raw('aria-current="page"') : ''}>Matchs</a></nav>`;

/** Écran de connexion commun : le même code (buvette ou bénévole) ouvre la caisse et l'accueil des équipes. */
function barLogin(ctx, kind) {
  const { t } = ctx;
  const what = kind === 'accueil' ? 'l’accueil des équipes' : kind === 'matchs' ? 'le suivi des matchs' : 'la caisse';
  return {
    title: kind === 'accueil' ? 'Accueil des équipes' : kind === 'matchs' ? 'Matchs · bénévoles' : 'Caisse buvette',
    html: html`<header class="topbar"><div class="in"><a class="brand" href="#/t/${t.id}">${logo}<span>${kind === 'accueil' ? 'Accueil' : kind === 'matchs' ? 'Matchs' : 'Buvette'}</span></a><span class="tname">${t.name}</span></div></header>
      <main class="wrap narrow"><form class="card stack" id="barlogin" style="max-width:420px;margin:2rem auto"><h1 style="margin:0;font-size:1.6rem">Ouvrir ${what}</h1><p style="margin:0;font-weight:600">${t.name}</p><p class="muted" style="margin:0">Saisissez le code buvette ou bénévole donné par l’organisation. Il ouvre aussi la caisse, l’accueil des équipes et le suivi des matchs sur cet appareil.</p>
        <label class="f">Code<input type="text" name="pin" inputmode="numeric" autocomplete="off" required autofocus></label><p class="small" id="loginerr" role="alert" style="margin:0;color:var(--loss)"></p><button class="btn block">Ouvrir ${what}</button>
        <a class="small" href="#/t/${t.id}">Retour au tournoi</a></form></main>`,
    mount(root) {
      $('#barlogin', root).addEventListener('submit', async (e) => {
        e.preventDefault();
        const pin = e.target.pin.value.trim(), btn = e.target.querySelector('button');
        btn.disabled = true;
        try { await store.checkin(t.id, null, false, pin); }
        catch (err) {
          // hors réseau : on ne peut pas vérifier, on laisse entrer (le serveur vérifiera à chaque envoi)
          if (err.status) { $('#loginerr', root).textContent = err.status === 403 ? 'Code incorrect. Demandez le code buvette à l’organisation.' : err.message; btn.disabled = false; return; }
        }
        sessionStorage.setItem(barPinKey(t), pin);
        ctx.rerender();
      });
    },
  };
}

/** Encaissement d'un montant saisi à la main (article hors carte, somme collectée à l'accueil). */
export async function freeAmount(t, pin, { title = 'Montant libre', label = '', hint = '' } = {}) {
  const r = await modal({
    title,
    ok: 'Encaisser',
    body: html`${hint ? html`<p class="hint" style="margin:0">${hint}</p>` : ''}
      <label class="f">Montant (€)<input type="number" name="amount" min="0.1" max="2000" step="0.1" inputmode="decimal" required autofocus style="font-size:1.6rem"></label>
      <label class="f">Pour quoi ? <span class="hint">facultatif, visible dans les comptes</span><input type="text" name="label" maxlength="60" value="${label}" placeholder="Ex. : crêpe maison, ticket repas"></label>
      <label class="f">Paiement<select name="method">${['cash', 'card', 'lydia', 'check'].map((k) => html`<option value="${k}">${PAY_METHODS[k]}</option>`)}</select></label>`,
  });
  if (!r) return null;
  const amount = Math.round((+String(r.amount).replace(',', '.') || 0) * 100) / 100;
  if (!(amount > 0)) return null;
  try {
    const res = await store.sale(t.id, { items: [{ pid: 'libre', qty: 1, price: amount, name: r.label || label || 'Montant libre' }], method: r.method }, pin);
    toast(res?.queued ? `${euros(amount)} enregistrés hors ligne` : `Encaissé : ${euros(amount)} ✓`, res?.queued ? '' : 'ok');
    navigator.vibrate?.(30);
    return amount;
  } catch (e) {
    toast(e.message, 'err');
    if (e.status === 403) sessionStorage.removeItem(barPinKey(t));
    return null;
  }
}

// ------------------------------------------------------------------ matchs en lecture seule (bénévoles)
/** Rotation en cours, temps restant et prochains matchs, sans rien pouvoir modifier. */
export async function rotationsView(ctx) {
  const { t, resolved } = ctx;
  const pin = sessionStorage.getItem(barPinKey(t)) || '';
  const isAdmin = store.mode === 'local' || store.isAdmin(t);
  if (!isAdmin && !pin) return barLogin(ctx, 'matchs');
  const fs = focusSlot(t);
  const at = (s) => t.matches.filter((m) => m.slot === s && m.status !== 'bye' && !resolved?.[m.id]?.skip);
  const fsMs = fs == null ? [] : at(fs);
  const started = fsMs.some((m) => m.status === 'live' || m.status === 'done');
  const courts = t.courts.filter((c) => c.active !== false && fsMs.some((m) => m.courtId === c.id));
  const later = [...new Set(t.matches.filter((m) => m.status === 'scheduled' && m.slot > (fs ?? -1)).map((m) => m.slot))].sort((a, b) => a - b).slice(0, 3);
  const lastSlot = Math.max(-1, ...t.matches.filter((m) => m.slot != null && m.status !== 'bye').map((m) => m.slot));
  const row = (m) => { const s = sides(t, m, resolved); const c = t.courts.find((x) => x.id === m.courtId); return html`<li class="ro-row" style="--c:${c?.color}"><span class="ro-court">${c?.name.replace(/^Terrain\s*/i, 'T')} ${sportIcon(c)}</span><span class="ro-teams"><b>${s.nameA}</b> – <b>${s.nameB}</b></span>${s.referee ? html`<span class="ro-ref">Arb. ${teamName(t, s.referee)}</span>` : ''}</li>`; };
  return {
    title: 'Matchs · bénévoles',
    html: html`<header class="topbar"><div class="in"><a class="brand" href="#/t/${t.id}">${clubMark(t)}<span>Matchs</span></a><span class="tname">${t.name}</span><span class="spacer"></span>${staffNav(t, 'matchs')}</div></header>
    <main class="wrap rotations"><h1 class="sr">Matchs en cours · ${t.name}</h1>
      ${fs == null ? html`<div class="empty"><b>Plus de match prévu.</b><p class="muted">${t.matches.length ? 'Le tournoi est terminé.' : 'Le planning n’est pas encore prêt.'}</p></div>` : html`
      <div class="ro-head"><span class="ro-tag ${started ? 'now' : ''}">${started ? 'En cours' : 'Prochaine rotation'}</span><b>${slotTitle(t, fs)}</b><span class="num">${slotTime(t, fs)}</span><span class="spacer"></span><span class="muted small">Fin prévue ${slotTime(t, lastSlot + 1)}</span></div>
      <div class="courts-grid">${courts.map((c) => courtTile(ctx, c, { slot: fs }))}</div>
      ${later.map((s) => html`<section class="ro-next"><div class="ro-head sm"><span class="ro-tag">À suivre</span><b>${slotTitle(t, s)}</b><span class="num">${slotTime(t, s)}</span></div><ul class="ro-list">${at(s).sort((a, b) => t.courts.findIndex((c) => c.id === a.courtId) - t.courts.findIndex((c) => c.id === b.courtId)).map(row)}</ul></section>`)}`}
      <p class="hint" style="text-align:center;margin-top:1.5rem">Affichage seul, mis à jour en direct. Les scores se saisissent sur les terrains.</p>
    </main>`,
    mount(root) { this.cleanup = startTimers(root); },
  };
}

// ------------------------------------------------------------------ accueil des équipes sur tablette
let arrivalsQuery = '';
const marks = {}; // pointages envoyés, affichés tout de suite en attendant la mise à jour du tournoi

export async function accueilView(ctx) {
  const { t, resolved } = ctx;
  const pin = sessionStorage.getItem(barPinKey(t)) || '';
  const isAdmin = store.mode === 'local' || store.isAdmin(t);
  if (!isAdmin && !pin) return barLogin(ctx, 'accueil');
  const all = t.teams.filter((x) => x.status === 'confirmed').sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  for (const x of all) if (x.id in marks && marks[x.id] === !!x.checkedIn) delete marks[x.id];
  const isIn = (x) => (x.id in marks ? marks[x.id] : !!x.checkedIn);
  const n = all.filter(isIn).length;
  const nextOf = (id) => t.matches.filter((m) => m.status === 'scheduled' && [resolved?.[m.id]?.a, resolved?.[m.id]?.b].includes(id)).sort((a, b) => a.slot - b.slot)[0];
  const waiting = store.pending.filter((p) => p.id === t.id && p.kind === 'checkin').length;
  const norm = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const shown = (x) => !arrivalsQuery || norm(`${x.name} ${x.captain} ${(x.players || []).join(' ')}`).includes(norm(arrivalsQuery));
  const setPin = pin || undefined;
  return {
    title: 'Accueil des équipes',
    keep: () => document.activeElement?.id === 'arrq' && !!arrivalsQuery,
    html: html`<header class="topbar"><div class="in"><a class="brand" href="#/t/${t.id}">${clubMark(t)}<span>Accueil</span></a><span class="tname">${t.name}</span><span class="spacer"></span>
      ${waiting ? html`<span class="net off"><i></i>${waiting} en attente de réseau</span>` : ''}${staffNav(t, 'accueil')}</div></header>
    <main class="wrap arrivals"><h1 class="sr">Accueil des équipes · ${t.name}</h1>
      <div class="arr-head card">
        <div><div class="num arr-count">${n}<span>/${all.length}</span></div><div class="muted">équipes arrivées</div></div>
        <div class="places" style="flex:1"><i style="width:${all.length ? Math.round((n / all.length) * 100) : 0}%"></i></div>
        <button class="btn ghost" data-act="free">+ Encaisser un montant</button>
      </div>
      <input type="search" id="arrq" class="arr-search" value="${arrivalsQuery}" placeholder="Rechercher une équipe, un capitaine ou un joueur" aria-label="Rechercher une équipe" autocomplete="off">
      ${n === all.length && all.length ? html`<div class="next-step"><b>✓ Toutes les équipes sont arrivées.</b> Prévenez l’organisation : la première rotation peut commencer.</div>` : ''}
      <ul class="arr-list">${all.map((x) => {
        const on = isIn(x), nm = nextOf(x.id);
        return html`<li class="arr-row ${on ? 'in' : ''}" data-team="${x.id}" ${shown(x) ? '' : raw('hidden')} data-s="${norm(`${x.name} ${x.captain} ${(x.players || []).join(' ')}`)}">
          <div class="arr-info"><b class="arr-name">${x.name}</b><span class="muted small">${[x.captain && `Capitaine : ${x.captain}`, x.players?.length ? plural(x.players.length, 'joueur') : '', nm ? `prochain match ${slotTime(t, nm.slot)}` : ''].filter(Boolean).join(' · ')}</span></div>
          <button class="btn ghost arr-money" data-act="team-free" aria-label="Encaisser un montant pour la buvette (${x.name})">€</button>
          <button class="btn ${on ? 'ok' : 'ball'} arr-btn" data-act="arrive" aria-pressed="${on}">${on ? '✓ Arrivée' : 'Pointer l’arrivée'}</button></li>`;
      })}</ul>
      <p class="muted arr-none" ${all.some(shown) ? raw('hidden') : ''}>Aucune équipe ne correspond. Vérifiez l’orthographe ou demandez à l’organisation.</p>
      ${!all.length ? html`<div class="empty">Aucune équipe confirmée pour l’instant.</div>` : ''}
    </main>`,
    mount(root) {
      const q = $('#arrq', root);
      q.addEventListener('input', () => {
        arrivalsQuery = q.value;
        const v = norm(q.value);
        let any = false;
        root.querySelectorAll('.arr-row').forEach((li) => { const ok = !v || li.dataset.s.includes(v); li.hidden = !ok; any ||= ok; });
        $('.arr-none', root).hidden = any;
      });
      root.addEventListener('click', async (e) => {
        const act = e.target.closest('[data-act]');
        if (!act) return;
        if (act.dataset.act === 'free') return freeAmount(t, setPin, { title: 'Encaisser pour la buvette', hint: 'Somme collectée à l’accueil (repas, tickets, avance buvette…) : elle s’ajoute aux comptes de la buvette.' });
        const row = act.closest('[data-team]');
        const team = row && all.find((x) => x.id === row.dataset.team);
        if (!team) return;
        if (act.dataset.act === 'team-free') return freeAmount(t, setPin, { title: `Encaisser · ${team.name}`, label: `Accueil · ${team.name}`, hint: 'Somme collectée pour la buvette : elle s’ajoute à ses comptes.' });
        if (act.dataset.act === 'arrive') {
          const on = !isIn(team);
          if (!on && !(await confirmBox(`Annuler l’arrivée de ${team.name} ?`, 'L’équipe repassera « pas encore arrivée ».', 'Annuler l’arrivée'))) return;
          marks[team.id] = on;
          navigator.vibrate?.(on ? 40 : 10);
          ctx.repaint();
          try {
            const r = await store.checkin(t.id, team.id, on, setPin);
            if (r?.version != null) store.lastVer[t.id] = r.version;
            if (on) toast(r?.queued ? `${team.name} : arrivée notée, envoi dès le retour du réseau` : `✓ ${team.name} est arrivée`, r?.queued ? '' : 'ok');
            if (!r?.queued) ctx.rerender();
          } catch (err) {
            delete marks[team.id];
            toast(err.message, 'err');
            if (err.status === 403) sessionStorage.removeItem(barPinKey(t));
            ctx.rerender();
          }
        }
      });
    },
  };
}

// ------------------------------------------------------------------ caisse : total encaissé et historique
const barlog = { tid: null, data: null, ver: null, at: 0 };
const hhmm = (at) => new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const opAmount = (s) => (s.method === 'points' ? `${s.pts} pt${s.pts > 1 ? 's' : ''}` : euros(s.total));

/** Recharge le journal de caisse si le tournoi a changé (au plus toutes les 3 s), sans bloquer la caisse si le réseau manque. */
async function refreshLog(t, pin, force = false) {
  const fresh = barlog.tid === t.id && barlog.ver === t.version && Date.now() - barlog.at < 60000;
  if (!force && (fresh || (barlog.tid === t.id && Date.now() - barlog.at < 3000))) return barlog.data;
  try {
    const d = await store.barLog(t.id, pin);
    Object.assign(barlog, { tid: t.id, data: d, ver: t.version, at: Date.now() });
  } catch (e) {
    barlog.at = Date.now();
    if (e.status === 403) sessionStorage.removeItem(barPinKey(t));
  }
  return barlog.tid === t.id ? barlog.data : null;
}

/** Fenêtre « Caisse » : totaux par moyen de paiement, espèces attendues, historique complet avec annulation. */
/** Corriger le moyen de paiement d'une vente (ex. « Espèces » touché au lieu de « Carte »). */
async function fixPaymentFlow(ctx, pin, op) {
  const { t } = ctx;
  const choices = MONEY_METHODS.filter((k) => k !== op.method && PAY_METHODS[k]);
  let to = null;
  await modal({
    title: 'Corriger le paiement', ok: '', cancel: 'Annuler',
    body: html`<p style="margin:0">${op.label} · <b>${euros(op.total)}</b></p>
      <p class="muted" style="margin:0">Enregistré en <b>${PAY_METHODS[op.method]}</b>. Touchez le bon moyen de paiement :</p>
      <div class="paygrid fixgrid">${choices.map((k) => html`<button type="button" class="pm pm-${k}" data-to="${k}">${PAY_METHODS[k]}</button>`)}</div>`,
    onOpen(d) { d.querySelectorAll('[data-to]').forEach((b) => b.addEventListener('click', () => { to = b.dataset.to; d.querySelector('[data-x]').click(); })); },
  });
  if (!to) return false;
  try {
    await store.sale(t.id, { fix: op.id, method: to, items: [], by: store.role(t.id)?.name || '' }, pin);
    toast(`Corrigé : ${euros(op.total)} en ${PAY_METHODS[to]}`, 'ok');
    if (lastSale?.id === op.id) lastSale.method = to;
    barlog.at = 0;
    return true;
  } catch (err) { toast(err.message, 'err'); return false; }
}

async function showTill(ctx, pin) {
  const { t } = ctx;
  const d = await refreshLog(t, pin, true);
  if (!d) return toast('Pas de réseau : totaux indisponibles pour l’instant', 'err');
  const rows = Object.entries(PAY_METHODS).filter(([k]) => k !== 'points' && k !== 'free' && d.byMethod[k]);
  let filter = 'all';
  const list = () => d.ops.filter((o) => filter === 'all' || o.method === filter);
  const opsHtml = () => html`${list().map((o) => html`<tr class="${o.cancelled ? 'op-cancelled' : ''}">
      <td class="num">${hhmm(o.at)}</td><td>${o.label}${o.by ? html`<br><span class="hint">par ${o.by}</span>` : ''}</td>
      <td class="small">${PAY_METHODS[o.method] || o.method}</td><td class="n num">${o.method === 'free' ? html`<s>${euros(o.total)}</s>` : opAmount(o)}</td>
      <td>${o.cancelled ? html`<span class="pill">annulée</span>` : html`${MONEY_METHODS.includes(o.method) ? html`<button type="button" class="linkbtn small" data-till-fix="${o.id}">Corriger</button> ` : ''}<button type="button" class="linkbtn small" data-till-cancel="${o.id}">Annuler</button>`}${o.fixed ? html`<br><span class="hint">corrigé (avant : ${PAY_METHODS[o.fixed] || o.fixed})</span>` : ''}</td></tr>`)}
    ${!list().length ? html`<tr><td colspan="5" class="muted">Aucune opération.</td></tr>` : ''}`;
  const methodsUsed = [...new Set(d.ops.map((o) => o.method))];
  modal({
    title: 'Caisse : total encaissé',
    wide: true, ok: '', cancel: 'Fermer',
    body: html`<div class="till-kpis">
        <div class="kpi"><div class="v">${euros(d.total)}</div><div class="l">encaissés · ${plural(d.count, 'opération')}</div></div>
        <div class="kpi"><div class="v">${euros(d.cashExpected)}</div><div class="l">espèces attendues dans la caisse (fond ${euros(d.cashFund)} + espèces ${euros(d.byMethod.cash || 0)})</div></div>
      </div>
      <table class="t till-methods"><tbody>
        ${rows.map(([k, l]) => html`<tr><td>${l}</td><td class="n num"><b>${euros(d.byMethod[k])}</b></td></tr>`)}
        ${d.pointsDebited ? html`<tr><td>Payé avec les cartes à points <span class="hint">(déjà encaissé à la vente des cartes)</span></td><td class="n num">${d.pointsDebited} pts</td></tr>` : ''}
        ${d.offered ? html`<tr><td>Offert aux bénévoles <span class="hint">(non encaissé)</span></td><td class="n num">${euros(d.offered)}</td></tr>` : ''}
      </tbody></table>
      <div class="row between" style="margin-top:1rem"><h3 style="margin:0">Historique</h3>
        <div class="filters" role="group" aria-label="Filtrer par paiement"><button type="button" class="on" data-till-f="all" aria-pressed="true">Tout</button>${methodsUsed.map((k) => html`<button type="button" data-till-f="${k}" aria-pressed="false">${PAY_METHODS[k] || k}</button>`)}</div></div>
      <div class="tscroll till-hist"><table class="t"><thead><tr><th>Heure</th><th>Opération</th><th>Paiement</th><th class="n">Montant</th><th></th></tr></thead><tbody id="tillops">${opsHtml()}</tbody></table></div>
      ${d.truncated ? html`<p class="hint">Les ${d.ops.length} dernières opérations sont affichées. L’organisation a l’historique complet (export des ventes).</p>` : ''}`,
    onOpen(dlg) {
      dlg.addEventListener('click', async (e) => {
        const f = e.target.closest('[data-till-f]');
        if (f) {
          filter = f.dataset.tillF;
          dlg.querySelectorAll('[data-till-f]').forEach((b) => { b.classList.toggle('on', b === f); b.setAttribute('aria-pressed', b === f); });
          dlg.querySelector('#tillops').innerHTML = toStr(opsHtml());
          return;
        }
        const fx = e.target.closest('[data-till-fix]');
        if (fx) {
          const op = d.ops.find((o) => o.id === fx.dataset.tillFix);
          dlg.querySelector('[data-x]')?.click();
          if (op && (await fixPaymentFlow(ctx, pin, op))) { ctx.rerender(); showTill(ctx, pin); }
          return;
        }
        const c = e.target.closest('[data-till-cancel]');
        if (!c) return;
        const op = d.ops.find((o) => o.id === c.dataset.tillCancel);
        if (!(await confirmBox('Annuler cette opération ?', `${op?.label || ''} · ${op ? opAmount(op) : ''}. Elle sera retirée des comptes ; les points sont rendus (ou retirés pour une recharge).`, 'Annuler l’opération'))) return;
        try {
          await store.sale(t.id, { cancel: c.dataset.tillCancel, items: [] }, pin);
          toast('Opération annulée');
          dlg.querySelector('[data-x]')?.click();
          barlog.at = 0; ctx.rerender();
          showTill(ctx, pin);
        } catch (err) { toast(err.message, 'err'); }
      });
    },
  });
}

// ------------------------------------------------------------------ caisse tactile
let cart = {};
let method = null; // aucun moyen de paiement choisi d'avance : on le touche à chaque vente (moins d'erreurs)
let lastSale = null; // { id, total, method, label, at } : bandeau « Corriger » pendant 20 s

const recentKey = (tid) => `rot:recentcards:${tid}`;
const recentCards = (tid) => { try { return JSON.parse(sessionStorage.getItem(recentKey(tid))) || []; } catch { return []; } };
function rememberCard(tid, c) {
  const list = [{ code: c.code, name: c.name || '', balance: c.balance }, ...recentCards(tid).filter((x) => x.code !== c.code)].slice(0, 6);
  try { sessionStorage.setItem(recentKey(tid), JSON.stringify(list)); } catch { /* */ }
}

/** URL de la carte virtuelle (le même QR sert au joueur et au scan de la buvette). */
export const cardUrl = (t, c) => `${store.baseUrl()}#/carte/${t.id}/${c.code}?k=${c.key}`;
const parseCode = (txt) => (String(txt).match(/carte\/[^/]+\/(\d{4,6})/) || String(txt).match(/^\s*(\d{4,6})\s*$/) || [])[1] || null;

/** Scan du QR d'une carte avec la caméra (Android/Chrome) ; sinon on tape le code. */
export function scanCard() {
  return new Promise(async (resolve) => {
    if (!('BarcodeDetector' in self) || !navigator.mediaDevices?.getUserMedia) { toast('Scan non disponible sur cet appareil : tapez le code de la carte', 'err'); return resolve(null); }
    let stream;
    const d = document.createElement('dialog');
    d.innerHTML = '<div class="dh"><h3>Scanner la carte</h3></div><div class="db"><video playsinline muted style="width:100%;border-radius:12px;background:#000"></video></div><div class="df"><button class="btn ghost" data-x>Annuler</button></div>';
    document.body.append(d); d.showModal();
    let done = false;
    const close = (v) => { if (done) return; done = true; stream?.getTracks().forEach((x) => x.stop()); d.close(); d.remove(); resolve(v); };
    d.querySelector('[data-x]').onclick = () => close(null);
    d.addEventListener('cancel', (e) => { e.preventDefault(); close(null); });
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      const v = d.querySelector('video'); v.srcObject = stream; await v.play();
      const det = new BarcodeDetector({ formats: ['qr_code'] });
      const loop = async () => {
        if (done) return;
        try { const r = await det.detect(v); const code = r.map((x) => parseCode(x.rawValue)).find(Boolean); if (code) { navigator.vibrate?.(60); return close(code); } } catch { /* */ }
        setTimeout(loop, 200);
      };
      loop();
    } catch { toast('Caméra inaccessible : tapez le code de la carte', 'err'); close(null); }
  });
}

/** Demande le code d'une carte : clavier numérique, cartes récentes en un geste, ou scan. */
async function askCard(t, { title, total = '', allowNew = false }) {
  const recent = recentCards(t.id);
  let scanned = null;
  const r = await modal({
    title, ok: allowNew ? 'Valider' : 'Débiter la carte',
    body: html`${total ? html`<p class="num" style="font-size:2.6rem;text-align:center;margin:0">${total}</p>` : ''}
      <label class="f">Code de la carte${allowNew ? html` <span class="hint">laisser vide pour une nouvelle carte virtuelle</span>` : ''}<input type="text" name="code" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" ${allowNew ? '' : raw('required')} autocomplete="off" style="font-size:2rem;text-align:center;letter-spacing:.3em" autofocus></label>
      <button type="button" class="btn ghost block" data-scan>${glyph('camera')} Scanner le QR de la carte</button>
      ${recent.length ? html`<div class="stack" style="gap:.4rem"><span class="small muted">Cartes récentes</span><div class="row">${recent.map((c) => html`<button type="button" class="btn ghost sm" data-code="${c.code}">${c.code}${c.name ? ` · ${c.name}` : ''}</button>`)}</div></div>` : ''}`,
    onOpen(d) {
      const input = d.querySelector('input[name=code]');
      d.querySelectorAll('[data-code]').forEach((x) => { x.onclick = () => { input.value = x.dataset.code; d.querySelector('form').requestSubmit(); }; });
      d.querySelector('[data-scan]').onclick = async () => { const c = await scanCard(); if (c) { input.value = c; scanned = c; d.querySelector('form').requestSubmit(); } };
    },
  });
  if (!r) return undefined;
  return (r.code || scanned || '').replace(/\D/g, '');
}

/** Vente ou recharge d'une carte à points. */
async function sellCard(ctx, pin, presetCode = '') {
  const { t } = ctx;
  const packs = t.cardPacks?.length ? t.cardPacks : DEFAULT_PACKS;
  const r = await modal({
    title: 'Vendre ou recharger une carte', ok: 'Encaisser et créditer',
    body: html`<div class="tiles" style="grid-template-columns:repeat(auto-fill,minmax(130px,1fr))">${packs.map((p, i) => html`<label class="tile"><input type="radio" name="pack" value="${i}" ${i === Math.min(1, packs.length - 1) ? raw('checked') : ''}><b style="font-size:1.6rem">${euros(p.price)}</b><small>${p.points} points${p.points > p.price ? ` (+${p.points - p.price} offerts)` : ''}</small></label>`)}</div>
      <div class="grid2"><label class="f">Code d’une carte existante <span class="hint">vide = nouvelle carte</span><input type="text" name="code" value="${presetCode}" inputmode="numeric" maxlength="6" autocomplete="off"></label>
      <label class="f">Prénom <span class="hint">facultatif</span><input type="text" name="name" maxlength="40" autocomplete="off"></label></div>
      <button type="button" class="btn ghost sm" data-scan>${glyph('camera')} Scanner une carte</button>
      <label class="f">Paiement<select name="method"><option value="cash">Espèces</option><option value="card">Carte bancaire (TPE)</option><option value="lydia">Lydia / Wero</option><option value="free">Offerte (bénévole)</option></select></label>`,
    onOpen(d) { d.querySelector('[data-scan]').onclick = async () => { const c = await scanCard(); if (c) d.querySelector('input[name=code]').value = c; }; },
  });
  if (!r) return;
  const pack = packs[+r.pack] || packs[0];
  if (r.method === 'card') {
    const ok = await modal({ title: 'Paiement par carte bancaire', body: html`<p style="text-align:center;margin:0">Tapez sur le TPE :</p><p class="num" style="text-align:center;font-size:4.5rem;margin:0;line-height:1">${euros(pack.price)}</p>`, ok: 'Paiement accepté', cancel: 'Paiement refusé / annulé' });
    if (!ok) return;
  }
  const akey = `top|${r.code}|${pack.price}|${pack.points}|${r.method}|${r.name}`;
  try {
    const c = await store.card(t.id, 'issue', { code: r.code.replace(/\D/g, '') || undefined, price: pack.price, points: pack.points, method: r.method, name: r.name, sid: attemptSid(akey, 'top-') }, pin);
    attemptDone(akey);
    rememberCard(t.id, c);
    await showCard(t, c);
    ctx.rerender();
  } catch (e) { toast(e.message, 'err'); }
}

/** Affiche une carte à points : solde, QR à scanner par le joueur, code à noter. */
export function showCard(t, c, title) {
  return modal({ title: title || `Carte ${c.code}${c.name ? ` · ${c.name}` : ''}`, ok: 'Terminé', cancel: '',
    body: html`<p class="num" style="text-align:center;font-size:3rem;margin:0;line-height:1">${c.balance} points</p>
      <div class="qrbox"><div class="qr" style="width:220px">${qrSvg(cardUrl(t, c))}</div>
      <p style="margin:0">Le capitaine (ou le joueur) <b>scanne ce QR</b> : la carte s’ouvre sur son téléphone, avec le solde à jour.</p>
      <p class="small muted" style="margin:0">Sans téléphone : notez le code <b class="num" style="font-size:1.3rem;color:var(--ink)">${c.code}</b> sur une carte papier.</p></div>` });
}

/**
 * Identifiant d'un encaissement, gardé tant que la même opération est retentée : si la réponse du serveur
 * s'est perdue (réseau lent), le second essai est reconnu par le serveur et n'est pas compté deux fois.
 */
const attempts = new Map();
const attemptSid = (key, prefix = '') => {
  if (!attempts.has(key)) attempts.set(key, `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`);
  return attempts.get(key);
};
const attemptDone = (key) => attempts.delete(key);

/** Choix des produits d'une formule : un par étape (déjà coché quand il n'y a qu'une possibilité). */
async function pickFormula(t, fid, left, inCart) {
  const f = formulaById(t, fid);
  if (!f) return null;
  const avail = (id) => { const p = productById(t, id); return p && p.active !== false && (left[id] == null || left[id] > (inCart[id] || 0)); };
  const empty = f.steps.find((st) => !(st.pids || []).some(avail));
  if (empty) { toast(`${f.name} indisponible : plus rien en « ${empty.label || 'choix'} »`, 'err'); return null; }
  const r = await modal({
    title: `${f.name} · ${euros(f.price)}`, ok: 'Ajouter au panier',
    body: html`${f.steps.map((st, i) => { const opts = (st.pids || []).filter((id) => productById(t, id)); const ok = opts.filter(avail); return html`<fieldset class="fpick"><legend>${st.label || `Choix ${i + 1}`}</legend><div class="fpick-opts">${opts.map((id) => html`<label class="fopt ${avail(id) ? '' : 'off'}"><input type="radio" name="s${i}" value="${id}" required ${avail(id) ? '' : raw('disabled')} ${ok.length === 1 && ok[0] === id ? raw('checked') : ''}><span>${productById(t, id).name}${avail(id) ? '' : ' · épuisé'}</span></label>`)}</div></fieldset>`; })}`,
  });
  if (!r || f.steps.some((_, i) => !r[`s${i}`])) return null;
  return `F:${f.id}|${f.steps.map((_, i) => r[`s${i}`]).join('|')}`;
}

export async function caisseView(ctx) {
  const { t } = ctx;
  const pinKey = barPinKey(t);
  const pin = sessionStorage.getItem(pinKey) || '';
  const isAdmin = store.isAdmin(t) && store.mode === 'server' ? true : store.mode === 'local';
  if (!isAdmin && !pin) return barLogin(ctx, 'caisse');
  await refreshLog(t, pin);
  const lg = barlog.tid === t.id ? barlog.data : null;
  const cardsOn = t.pointsCards !== false;
  const methods = Object.fromEntries(Object.entries(PAY_METHODS).filter(([k]) => k !== 'points' || cardsOn));
  if (method && !methods[method]) method = null;
  const showLast = lastSale && lastSale.tid === t.id && Date.now() - lastSale.at < 20000;
  const prods = (t.buvette || []).filter((p) => p.id && p.name && p.active !== false);
  const st = t.sales ? buvetteStats(t) : null;
  const left = Object.fromEntries((st?.stock || []).map((p) => [p.id, p.left]));
  const forms = activeFormulas(t);
  // une ligne de panier : un produit (clé = son id) ou une formule avec ses choix (clé F:formule|choix1|choix2…)
  const lineOf = (key) => {
    if (key.startsWith('F:')) {
      const [fid, ...parts] = key.slice(2).split('|');
      const f = formulaById(t, fid);
      return f && { name: f.name, sub: parts.map((id) => productById(t, id)?.name || '?').join(' · '), price: +f.price || 0, pts: formulaPoints(f), item: { formula: fid, parts }, parts };
    }
    const p = prods.find((x) => x.id === key);
    return p && { name: p.name, price: +p.price || 0, pts: productPoints(p), item: { pid: p.id }, parts: [p.id] };
  };
  for (const k of Object.keys(cart)) if (!cart[k] || !lineOf(k)) delete cart[k];
  const total = Object.entries(cart).reduce((a, [k, q]) => a + q * lineOf(k).price, 0);
  const pts = Object.entries(cart).reduce((a, [k, q]) => a + q * lineOf(k).pts, 0);
  const inCart = {};
  for (const [k, q] of Object.entries(cart)) for (const pid of lineOf(k).parts) inCart[pid] = (inCart[pid] || 0) + q;
  const any = Object.values(cart).some(Boolean);
  const rejected = (store.rejected || []).filter((x) => x.tid === t.id && x.kind === 'sale');
  const itemName = (i) => (i.pid === 'libre' ? i.name || 'Montant libre' : i.formula ? formulaById(t, i.formula)?.name || 'Formule' : productById(t, i.pid)?.name || 'Article retiré de la carte');
  const cats = [...new Set(prods.map((p) => p.category || 'Autre'))];
  const recent = (lg?.ops || []).filter((s) => !s.cancelled).slice(0, 5);
  const payLabel = !method ? 'Choisissez le paiement' : method === 'points' ? `Débiter ${pts} pt${pts > 1 ? 's' : ''}` : `Encaisser ${euros(total)} · ${PAY_METHODS[method]}`;
  return {
    title: 'Caisse buvette',
    html: html`<header class="topbar"><div class="in"><a class="brand" href="#/admin/${t.id}/buvette">${logo}<span>Buvette</span></a><span class="tname">${t.name}</span><span class="spacer"></span>
      ${cardsOn ? html`<button class="btn ball sm" data-act="sell-card" aria-label="Vendre ou recharger une carte"><span>${glyph('card')} <span class="lg">Vendre / recharger une </span>carte</span></button><button class="btn ghost sm" data-act="check-card" aria-label="Solde d’une carte"><span>Solde<span class="lg"> d’une carte</span></span></button>` : ''}
      ${store.pending.filter((p) => p.kind === 'sale').length ? html`<span class="net off"><i></i>${store.pending.filter((p) => p.kind === 'sale').length} en attente de réseau</span>` : ''}${staffNav(t, 'caisse')}</div></header>
    <main class="pos"><h1 class="sr">Caisse buvette · ${t.name}</h1>
      ${showLast ? html`<div class="lastsale pm-${lastSale.method}" role="status"><span>✓ <b class="num">${euros(lastSale.total)}</b> encaissés en <b>${PAY_METHODS[lastSale.method]}</b></span><button class="btn sm" data-fix="${lastSale.id}">Erreur ? Corriger</button></div>` : ''}
      ${rejected.length ? html`<div class="rejected" role="alert"><div><b>${plural(rejected.length, 'vente faite hors ligne refusée', 'ventes faites hors ligne refusées')} au retour du réseau</b> : déjà encaissée${rejected.length > 1 ? 's' : ''}, à ressaisir à la main (montant libre).
        <ul>${rejected.map((x) => html`<li>${hhmm(x.at)} · ${(x.payload.items || []).map((i) => `${i.qty > 1 ? `${i.qty} × ` : ''}${itemName(i)}`).join(', ')} · ${PAY_METHODS[x.payload.method] || x.payload.method} <span class="muted">(${x.error})</span></li>`)}</ul></div><button class="btn sm" data-act="rej-ok">C’est noté</button></div>` : ''}
      <section class="pos-grid">${forms.length ? html`<h3 class="pos-cat">Formules</h3>${forms.map((f) => {
        const n = Object.entries(cart).filter(([k]) => k.startsWith(`F:${f.id}|`)).reduce((a, [, q]) => a + q, 0);
        return html`<button class="pos-item pos-formula" data-formula="${f.id}">${n ? html`<span class="pos-q">${n}</span>` : ''}<b>${f.name}</b><span>${cardsOn ? html`<span class="pos-pts">${formulaPoints(f)} pts</span> · ` : ''}${euros(f.price)}</span><small>${f.steps.map((st) => st.label).filter(Boolean).join(' + ')}</small></button>`;
      })}` : ''}${cats.map((c) => html`<h3 class="pos-cat">${c}</h3>${prods.filter((p) => (p.category || 'Autre') === c).map((p) => {
        const l = left[p.id];
        const out = l != null && l <= (inCart[p.id] || 0);
        return html`<button class="pos-item" style="--c:${CAT_COLORS[p.category] || CAT_COLORS.Autre}" data-add="${p.id}" ${out ? raw('disabled') : ''}>
          ${cart[p.id] ? html`<span class="pos-q">${cart[p.id]}</span>` : ''}<b>${p.name}</b><span>${cardsOn ? html`<span class="pos-pts">${productPoints(p)} pt${productPoints(p) > 1 ? 's' : ''}</span> · ` : ''}${euros(p.price)}</span>${l != null ? html`<small>${out ? 'Épuisé' : `Reste ${l - (inCart[p.id] || 0)}`}</small>` : ''}</button>`;
      })}`)}<h3 class="pos-cat">Autre montant</h3><button class="pos-item pos-free" data-act="free-amount"><b>Montant libre</b><span>prix saisi à la main</span></button>${!prods.length ? html`<div class="empty">Aucun produit. Ajoutez la carte dans l’administration (onglet Buvette).</div>` : ''}</section>
      <aside class="pos-cart card">
        <button type="button" class="till" data-act="till" aria-label="Voir les totaux et l’historique de la caisse">
          <span><small>Encaissé</small><b class="num">${lg ? euros(lg.total) : '—'}</b></span>
          <span><small>Espèces en caisse</small><b class="num">${lg ? euros(lg.cashExpected) : '—'}</b></span>
          <span class="till-go">Historique ›</span></button>
        <h3>Panier</h3>
        <div class="stack" style="gap:.4rem">${Object.entries(cart).filter(([, q]) => q).map(([k, q]) => { const l = lineOf(k); return html`<div class="row between cartline"><span>${q} × ${l.name}${l.sub ? html`<small class="muted">${l.sub}</small>` : ''}</span><span class="row"><b>${method === 'points' ? `${q * l.pts} pt${q * l.pts > 1 ? 's' : ''}` : euros(q * l.price)}</b><button class="btn danger sm icon" data-rm="${k}" aria-label="Retirer un ${l.name}">−</button></span></div>`; })}
          ${!any ? html`<p class="muted">Touchez un produit pour l’ajouter.</p>` : ''}</div>
        <div class="row between" style="border-top:1.5px solid var(--line);padding-top:.6rem"><span>Total</span><span class="num" style="font-size:2.4rem">${method === 'points' ? `${pts} pt${pts > 1 ? 's' : ''}` : euros(total)}</span></div>
        ${cardsOn && any ? html`<p class="small muted" style="margin:-.6rem 0 0;text-align:right">soit ${method === 'points' ? euros(total) : `${pts} pts`}</p>` : ''}
        <div class="paygrid" role="radiogroup" aria-label="Paiement">${Object.entries(methods).map(([k, l]) => html`<button class="pm pm-${k} ${method === k ? 'on' : ''}" data-method="${k}" role="radio" aria-checked="${method === k}">${l}</button>`)}</div>
        ${method === 'cash' && total ? html`<div class="givenbox"><span class="small">Donné</span><div class="givenbtns">${[...new Set([5, 10, 20, 50].filter((v) => v >= total).slice(0, 3))].map((v) => html`<button type="button" class="btn ghost sm" data-given="${v}">${v} €</button>`)}</div><input type="number" step="0.5" min="0" id="given" inputmode="decimal" aria-label="Montant donné" placeholder="autre"></div><p id="change" class="num change" aria-live="polite"></p>` : ''}
        <button class="btn block paybtn ${method ? `pm-${method}` : ''}" data-act="pay" ${any && method ? '' : raw('disabled')}>${payLabel}</button>
        <button class="linkbtn small" data-act="clear">Vider le panier</button>
        ${recent.length ? html`<div class="stack" style="gap:.3rem;margin-top:.5rem"><b class="small">Dernières opérations</b>${recent.map((s) => html`<div class="oprow small"><span>${hhmm(s.at)} · ${s.label} <span class="pmtag pm-${s.method}">${PAY_METHODS[s.method] || s.method}</span></span><span class="opamt">${opAmount(s)} ${MONEY_METHODS.includes(s.method) ? html`<button class="linkbtn small" data-fix="${s.id}">Corriger</button>` : ''}<button class="linkbtn small" data-cancel="${s.id}">Annuler</button></span></div>`)}</div>` : ''}
      </aside>
    </main>`,
    mount(root) {
      root.addEventListener('click', async (e) => {
        const add = e.target.closest('[data-add]'), rm = e.target.closest('[data-rm]'), m = e.target.closest('[data-method]'), act = e.target.closest('[data-act]'), cancel = e.target.closest('[data-cancel]');
        const fix = e.target.closest('[data-fix]'), given = e.target.closest('[data-given]');
        if (given) { const inp = $('#given', root); inp.value = given.dataset.given; inp.dispatchEvent(new Event('input', { bubbles: true })); return; }
        if (fix) {
          const op = (lg?.ops || []).find((o) => o.id === fix.dataset.fix) || (lastSale?.id === fix.dataset.fix ? { id: lastSale.id, total: lastSale.total, method: lastSale.method, label: lastSale.label } : null);
          if (op && (await fixPaymentFlow(ctx, pin, op))) ctx.rerender();
          return;
        }
        const fo = e.target.closest('[data-formula]');
        if (fo) { const key = await pickFormula(t, fo.dataset.formula, left, inCart); if (key) { cart[key] = (cart[key] || 0) + 1; navigator.vibrate?.(10); ctx.repaint(); } return; }
        if (add) { cart[add.dataset.add] = (cart[add.dataset.add] || 0) + 1; navigator.vibrate?.(10); ctx.repaint(); }
        if (rm) { cart[rm.dataset.rm] = Math.max(0, (cart[rm.dataset.rm] || 0) - 1); ctx.repaint(); }
        if (m) { method = m.dataset.method; ctx.repaint(); }
        if (act?.dataset.act === 'clear') { cart = {}; ctx.repaint(); }
        if (act?.dataset.act === 'rej-ok') { store.dismissRejected(t.id); ctx.repaint(); return; }
        if (act?.dataset.act === 'sell-card') return sellCard(ctx, pin);
        if (act?.dataset.act === 'free-amount') { if (await freeAmount(t, pin)) { barlog.at = 0; ctx.rerender(); } return; }
        if (act?.dataset.act === 'till') return showTill(ctx, pin);
        if (act?.dataset.act === 'check-card') {
          const code = await askCard(t, { title: 'Solde d’une carte', allowNew: false });
          if (!code) return;
          try { const c = await store.card(t.id, 'lookup', { code }, pin); rememberCard(t.id, c); const again = await modal({ title: `Carte ${c.code}${c.name ? ` · ${c.name}` : ''}`, ok: 'Recharger', cancel: 'Fermer', body: html`<p class="num" style="text-align:center;font-size:3.4rem;margin:0">${c.balance} pts</p>` }); if (again) sellCard(ctx, pin, c.code); }
          catch (err) { toast(err.message, 'err'); }
        }
        if (cancel && (await confirmBox('Annuler cette opération ?', 'Elle sera retirée des comptes ; les points sont rendus (ou retirés pour une recharge).', 'Annuler l’opération'))) {
          try { await store.sale(t.id, { cancel: cancel.dataset.cancel, items: [] }, pin); toast('Opération annulée'); barlog.at = 0; ctx.rerender(); } catch (err) { toast(err.message, 'err'); }
        }
        if (act?.dataset.act === 'pay') {
          const items = Object.entries(cart).filter(([, q]) => q).map(([k, qty]) => ({ ...lineOf(k).item, qty }));
          if (!items.length) return;
          if (method === 'points') {
            const code = await askCard(t, { title: 'Paiement par carte à points', total: `${pts} pts` });
            if (!code) return;
            const akey = `pts|${code}|${JSON.stringify(items)}`;
            try {
              const r = await store.sale(t.id, { items, method: 'points', card: code, sid: attemptSid(akey, 'pts-') }, pin);
              attemptDone(akey);
              rememberCard(t.id, { code: r.code, name: r.name, balance: r.balance });
              toast(`✓ ${r.name ? `${r.name} : ` : `Carte ${r.code} : `}−${r.pts} pts · reste ${r.balance} pts`, 'ok');
              navigator.vibrate?.([30, 40, 30]);
              cart = {}; method = null; barlog.at = 0; ctx.rerender();
            } catch (err) {
              if (err.status === 409) { const top = await modal({ title: 'Solde insuffisant', body: html`<p style="margin:0">${err.message}.</p>`, ok: 'Recharger la carte', cancel: 'Fermer' }); if (top) sellCard(ctx, pin, code); }
              else toast(err.message, 'err');
              if (err.status === 403) { sessionStorage.removeItem(pinKey); ctx.rerender(); }
            }
            return;
          }
          if (method === 'card') {
            const ok = await modal({ title: 'Paiement par carte', body: html`<p style="text-align:center;margin:0">Tapez sur le TPE :</p><p class="num" style="text-align:center;font-size:4.5rem;margin:0;line-height:1">${euros(total)}</p><p class="hint" style="text-align:center;margin:0">Validez ici une fois le ticket du TPE accepté.</p>`, ok: 'Paiement accepté', cancel: 'Paiement refusé / annulé' });
            if (!ok) return;
          }
          act.disabled = true;
          try {
            const akey = `sale|${method}|${JSON.stringify(items)}`;
            const sid = attemptSid(akey);
            const label = Object.entries(cart).filter(([, q]) => q).map(([k, q]) => `${q > 1 ? `${q} × ` : ''}${lineOf(k).name}`).join(', ');
            const r = await store.sale(t.id, { items, method, sid, by: store.role(t.id)?.name || '' }, pin);
            attemptDone(akey);
            if (r?.queued) toast(`Vente enregistrée hors ligne (${euros(total)})`);
            lastSale = { tid: t.id, id: sid, total, method, label, at: Date.now() };
            navigator.vibrate?.(30);
            cart = {}; method = null; barlog.at = 0;
            ctx.rerender();
          } catch (err) { toast(err.message, 'err'); act.disabled = false; if (err.status === 403) { sessionStorage.removeItem(pinKey); ctx.rerender(); } }
        }
      });
      if (showLast) { const h = setTimeout(() => ctx.repaint(), Math.max(0, 20000 - (Date.now() - lastSale.at)) + 50); this.cleanup = () => clearTimeout(h); }
      root.addEventListener('input', (e) => {
        if (e.target.id !== 'given') return;
        const g = +e.target.value || 0;
        const ch = $('#change', root);
        ch.textContent = g ? (g >= total ? `À rendre : ${euros(g - total)}` : `Manque ${euros(total - g)}`) : '';
        ch.classList.toggle('short', g > 0 && g < total);
      });
    },
  };
}

// ------------------------------------------------------------------ carte virtuelle du joueur
export async function carteView(ctx) {
  const { t } = ctx;
  const code = ctx.route.params[1];
  const key = ctx.route.query.k || (() => { try { return JSON.parse(localStorage.getItem(`rot:card:${t.id}`))?.key; } catch { return ''; } })();
  let c = null, err = '';
  try { c = await store.myCard(t.id, code, key); } catch (e) { err = e.message; }
  if (c) try { localStorage.setItem(`rot:card:${t.id}`, JSON.stringify({ code, key })); } catch { /* */ }
  return {
    title: `Carte buvette ${code}`,
    html: html`<main class="sheet" style="max-width:460px"><h1 class="sr">Carte buvette · ${t.name}</h1>
      ${err ? html`<div class="empty">${err}</div>` : html`<div class="card stack dark" style="background:var(--night);color:#fff;text-align:center">
        <span class="small" style="opacity:.8">${t.name} · carte buvette${c.name ? ` de ${c.name}` : ''}</span>
        <div class="num" style="font-size:5rem;line-height:1;color:var(--ball)">${c.balance}</div><b>points</b>
        <div class="qr" style="width:210px;margin:0 auto;background:#fff;padding:8px;border-radius:12px">${qrSvg(`${store.baseUrl()}#/carte/${t.id}/${code}?k=${key}`)}</div>
        <span>Montrez ce QR à la buvette, ou donnez le code <b class="num" style="font-size:1.6rem;color:var(--ball)">${code}</b></span></div>
      <div class="card"><h3>Historique</h3>${c.ops.length ? html`<table class="t"><tbody>${c.ops.map((o) => html`<tr><td class="small muted">${new Date(o.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</td><td>${o.label}</td><td class="n num" style="color:${o.delta > 0 ? 'var(--win)' : 'var(--loss)'}">${o.delta > 0 ? '+' : ''}${o.delta}</td></tr>`)}</tbody></table>` : html`<p class="muted" style="margin:0">Pas encore d’achat.</p>`}</div>
      <p class="small muted" style="text-align:center">Astuce : ajoutez cette page à l’écran d’accueil pour retrouver votre carte. <a href="#/t/${t.id}/buvette">Voir la carte de la buvette</a></p>`}
    </main>`,
  };
}

const PAY_COLORS = { cash: 'var(--court)', card: 'var(--court-deep)', lydia: 'var(--pink)', check: '#8FA6DE' };
/** Chiffres clés de la buvette : la tendance du chiffre d'affaires dans la soirée, le bénéfice, la caisse. */
function buvetteKpis(t, st) {
  const curve = salesByHalfHour(t.sales || []);
  let acc = 0;
  const cumul = curve.map((p) => (acc += p.v));
  return stats([
    stat({ key: 'bar-rev', value: st.revenue, fmt: 'eur', label: `chiffre d’affaires, ${plural(st.sales, 'vente')}`, spark: cumul }),
    stat({ key: 'bar-margin', value: st.margin, fmt: 'eur', label: 'bénéfice, prix d’achat déduit', meter: st.revenue > 0 ? [Math.max(0, st.margin), st.revenue] : null, tone: 'win', sub: st.revenue > 0 ? `${Math.round((100 * st.margin) / st.revenue)} % du chiffre d’affaires` : '' }),
    stat({ key: 'bar-cash', value: st.cash, fmt: 'eur', label: `attendus dans la caisse (fond ${euros(t.cashFund || 0)} + espèces)` }),
    stat({ key: 'bar-items', value: st.count, label: 'articles vendus', sub: st.offered ? `${euros(st.offered)} offerts aux bénévoles` : '' }),
  ]);
}
/** Ventes dans la soirée, moyens de paiement, meilleures ventes. */
function buvetteCharts(t, st) {
  const curve = salesByHalfHour(t.sales || []);
  const pay = MONEY_METHODS.filter((k) => k !== 'free').map((k) => ({ label: PAY_METHODS[k], value: st.byMethod[k] || 0, display: euros(st.byMethod[k] || 0), color: PAY_COLORS[k] }));
  const money = pay.reduce((a, x) => a + x.value, 0);
  const top = st.top.slice(0, 6);
  return html`<div class="card stack"><div class="row between"><h3 style="margin:0">Ventes dans la soirée</h3><span class="muted small">par demi-heure, en euros encaissés</span></div>${areaChart(curve, { fmt: euros, label: 'Chiffre d’affaires par demi-heure' })}</div>
    <div class="grid2">
      <div class="card stack"><h3 style="margin:0">Moyens de paiement</h3>${money ? donut(pay, { center: euros(money), centerSub: 'encaissés' }) : html`<p class="muted" style="margin:0">Pas encore d’encaissement.</p>`}
</div>
      <div class="card stack"><h3 style="margin:0">Meilleures ventes</h3>${top.length ? barList(top.map((p, i) => ({ label: p.name, value: p.qty, display: p.qty, sub: euros(p.revenue), hl: i === 0 }))) : html`<p class="muted" style="margin:0">Pas encore de vente.</p>`}</div>
    </div>`;
}

// ------------------------------------------------------------------ admin : buvette
export function adminBuvette(ctx) {
  const { t } = ctx;
  const st = buvetteStats(t);
  const base = store.baseUrl();
  return html`<div class="stack">
    <div class="row between"><h2 style="margin:0">Buvette</h2><div class="row"><a class="btn ball" href="#/caisse/${t.id}" target="_blank">Ouvrir la caisse</a><button class="btn ghost" data-act="export-sales">Exporter les ventes</button></div></div>
    ${buvetteKpis(t, st)}
    ${buvetteCharts(t, st)}
    ${st.stock.some((p) => p.low) ? html`<div class="next-step"><b>Stock bas :</b> ${st.stock.filter((p) => p.low).map((p) => `${p.name} (${p.left})`).join(', ')}</div>` : ''}
    <div class="card tscroll"><div class="row between"><h3 style="margin:0">Carte et stock</h3><button class="btn ghost sm" data-act="add-buvette">Ajouter un produit</button></div>
      <table class="t" style="margin-top:.5rem"><thead><tr><th>Produit</th><th>Catégorie</th><th class="n">Prix de vente</th>${t.pointsCards !== false ? html`<th class="n">Points</th>` : ''}<th class="n">Prix d’achat</th><th class="n">Stock de départ</th><th class="n">Vendus</th><th class="n">Reste</th><th class="n">CA</th>${t.lastYear ? html`<th class="n" title="Vendus la dernière fois">${t.lastYear.label}</th>` : ''}<th>En vente</th><th></th></tr></thead>
      <tbody>${(t.buvette || []).map((p, i) => { const s = st.stock[i] || {}; return html`<tr>
        <td><input type="text" data-path="buvette.${i}.name" aria-label="Nom du produit" value="${p.name}" style="min-width:140px"></td>
        <td><select data-path="buvette.${i}.category" aria-label="Catégorie de ${p.name}">${CATS.map((c) => html`<option ${p.category === c ? raw('selected') : ''}>${c}</option>`)}</select></td>
        <td><input type="number" step="0.1" min="0" data-type="num" data-path="buvette.${i}.price" aria-label="Prix de ${p.name}" value="${p.price}" style="width:90px"></td>
        ${t.pointsCards !== false ? html`<td><input type="number" step="1" min="0" data-type="nullnum" data-path="buvette.${i}.points" aria-label="Points de ${p.name}" value="${p.points ?? ''}" placeholder="${productPoints({ price: p.price })}" style="width:70px" title="Vide = arrondi du prix"></td>` : ''}
        <td><input type="number" step="0.01" min="0" data-type="num" data-path="buvette.${i}.cost" aria-label="Coût de revient de ${p.name}" value="${p.cost || ''}" placeholder="${productCost(t, { ...p, cost: 0 }).toFixed(2)}" style="width:90px" title="Vide = calculé depuis la recette"></td>
        <td><input type="number" step="1" min="0" data-type="nullnum" data-path="buvette.${i}.stock" aria-label="Stock de ${p.name}" value="${p.stock ?? ''}" style="width:90px" placeholder="∞"></td>
        <td class="n">${s.sold || 0}</td><td class="n" style="${s.low ? 'color:var(--loss);font-weight:700' : ''}">${s.left ?? '∞'}</td><td class="n">${euros(st.top.find((x) => x.pid === p.id)?.revenue || 0)}</td>${t.lastYear ? html`<td class="n muted">${t.lastYear.sold?.[p.id] ?? '—'}</td>` : ''}
        <td><input type="checkbox" data-path="buvette.${i}.active" ${p.active !== false ? raw('checked') : ''} aria-label="${p.name} en vente"></td>
        <td><div class="row" style="flex-wrap:nowrap"><button class="btn ghost sm" data-act="recipe" data-i="${i}">Recette${p.recipe?.length ? ` (${p.recipe.length})` : ''}</button><button class="btn danger sm" data-act="rm-buvette" data-i="${i}" aria-label="Supprimer">✕</button></div></td></tr>`; })}</tbody></table></div>
    ${formulasCard(t, st)}
    ${cardsCard(t)}
    ${ingredientsCard(t)}
    <div class="grid2">
      <form class="card stack" data-nosubmit><h3>Caisse</h3>
        <label class="f">Fond de caisse au départ (€)<input type="number" step="0.5" min="0" data-type="num" data-path="cashFund" value="${t.cashFund || 0}"></label>
        <label class="f">Code buvette <span class="hint">Pour les bénévoles qui tiennent la caisse (le code bénévole marche aussi)</span><input type="text" data-path="buvettePin" value="${t.buvettePin || ''}" inputmode="numeric" maxlength="8"></label>
        ${t.charity?.enabled ? html`<label class="check"><input type="checkbox" data-path="charity.includeBuvette" ${t.charity.includeBuvette ? raw('checked') : ''}> Reverser la buvette à la cagnotte (${t.charity.label})</label>` : ''}
      </form>
      <div class="card qrbox"><h3>Caisse sur téléphone ou tablette</h3><div class="qr">${qrSvg(`${base}#/caisse/${t.id}`)}</div><span class="hint">Scannez, puis saisissez le code buvette.</span></div>
    </div>
    ${accueilQrCard(t)}
  </div>`;
}

function formulasCard(t, st) {
  const fs = t.formulas || [];
  return html`<div class="card stack"><div class="row between"><div><h3 style="margin:0">Formules</h3><p class="hint" style="margin:0">Un prix unique pour plusieurs produits au choix, ex. sandwich + boisson + dessert. Le stock et la marge de chaque produit choisi sont décomptés.</p></div><button class="btn ghost sm" data-act="add-formula">Ajouter une formule</button></div>
    ${fs.length ? html`<div class="tscroll"><table class="t"><thead><tr><th>Formule</th><th class="n">Prix</th>${t.pointsCards !== false ? html`<th class="n">Points</th>` : ''}<th>Composition</th><th class="n">Vendues</th><th>En vente</th><th></th></tr></thead><tbody>${fs.map((f, i) => html`<tr>
      <td><input type="text" data-path="formulas.${i}.name" value="${f.name}" aria-label="Nom de la formule" style="min-width:130px"></td>
      <td><input type="number" step="0.5" min="0" data-type="num" data-path="formulas.${i}.price" value="${f.price}" aria-label="Prix de ${f.name}" style="width:80px"></td>
      ${t.pointsCards !== false ? html`<td><input type="number" step="1" min="0" data-type="nullnum" data-path="formulas.${i}.points" value="${f.points ?? ''}" placeholder="${formulaPoints({ price: f.price })}" aria-label="Points de ${f.name}" style="width:64px"></td>` : ''}
      <td class="small">${(f.steps || []).length ? f.steps.map((s2) => html`<div><b>${s2.label || 'Choix'}</b> : ${(s2.pids || []).map((id) => productById(t, id)?.name).filter(Boolean).join(', ') || html`<span class="muted">aucun produit</span>`}</div>`) : html`<span class="muted">À composer</span>`}</td>
      <td class="n">${st.top.find((x) => x.pid === `F:${f.id}`)?.qty || 0}</td>
      <td><input type="checkbox" data-path="formulas.${i}.active" ${f.active !== false ? raw('checked') : ''} aria-label="${f.name} en vente"></td>
      <td><div class="row" style="flex-wrap:nowrap"><button class="btn ghost sm" data-act="compose-formula" data-i="${i}">Composer</button><button class="btn danger sm" data-act="rm-formula" data-i="${i}" aria-label="Supprimer la formule">✕</button></div></td></tr>`)}</tbody></table></div>` : ''}</div>`;
}

function cardsCard(t) {
  const on = t.pointsCards !== false;
  const packs = t.cardPacks?.length ? t.cardPacks : DEFAULT_PACKS;
  const cs = cardsSummary(t);
  const cards = (t.cards || []).filter((c) => c.ops?.length).sort((a, b) => b.balance - a.balance);
  return html`<div class="card stack"><div class="row between"><div><h3 style="margin:0">Cartes à points</h3><p class="hint" style="margin:0">Le joueur achète une carte (ex. 10 € = 12 points) puis paie en points : pas de monnaie à rendre, file d’attente plus rapide.</p></div>
      <label class="check"><input type="checkbox" data-path="pointsCards" ${on ? raw('checked') : ''}> Activer</label></div>
    ${on ? html`
      <div class="kpis"><div class="kpi"><div class="v">${cs.count}</div><div class="l">cartes vendues${cs.blank ? ` · ${cs.blank} vierges` : ''}</div></div><div class="kpi"><div class="v">${euros(cs.money)}</div><div class="l">encaissés en cartes</div></div>
        <div class="kpi"><div class="v">${cs.used}</div><div class="l">points dépensés sur ${cs.issued}</div></div><div class="kpi"><div class="v">${cs.left}</div><div class="l">points restants sur les cartes</div></div></div>
      <div class="stack" style="gap:.5rem"><b class="small">Recharges proposées</b>
        ${packs.map((p, i) => html`<div class="row"><input type="number" min="1" step="1" data-type="num" data-path="cardPacks.${i}.price" value="${p.price}" style="width:90px" aria-label="Prix"> € =<input type="number" min="1" step="1" data-type="num" data-path="cardPacks.${i}.points" value="${p.points}" style="width:90px" aria-label="Points"> points<button class="btn danger sm" data-act="rm-pack" data-i="${i}" aria-label="Supprimer">✕</button></div>`)}
        <div><button class="btn ghost sm" data-act="add-pack">Ajouter une formule</button></div></div>
      <div class="row"><button class="btn ghost" data-act="blank-cards">Préparer 30 cartes papier à imprimer</button>${(t.cards || []).some((c) => !c.ops?.length) ? html`<a class="btn ghost" href="#/print/${t.id}/cartes" target="_blank">Imprimer les cartes vierges</a>` : ''}</div>
      ${cards.length ? html`<details><summary class="small">Voir les ${cards.length} cartes en circulation</summary><table class="t"><thead><tr><th>Code</th><th>Prénom</th><th class="n">Solde</th><th>Dernière opération</th></tr></thead><tbody>${cards.map((c) => html`<tr><td class="num">${c.code}</td><td>${c.name || '—'}</td><td class="n num">${c.balance}</td><td class="small muted">${c.ops.at(-1)?.label || ''}</td></tr>`)}</tbody></table></details>` : ''}`
    : ''}
  </div>`;
}

function ingredientsCard(t) {
  const ing = ingredientStats(t);
  return html`<div class="card tscroll"><div class="row between"><div><h3 style="margin:0">Matières premières</h3><p class="hint" style="margin:0">Consommation calculée : ventes × recettes. La suggestion = consommé + 10 %, pour vos achats de l’an prochain.</p></div>
    <div class="row"><button class="btn ghost sm" data-act="add-ing">Ajouter un ingrédient</button><button class="btn ghost sm" data-act="import-bar">Reprendre un autre tournoi</button><button class="btn ghost sm" data-act="export-ing">Liste d’achats</button></div></div>
    ${ing.length ? html`<table class="t" style="margin-top:.5rem"><thead><tr><th>Ingrédient</th><th>Unité</th><th class="n">Acheté</th><th class="n">Prix / unité</th><th class="n">Consommé</th><th class="n">Reste</th>${t.lastYear ? html`<th class="n">${t.lastYear.label}</th>` : ''}<th class="n">À prévoir</th><th></th></tr></thead>
    <tbody>${ing.map((x, i) => html`<tr>
      <td><input type="text" data-path="ingredients.${i}.name" aria-label="Nom de la matière première" value="${x.name}" style="min-width:130px"></td>
      <td><input type="text" data-path="ingredients.${i}.unit" aria-label="Unité de ${x.name}" value="${x.unit}" style="width:90px" placeholder="tranche, kg…"></td>
      <td><input type="number" step="any" min="0" data-type="nullnum" data-path="ingredients.${i}.bought" aria-label="Quantité achetée de ${x.name}" value="${x.bought ?? ''}" style="width:90px"></td>
      <td><input type="number" step="0.01" min="0" data-type="num" data-path="ingredients.${i}.price" aria-label="Prix unitaire de ${x.name}" value="${x.price || ''}" style="width:90px"></td>
      <td class="n">${x.used}</td><td class="n" style="${x.low ? 'color:var(--loss);font-weight:700' : ''}">${x.left ?? '—'}</td>${t.lastYear ? html`<td class="n muted">${x.last ?? '—'}</td>` : ''}<td class="n"><b>${x.suggest}</b></td>
      <td><button class="btn danger sm" data-act="rm-ing" data-i="${i}" aria-label="Supprimer">✕</button></td></tr>`)}</tbody></table>`
    : html`<p class="muted" style="margin:.5rem 0 0">Ajoutez pain, jambon, fromage… puis la recette de chaque produit : la consommation se calcule toute seule.</p>`}
  </div>`;
}

export function salesCsv(t) {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Heure', 'Produits', 'Total', 'Paiement', 'Annulée']];
  for (const s of t.sales || []) rows.push([new Date(s.at).toLocaleString('fr-FR'), s.items.map((i) => `${i.qty} × ${i.name}${i.parts ? ` [${i.parts.map((p) => p.name).join(', ')}]` : ''} (${i.price} €)`).join(' + '), String(s.total).replace('.', ','), PAY_METHODS[s.method] || s.method, s.cancelled ? 'oui' : '']);
  return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
}

// ------------------------------------------------------------------ admin : cagnotte
/** Cagnotte : le montant, la jauge vers l'objectif avec ses paliers, et d'où vient l'argent. */
function charityHero(t, x) {
  const c = t.charity || {};
  const miles = (filRougeOn(c) ? c.milestones || [] : []).filter((m) => m.amount);
  const max = Math.max(x.goal || 0, ...miles.map((m) => +m.amount), x.total, 1);
  const src = [
    { label: 'Déjà collecté avant', value: x.base, color: '#8FA6DE' },
    { label: 'Dons validés', value: x.don, color: 'var(--pink)' },
    c.includeFees ? { label: 'Inscriptions', value: x.fees, color: 'var(--court)' } : null,
    c.includeBuvette ? { label: `Buvette (${c.buvetteMode === 'revenue' ? 'recette' : 'bénéfice'})`, value: Math.max(0, x.bar), color: 'var(--court-deep)' } : null,
    x.pledgeOn ? { label: `${x.points} points × ${euros(c.pointPledge)}`, value: x.pledge, color: 'var(--win)' } : null,
  ].filter(Boolean).map((v) => ({ ...v, display: euros(v.value) }));
  return html`<div class="chero">
      <div class="chero-main"><div class="st-v"><span class="num" data-count="charity-${t.id}" data-to="${x.total}" data-fmt="eur">${euros(x.total)}</span></div>
        <p class="chero-l">${x.goal ? html`<b>${Math.round(x.pct)} %</b> de l’objectif de ${euros(x.goal)}${x.total < x.goal ? `, encore ${euros(x.goal - x.total)}` : ', objectif atteint'}` : 'collectés pour la cause'}${x.pending ? html`. <b>${plural(x.pending, 'don', 'dons')} à vérifier</b> ci-dessous.` : ''}</p>
        ${meterBar(x.total, max, { big: true, tone: 'pink', marks: [...miles.map((m) => ({ at: +m.amount, label: `${euros(m.amount)} : ${m.label}` })), ...(x.goal && x.goal < max ? [{ at: x.goal, label: 'Objectif' }] : [])], label: 'Progression de la cagnotte' })}
        ${miles.length ? html`<p class="small" style="margin:.5rem 0 0;opacity:.85">${x.next ? html`Prochain palier à <b>${euros(x.next.amount)}</b> : ${x.next.label}` : 'Tous les paliers sont atteints.'}</p>` : ''}
      </div>
      ${src.some((v) => v.value > 0) ? html`<div class="chero-src">${donut(src, { size: 112 })}</div>` : ''}
    </div>`;
}

export function adminCagnotte(ctx) {
  const { t } = ctx;
  const c = t.charity || {};
  if (!c.enabled) return html`<div class="empty"><h2>Tournoi solidaire ?</h2><p>Activez la cagnotte pour afficher en direct les dons, les paliers et le défi « chaque point compte ».</p><label class="check" style="justify-content:center"><input type="checkbox" data-path="charity.enabled"> Activer la cagnotte</label></div>`;
  const x = charityTotals(t);
  const fs = feesSummary(t);
  const pending = (c.donations || []).filter((d) => !d.validated && !d.rejected);
  return html`<div class="stack">
    <div class="row between"><h2 style="margin:0">Cagnotte ${c.label}</h2>${c.hidden ? '' : html`<a class="btn ghost" href="#/live/${t.id}" target="_blank">Voir sur le grand écran</a>`}</div>
    <label class="check card flat" style="padding:.6rem .8rem"><input type="checkbox" data-path="charity.hidden" ${c.hidden ? raw('checked') : ''}> <span><b>Masquer la cagnotte au public</b> <span class="hint">Plus de montant ni de panneau sur le grand écran, le portail et les affiches. Les dons et le suivi restent ici.</span></span></label>
    ${charityHero(t, x)}
    ${pending.length ? html`<div class="card stack"><h3 style="margin:0">Dons à vérifier</h3>${pending.map((d) => html`<div class="row between" data-don="${d.id}"><span><b>${d.name}</b> · ${euros(d.amount)} · ${({ online: 'en ligne', cash: 'espèces', card: 'carte', lydia: 'Lydia' })[d.method] || ''}${d.message ? html` · <i>« ${d.message} »</i>` : ''}</span><span class="row"><button class="btn sm" data-act="don-ok">Valider</button><button class="btn danger sm" data-act="don-no">Refuser</button></span></div>`)}</div>` : ''}
    <div class="grid2">
      <form class="card stack" data-nosubmit><h3>Sources de la cagnotte</h3>
        <div class="grid2"><label class="f">Objectif (€)<input type="number" min="0" data-type="num" data-path="charity.goal" value="${c.goal}"></label>
        <label class="f">Déjà collecté avant (€)<input type="number" min="0" data-type="num" data-path="charity.raised" value="${c.raised}"></label></div>
        <label class="check"><input type="checkbox" data-path="charity.includeFees" ${c.includeFees ? raw('checked') : ''}> Inscriptions encaissées (${euros(fs.paid)} sur ${euros(fs.due)})</label>
        <label class="check"><input type="checkbox" data-path="charity.includeBuvette" ${c.includeBuvette ? raw('checked') : ''}> Buvette</label>
        ${c.includeBuvette ? html`<label class="f">Compter pour la buvette<select data-path="charity.buvetteMode"><option value="margin" ${c.buvetteMode !== 'revenue' ? raw('selected') : ''}>Le bénéfice (recette − achats)</option><option value="revenue" ${c.buvetteMode === 'revenue' ? raw('selected') : ''}>Toute la recette (produits offerts)</option></select></label>` : ''}
        ${donSettings(t)}
      </form>
      <form class="card stack" data-nosubmit><h3>Fil rouge de la soirée</h3>
        <label class="check"><input type="checkbox" data-path="charity.filRouge" ${filRougeOn(c) ? raw('checked') : ''}> <span><b>Activer un fil rouge</b> <span class="hint">(facultatif : rien ne s’affiche s’il n’est pas coché)</span></span></label>
        ${filRougeOn(c) ? html`
        <p class="hint" style="margin:0"><b>Chaque point compte :</b> un partenaire (ou le club) s’engage à verser une somme par point marqué. Le compteur tourne en direct sur le grand écran à chaque point saisi.</p>
        <div class="grid2"><label class="f">€ par point marqué<input type="number" min="0" step="0.01" data-type="num" data-path="charity.pointPledge" value="${c.pointPledge || 0}"></label>
        <label class="f">Plafond (€, facultatif)<input type="number" min="0" data-type="num" data-path="charity.pledgeCap" value="${c.pledgeCap || ''}"></label></div>
        <label class="f">Offert par<input type="text" data-path="charity.pledgeSponsor" value="${c.pledgeSponsor || ''}" placeholder="Nom du partenaire"></label>
        <p class="hint" style="margin:0"><b>Paliers et défis :</b> à chaque montant atteint, un défi se débloque à l’écran (l’arbitre en tutu, le président au service…).</p>
        ${(c.milestones || []).map((m, i) => html`<div class="row"><input type="number" min="0" data-type="num" data-path="charity.milestones.${i}.amount" value="${m.amount}" style="width:110px" aria-label="Montant"> €<input type="text" data-path="charity.milestones.${i}.label" value="${m.label}" style="flex:1" aria-label="Défi"><button class="btn danger sm" data-act="rm-mile" data-i="${i}">✕</button></div>`)}
        <div><button class="btn ghost sm" data-act="add-mile">Ajouter un palier</button></div>
      ` : ''}
      </form>
    </div>
    <div class="card stack"><div class="row between"><h3 style="margin:0">Dons</h3><button class="btn sm" data-act="add-don">Ajouter un don (urne, chèque…)</button></div>
      ${(c.donations || []).filter((d) => d.validated).length ? html`<table class="t"><tbody>${(c.donations || []).filter((d) => d.validated).slice().reverse().map((d) => html`<tr data-don="${d.id}"><td>${new Date(d.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</td><td><b>${d.name}</b>${d.anonymous ? ' (anonyme à l’écran)' : ''}${d.message ? html`<br><span class="hint">« ${d.message} »</span>` : ''}</td><td class="n">${euros(d.amount)}</td><td><button class="btn danger sm" data-act="don-del" aria-label="Supprimer">✕</button></td></tr>`)}</tbody></table>` : html`<p class="muted" style="margin:0">Aucun don enregistré pour l’instant.</p>`}
    </div>
  </div>`;
}

/** Actions admin buvette/cagnotte ; renvoie true si gérée. */
/** Composition d'une formule : pour chaque étape, les produits au choix. Renvoie les étapes, ou null si annulé. */
async function composeFormula(t, f) {
  const prods = (t.buvette || []).filter((p) => p.id && p.name);
  if (!prods.length) { toast('Ajoutez d’abord des produits à la carte', 'err'); return null; }
  const steps = [...(f.steps || []), { label: '', pids: [] }].slice(0, 5);
  const r = await modal({ title: `Composer : ${f.name || 'formule'}`, wide: true, ok: 'Enregistrer',
    body: html`<p class="hint" style="margin:0">Pour chaque étape, cochez les produits au choix. Une étape sans produit coché est ignorée.</p>
      ${steps.map((s2, k) => html`<fieldset class="fpick"><legend><input type="text" name="l${k}" value="${s2.label}" placeholder="${k === steps.length - 1 ? 'Autre étape (facultatif)' : 'Nom de l’étape'}" maxlength="30" aria-label="Nom de l’étape ${k + 1}"></legend>
        <div class="fpick-opts">${prods.map((p) => html`<label class="fopt"><input type="checkbox" name="p${k}_${p.id}" ${(s2.pids || []).includes(p.id) ? raw('checked') : ''}><span>${p.name}</span></label>`)}</div></fieldset>`)}` });
  if (!r) return null;
  const out = steps.map((_, k) => ({ label: String(r[`l${k}`] || '').trim(), pids: prods.filter((p) => r[`p${k}_${p.id}`]).map((p) => p.id) })).filter((s2) => s2.pids.length);
  if (!out.length) { toast('Cochez au moins un produit', 'err'); return null; }
  return out;
}

export async function barActions(ctx, act, b, save) {
  const { t } = ctx;
  const did = b.closest('[data-don]')?.dataset.don;
  switch (act) {
    case 'add-buvette': await save((d) => { (d.buvette ??= []).push({ id: uid(5), name: '', price: 1, cost: 0, stock: null, category: 'Boissons', active: true }); }); return true;
    case 'rm-buvette': await save((d) => { d.buvette.splice(+b.dataset.i, 1); }); return true;
    case 'export-sales': download(`${t.id}-buvette.csv`, salesCsv(t), 'text/csv;charset=utf-8'); return true;
    case 'add-pack': await save((d) => { d.cardPacks = [...(d.cardPacks?.length ? d.cardPacks : DEFAULT_PACKS), { price: 15, points: 18 }]; }); return true;
    case 'rm-pack': await save((d) => { d.cardPacks = (d.cardPacks?.length ? d.cardPacks : DEFAULT_PACKS).filter((_, i) => i !== +b.dataset.i); }); return true;
    case 'blank-cards':
      try { await store.card(t.id, 'blank', { n: 30 }); toast('30 cartes prêtes : imprimez-les', 'ok'); location.hash = `#/print/${t.id}/cartes`; } catch (e) { toast(e.message, 'err'); }
      return true;
    case 'add-formula': {
      const nf = { id: uid(5), name: 'Menu', price: 6, points: null, active: true, steps: [{ label: 'Plat', pids: [] }, { label: 'Boisson', pids: [] }, { label: 'Dessert', pids: [] }] };
      const steps = await composeFormula(t, nf);
      if (!steps) return true;
      await save((d) => { (d.formulas ??= []).push({ ...nf, steps }); }, 'Formule ajoutée : donnez-lui un nom et un prix');
      return true;
    }
    case 'rm-formula':
      if (!(await confirmBox('Supprimer cette formule ?', 'Les ventes déjà faites restent dans le bilan.', 'Supprimer'))) return true;
      await save((d) => { d.formulas.splice(+b.dataset.i, 1); }); return true;
    case 'compose-formula': {
      const i = +b.dataset.i;
      const f = t.formulas?.[i];
      const steps = f && (await composeFormula(t, f));
      if (!steps) return true;
      await save((d) => { if (d.formulas?.[i]) d.formulas[i].steps = steps; }, 'Formule enregistrée');
      return true;
    }
    case 'add-ing': await save((d) => { (d.ingredients ??= []).push({ id: uid(5), name: '', unit: 'pièce', bought: null, price: 0 }); }); return true;
    case 'rm-ing': await save((d) => { d.ingredients.splice(+b.dataset.i, 1); }); return true;
    case 'export-ing': {
      const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const rows = [['Ingrédient', 'Unité', 'Acheté', 'Consommé', 'Reste', 'À prévoir la prochaine fois']].concat(ingredientStats(t).map((x) => [x.name, x.unit, x.bought ?? '', x.used, x.left ?? '', x.suggest]));
      download(`${t.id}-achats.csv`, '\uFEFF' + rows.map((r) => r.map(cell).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
      return true;
    }
    case 'recipe': {
      const i = +b.dataset.i;
      const p = t.buvette[i];
      const ings = t.ingredients || [];
      if (!ings.length) { toast('Ajoutez d’abord des ingrédients (tableau Matières premières)', 'err'); return true; }
      const cur = Object.fromEntries((p.recipe || []).map((r) => [r.iid, r.qty]));
      const r = await modal({ title: `Recette : ${p.name || 'produit'}`, body: html`<p class="hint" style="margin:0">Quantité de chaque ingrédient pour <b>un</b> produit vendu (ex. 0,33 baguette, 2 tranches).</p>
        ${ings.map((x) => html`<label class="row between"><span>${x.name} <span class="muted small">(${x.unit})</span></span><input type="number" step="any" min="0" name="q_${x.id}" value="${cur[x.id] ?? ''}" style="width:110px"></label>`)}`, ok: 'Enregistrer la recette' });
      if (!r) return true;
      await save((d) => { d.buvette[i].recipe = ings.map((x) => ({ iid: x.id, qty: +r[`q_${x.id}`] || 0 })).filter((x) => x.qty > 0); }, 'Recette enregistrée');
      return true;
    }
    case 'import-bar': {
      const list = (await store.list()).filter((x) => x.id !== t.id);
      if (!list.length) { toast('Aucun autre tournoi enregistré', 'err'); return true; }
      const r = await modal({ title: 'Reprendre la buvette d’un autre tournoi', body: html`<label class="f">Tournoi<select name="src">${list.map((x) => html`<option value="${x.id}">${x.name} (${x.date || ''})</option>`)}</select></label>
        <p class="hint" style="margin:0">La carte, les recettes et les ingrédients sont copiés. Les ventes et consommations de ce tournoi s’affichent en colonne de comparaison pour ajuster vos achats.</p>`, ok: 'Reprendre' });
      if (!r) return true;
      const src = await store.get(r.src);
      if (!src) return true;
      const ist = ingredientStats(src);
      const sold = {};
      for (const sx of (src.sales || []).filter((x) => !x.cancelled)) for (const it of consumed(sx.items)) sold[it.pid] = (sold[it.pid] || 0) + it.qty;
      await save((d) => {
        d.buvette = structuredClone(src.buvette || []).map((p) => ({ ...p, stock: null }));
        d.formulas = structuredClone(src.formulas || []);
        d.ingredients = structuredClone(src.ingredients || []).map((x) => ({ ...x, bought: ist.find((y) => y.id === x.id)?.suggest ?? null }));
        d.lastYear = { label: (src.date || '').slice(0, 4) || 'Avant', name: src.name, sold, consumed: Object.fromEntries(ist.map((x) => [x.id, x.used])) };
      }, 'Buvette reprise : quantités d’achat pré-remplies');
      return true;
    }
    case 'add-mile': await save((d) => { (d.charity.milestones ??= []).push({ amount: (d.charity.milestones?.at(-1)?.amount || 0) + 250, label: 'Nouveau défi' }); }); return true;
    case 'rm-mile': await save((d) => { d.charity.milestones.splice(+b.dataset.i, 1); }); return true;
    case 'don-ok': await save((d) => { const x = d.charity.donations.find((y) => y.id === did); x.validated = true; }, 'Don validé'); return true;
    case 'don-no': await save((d) => { const x = d.charity.donations.find((y) => y.id === did); x.rejected = true; }); return true;
    case 'don-del':
      if (!(await confirmBox('Supprimer ce don ?', 'Il sera retiré du total de la cagnotte.', 'Supprimer'))) return true;
      await save((d) => { d.charity.donations = d.charity.donations.filter((y) => y.id !== did); }); return true;
    case 'add-don': {
      const r = await modal({ title: 'Ajouter un don', body: html`<div class="grid2"><label class="f">Donateur<input type="text" name="name" required maxlength="60"></label><label class="f">Montant (€)<input type="number" name="amount" min="0.5" step="0.5" required></label></div>
        <label class="f">Moyen<select name="method"><option value="cash">Espèces (urne)</option><option value="check">Chèque</option><option value="card">Carte</option><option value="online">En ligne</option><option value="lydia">Lydia / Wero</option></select></label>
        <label class="f">Message pour l’écran<input type="text" name="message" maxlength="140"></label><label class="check"><input type="checkbox" name="anonymous"> Anonyme à l’écran</label>`, ok: 'Ajouter' });
      if (!r) return true;
      await save((d) => { (d.charity.donations ??= []).push({ id: uid(6), name: r.name, amount: +r.amount, method: r.method, message: r.message, anonymous: r.anonymous, at: new Date().toISOString(), validated: true }); }, 'Don ajouté');
      return true;
    }
    default: return false;
  }
}

/** QR de l'accueil sur tablette : affiché dans l'onglet Accueil et dans l'onglet Buvette de la gestion. */
export function accueilQrCard(t) {
  const url = `${store.baseUrl()}#/accueil/${t.id}`;
  const code = t.buvettePin || t.volunteerPin;
  return html`<div class="card qrbox accqr"><div class="qr">${qrSvg(url)}</div>
    <div class="stack" style="gap:.4rem"><h3 style="margin:0">Accueil des équipes sur tablette</h3>
      <p class="hint" style="margin:0">Scannez avec la tablette des bénévoles. Ils pointent les arrivées et peuvent encaisser un montant pour la buvette. Le même code ouvre aussi la caisse.</p>
      <p style="margin:0">Code à saisir : ${code ? html`<b class="num" style="font-size:1.4rem">${code}</b> <span class="hint">(${t.buvettePin ? 'code buvette' : 'code bénévole'})</span>` : html`<b>aucun</b> <span class="hint">: définissez un code buvette dans l’onglet Buvette</span>`}</p>
      <div class="row"><a class="btn sm" href="#/accueil/${t.id}" target="_blank">Ouvrir ici</a><button class="btn ghost sm" data-act="copy" data-text="${url}">Copier le lien</button></div></div></div>`;
}
