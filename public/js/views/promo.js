import { store } from '../store.js';
import { activeSponsors, sponsorBadge, html, raw, toStr, toast, fmtDate, euros, plural, download, clubMark, contrastInk, safeUrl, $ } from '../ui.js';
import { SPORTS, swissRounds } from '../engine.js';
import { FORMATS, PROVIDERS } from './settings.js';
import qrcode from '../../vendor/qrcode.mjs';
import { charityCard, declareDonation } from './charity.js';
import { LEVELS } from '../club.js';

/** Pour que chacun se situe de la même façon : ce que veut dire chaque niveau. */
const LEVEL_HINTS = { 1: 'Je découvre ou je joue rarement', 2: 'Je joue pour le plaisir, de temps en temps', 3: 'Je joue régulièrement, je maîtrise les bases', 4: 'Je joue ou j’ai joué en compétition' };
import { teamDue, barOption } from '../money.js';
import { sportIcon } from '../icons.js';

import { signupOn, signupSettings, placesLeft as signupLeft } from '../modules/signup/logic.js';
import { tournamentRules } from '../rules.js';

const placesLeft = (t) => (signupOn(t) ? signupLeft(t) : Math.max(0, (t.registration.maxTeams || 0) - t.teams.filter((x) => x.status === 'confirmed').length));
const fmtWhen = (iso) => new Date(iso).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/** Comment se passe le tournoi : affiché à l'inscription (et repris dans le mail de confirmation). */
export function formatExplain(t) {
  return html`<div class="card flat stack" style="text-align:left;gap:.6rem"><h3 style="margin:0">Comment se passe le tournoi</h3>
    <dl class="fexp">${tournamentRules(t).filter((r) => !['La buvette'].includes(r.title)).map((r) => html`<dt>${r.title}</dt><dd>${r.text}</dd>`)}</dl></div>`;
}

function formatLine(t) {
  const f = t.format;
  if (f.type === 'roundrobin') return `Tout le monde se rencontre${f.legs > 1 ? ` ${f.legs} fois` : ''}${f.finalsTop ? ', puis phase finale' : ''}`;
  if (f.type === 'melee') return 'Mêlée : nouvelles équipes à chaque rotation, classement individuel';
  if (f.type === 'swiss') return `Ronde suisse : ${swissRounds(f, t.teams.filter((x) => x.status === 'confirmed').length || t.registration?.maxTeams || 8)} matchs contre des équipes de votre niveau${f.finalsTop ? ', puis phase finale' : ''}`;
  if (f.type === 'pools') return `Poules puis ${f.finals === 'double' ? 'double élimination' : 'phases finales'}${+f.tiers === 3 ? ', consolante et super-consolante' : (+f.tiers || (f.consolation ? 2 : 1)) === 2 ? ' et consolante' : ''}`;
  return FORMATS[f.type]?.label;
}

function ics(t) {
  const d = (t.date || '').replace(/-/g, '');
  const [h, m] = (t.startTime || '09:00').split(':');
  const esc = (s) => String(s || '').replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Rotation//FR', 'BEGIN:VEVENT', `UID:${t.id}@rotation`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`, `DTSTART:${d}T${h}${m}00`, `DTEND:${d}T${String(Math.min(23, +h + 6)).padStart(2, '0')}${m}00`, `SUMMARY:${esc(t.name)}`, `LOCATION:${esc([t.venue, t.address].filter(Boolean).join(', '))}`, `DESCRIPTION:${esc(t.tagline || t.description)}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}

export async function view(ctx) {
  const { t } = ctx;
  const left = placesLeft(t);
  const r = t.registration;
  const ink = contrastInk(t.theme || '#1E3F94');
  const sports = [...new Set(t.courts.map((c) => c.sport))].map((k) => SPORTS[k]);
  return {
    title: t.name,
    html: html`<section class="promo-hero" style="background:${t.theme || 'var(--court)'};${ink ? 'color:var(--ink)' : ''}"><div class="in">
      <div>
        <a href="#/" class="brand" style="${ink ? 'color:var(--ink)' : ''};font-size:1.1rem;margin-bottom:1.5rem">${clubMark(t)}<span>${t.organizer || 'Rotation'}</span></a>
        <div class="when" style="${ink ? 'color:var(--ink)' : ''}">${fmtDate(t.date, { weekday: 'long', day: 'numeric', month: 'long' })} · ${t.startTime.replace(':', ' h ')}</div>
        <h1>${t.name}</h1>
        ${t.tagline ? html`<p style="font-size:1.25rem;max-width:32em">${t.tagline}</p>` : ''}
        <div class="promo-facts">
          <div><b class="sportrow">${[...new Set(t.courts.map((c) => c.sport))].map((k) => sportIcon(k))}</b><small>${sports.map((s) => s.label).join(', ')}</small></div>
          <div><b>${r.maxTeams}</b><small>équipes de ${r.minPlayers} à ${r.maxPlayers}</small></div>
          <div><b>${r.fee ? euros(r.fee) : 'Gratuit'}</b><small>${r.fee ? (r.feeMode === 'player' ? 'par joueur (minimum)' : 'par équipe') : 'participation libre'}</small></div>
          <div><b>${t.venue || '—'}</b><small>${t.address || ''}</small></div>
        </div>
        ${r.open ? html`<div class="stack" style="max-width:420px">
          <div class="places"><i style="width:${(100 * (r.maxTeams - left)) / (r.maxTeams || 1)}%"></i></div>
          <span>${left ? `${plural(left, 'place restante', 'places restantes')} sur ${r.maxTeams}` : 'Complet : inscription possible en liste d’attente'}</span>
          <div class="row"><a class="btn ${ink ? '' : 'ball'}" href="#/inscription/${t.id}" style="min-height:52px;font-size:1.1rem">${r.maxTeams && !left ? 'Rejoindre la liste d’attente' : 'Inscrire mon équipe'}</a><button class="btn ghost" style="${ink ? '' : 'color:#fff;border-color:rgba(255,255,255,.4)'}" data-act="ics">Ajouter à mon agenda</button></div>
        </div>` : html`<a class="btn ball" href="#/t/${t.id}">Suivre le tournoi en direct</a>`}
      </div>
      <canvas id="poster" width="1080" height="1350" class="poster-preview" aria-label="Affiche du tournoi"></canvas>
    </div></section>
    <main class="wrap narrow stack">
      ${charityCard(t)}
      ${t.description ? html`<div class="card"><h2>Le tournoi</h2><p style="white-space:pre-line">${t.description}</p><p><b>Format :</b> ${formatLine(t)}.</p>${t.infos ? html`<p style="white-space:pre-line" class="muted">${t.infos}</p>` : ''}</div>` : ''}
      <div class="card stack"><h2>Partager</h2>
        <div class="share">
          <a class="btn ghost sm" target="_blank" rel="noopener" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(location.href)}">Facebook</a>
          <a class="btn ghost sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`${t.name} — ${fmtDate(t.date)} ${location.href}`)}">WhatsApp</a>
          <a class="btn ghost sm" target="_blank" rel="noopener" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(location.href)}">LinkedIn</a>
          <button class="btn ghost sm" data-act="share">Partager…</button>
          <button class="btn ghost sm" data-act="poster">Télécharger l’affiche</button>
        </div>
        ${[t.social?.facebook, t.social?.instagram, t.social?.website].some(Boolean) ? html`<p class="small" style="margin:0">Suivez-nous : ${t.social.facebook ? html`<a href="${safeUrl(t.social.facebook)}" target="_blank" rel="noopener noreferrer">Facebook</a> ` : ''}${t.social.instagram ? html`<a href="${safeUrl(t.social.instagram)}" target="_blank" rel="noopener noreferrer">Instagram</a> ` : ''}${t.social.website ? html`<a href="${safeUrl(t.social.website)}" target="_blank" rel="noopener noreferrer">Site web</a>` : ''}</p>` : ''}
      </div>
      ${activeSponsors(t).length ? html`<div class="card"><h2>Nos partenaires</h2><div class="row" style="gap:1rem">${activeSponsors(t).map((s) => sponsorBadge(s, { height: 70 }))}</div></div>` : ''}
      <p class="small muted">Le jour J, suivez les matchs en direct sur <a href="#/t/${t.id}">le portail du tournoi</a>. ${t.contact ? `Contact : ${t.contact}` : ''}</p>
    </main>`,
    async mount(root) {
      const cv = $('#poster', root);
      drawPoster(cv, t, 'post', store.baseUrl());
      root.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        if (b.dataset.act === 'declare-don') declareDonation(t);
        if (b.dataset.act === 'ics') download(`${t.id}.ics`, ics(t), 'text/calendar');
        if (b.dataset.act === 'poster') (await posterCanvas(t, 'post', store.baseUrl())).toBlob((blob) => download(`affiche-${t.id}.png`, blob));
        if (b.dataset.act === 'share') {
          try { await navigator.share({ title: t.name, text: t.tagline, url: location.href }); } catch { navigator.clipboard?.writeText(location.href); toast('Lien copié', 'ok'); }
        }
      });
    },
  };
}

// ------------------------------------------------------------------ inscription
export async function registerView(ctx) {
  const { t } = ctx;
  const r = t.registration;
  const left = placesLeft(t);
  const closed = !r.open || t.archived || (r.deadline && new Date(r.deadline + 'T23:59:59') < new Date());
  return {
    title: `Inscription · ${t.name}`,
    html: html`<header class="topbar" style="background:${t.theme || 'var(--ink)'}"><div class="in"><a class="brand ${contrastInk(t.theme || '#1B1D3A')}" href="#/p/${t.id}" style="${contrastInk(t.theme || '#1B1D3A') ? 'color:var(--ink)' : ''}">${clubMark(t)}<span>${t.name}</span></a></div></header>
    <h1 class="sr">Inscription · ${t.name}</h1>
    <main class="wrap narrow" id="reg">
      ${closed ? html`<div class="empty"><h2>Les inscriptions sont fermées</h2><p>Contactez l’organisation : ${t.contact || t.organizer}</p></div>` : html`
      ${t.entry === 'players' ? html`<form class="card stack" id="playerform">
        <div><h2 style="margin:0">Je m’inscris</h2><p class="muted" style="margin:0">${fmtDate(t.date)} · ${t.startTime}${t.endTime ? `–${t.endTime}` : ''} · ${t.venue}${r.fee ? ` · ${euros(r.fee)}` : ''}</p></div>
        <p class="small muted" style="margin:0">Inscription individuelle : les équipes sont formées sur place, équilibrées selon le niveau de chacun.</p>
        ${(t.players || []).length || t.plan ? html`<p class="regplan">${(t.players || []).length ? html`<b class="num">${(t.players || []).length}</b> inscrit${(t.players || []).length > 1 ? 's' : ''} pour l’instant.` : ''}${t.plan ? html` Formule prévue : <b>${t.plan.teams} équipes</b>, ${String(t.plan.formatLabel || '').toLowerCase()}.` : ''}</p>` : ''}
        <label class="f">Prénom et nom<input type="text" name="name" required maxlength="60" autocomplete="name"></label>
        <fieldset class="lvpick"><legend>Mon niveau</legend>
          ${Object.entries(LEVELS).map(([k, l]) => html`<label><input type="radio" name="level" value="${k}" ${k === '2' ? raw('checked') : ''}><span><b class="num">${k}</b><b>${l}</b><small>${LEVEL_HINTS[k]}</small></span></label>`)}
        </fieldset>
        <label class="f">Genre <span class="hint">Facultatif, pour équilibrer les équipes mixtes</span><select name="gender"><option value="">Je ne précise pas</option><option value="F">Femme</option><option value="H">Homme</option></select></label>
        <label class="f">E-mail ou téléphone <span class="hint">Facultatif</span><input type="text" name="contact" maxlength="120"></label>
        <button class="btn ball block" style="min-height:52px">M’inscrire</button>
      </form>` : html`<form class="card stack" id="regform">
        <div><h2 style="margin:0">Inscrire mon équipe</h2><p class="muted" style="margin:0">${fmtDate(t.date)} · ${t.venue} · ${r.fee ? `${euros(r.fee)} par ${r.feeMode === 'player' ? 'joueur' : 'équipe'}` : 'gratuit'}</p></div>
        ${!left ? html`<p class="pill warn">Complet : votre équipe sera placée en liste d’attente.${signupOn(t) ? ' Si une place se libère, elle vous est proposée dans l’ordre de la liste.' : ''}</p>` : html`<p class="small muted" style="margin:0">${plural(left, 'place restante', 'places restantes')}.${r.requireValidation ? ' L’organisation valide chaque inscription.' : ''}${signupOn(t) && r.fee > 0 ? ` Votre place est bloquée ${signupSettings(t).holdHours} h : réglez l’inscription dans ce délai pour la garder.` : ''}</p>`}
        <label class="f">Nom de l’équipe<input type="text" name="name" required maxlength="40" autocomplete="off"></label>
        <div class="grid2"><label class="f">Capitaine<input type="text" name="captain" required maxlength="60" autocomplete="name"></label><label class="f">Téléphone<input type="tel" name="phone" required autocomplete="tel"></label></div>
        <label class="f">E-mail<input type="email" name="email" required autocomplete="email"></label>
        <label class="f">Niveau de l’équipe<select name="level"><option value="1">Confirmé (compétition)</option><option value="2" selected>Intermédiaire (loisir régulier)</option><option value="3">Débutant</option></select><span class="hint">Sert à équilibrer les poules.</span></label>
        <label class="f">Joueurs <span class="hint">De ${r.minPlayers} à ${r.maxPlayers}, un prénom et nom par ligne</span><textarea name="players" rows="${Math.max(4, r.minPlayers)}" required></textarea></label>
        ${r.barCard?.enabled ? html`<label class="check card flat" style="padding:.8rem"><input type="checkbox" name="barOption"> <span><b>Ajouter la carte buvette</b> : ${euros(r.barCard.price)}${r.barCard.per === 'player' ? ' par joueur' : ''} = ${r.barCard.points} points${r.barCard.per === 'player' ? ' par joueur' : ''} <span class="hint">Payée avec l’inscription, utilisable toute la soirée à la buvette, sans monnaie.</span></span></label>` : ''}
        <label class="f">Un mot pour l’organisation <span class="hint">Facultatif</span><textarea name="comment" rows="2" maxlength="300"></textarea></label>
        <label class="check"><input type="checkbox" name="consent" required> <span class="small">J’accepte que ces informations servent uniquement à l’organisation du tournoi. Elles sont supprimées après l’événement.</span></label>
        <button class="btn ball block" style="min-height:52px">Inscrire mon équipe</button>
      </form>`}`}
    </main>`,
    keep: () => true, // ne jamais redessiner le formulaire (ni la confirmation) pendant la saisie
    mount(root) {
      $('#playerform', root)?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.target;
        f.querySelector('button').disabled = true;
        try {
          await store.register(t.id, { kind: 'player', name: f.name.value, level: f.level.value, gender: f.gender.value, contact: f.contact.value });
          $('#reg', root).innerHTML = toStr(html`<div class="card stack" style="text-align:center"><h2>C’est noté, ${f.name.value.split(' ')[0]} !</h2><p>Rendez-vous ${fmtDate(t.date)} à ${t.startTime}. Les équipes seront tirées sur place.</p><a class="btn ghost" href="#/p/${t.id}">Page du tournoi</a></div>`);
        } catch (err) { toast(err.message, 'err'); f.querySelector('button').disabled = false; }
      });
      $('#regform', root)?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.target;
        const players = f.players.value.split('\n').map((s) => s.trim()).filter(Boolean);
        if (players.length < r.minPlayers || players.length > r.maxPlayers) return toast(`Indiquez entre ${r.minPlayers} et ${r.maxPlayers} joueurs`, 'err');
        const btn = f.querySelector('button');
        btn.disabled = true;
        try {
          const res = await store.register(t.id, { name: f.name.value, captain: f.captain.value, phone: f.phone.value, email: f.email.value, level: f.level.value, players, comment: f.comment.value, barOption: !!f.barOption?.checked });
          $('#reg', root).innerHTML = confirmation(t, res.team, f.email.value);
          $('#reg', root).addEventListener('click', (ev) => { if (ev.target.closest('[data-act=ics]')) download(`${t.id}.ics`, ics(t), 'text/calendar'); });
        } catch (err) { toast(err.message, 'err'); btn.disabled = false; }
      });
    },
  };
}

function confirmation(t, team, email) {
  const r = t.registration;
  const status = {
    confirmed: ['Inscription confirmée 🎉', 'Votre équipe est inscrite.'],
    pending: ['Inscription reçue', 'L’organisation va valider votre inscription.'],
    hold: ['Votre place est bloquée', team.holdUntil ? `Elle vous est réservée jusqu’au ${fmtWhen(team.holdUntil)}. Réglez l’inscription avant : sinon la place est proposée à l’équipe suivante.` : 'Réglez l’inscription pour la confirmer.'],
    waitlist: ['Liste d’attente', `Le tournoi est complet.${team.rank ? ` Vous êtes ${team.rank === 1 ? '1re' : `${team.rank}e`} sur la liste d’attente.` : ''} ${signupOn(t) ? 'Si une place se libère, elle vous est proposée automatiquement.' : 'Vous serez prévenus si une place se libère.'}`],
  }[team.status] || ['Inscription reçue', ''];
  const track = team.key ? `#/suivi/${t.id}/${encodeURIComponent(team.ref)}?k=${encodeURIComponent(team.key)}` : '';
  let pay = safeUrl(r.paymentUrl);
  if (pay && r.paymentProvider === 'stripe') {
    try { const u = new URL(pay); u.searchParams.set('client_reference_id', team.ref || team.id); if (email) u.searchParams.set('prefilled_email', email); pay = u.href; } catch { /* lien invalide */ }
  }
  const needPay = (r.fee > 0 || team.barOption) && team.status !== 'waitlist';
  const due = teamDue(t, { ...team, barOption: !!team.barOption });
  const opt = barOption(t, { ...team, barOption: !!team.barOption });
  return toStr(html`<div class="card stack" style="text-align:center">
    <h2>${status[0]}</h2><p>${status[1]}</p>
    <div class="grid2" style="text-align:left">
      <div class="card flat"><span class="muted small">Référence</span><div class="num" style="font-size:1.8rem">${team.ref || '—'}</div></div>
      ${team.pin ? html`<div class="card flat"><span class="muted small">Code PIN de l’équipe</span><div class="num" style="font-size:1.8rem">${team.pin}</div><span class="hint">Pour saisir vos scores le jour J. Gardez-le !</span></div>` : ''}
    </div>
    ${needPay ? html`<div class="card flat stack"><b>Paiement : ${euros(due)}</b>${r.feeMode === 'player' ? html`<span class="hint">${euros(r.fee)} par joueur.</span>` : ''}${opt.points ? html`<span class="hint">Dont carte buvette ${euros(opt.price)} : ${opt.points} points, remise à l’accueil dès le paiement.</span>` : ''}
      ${pay && r.paymentProvider !== 'onsite' ? html`<a class="btn ball block" href="${pay}" target="_blank" rel="noopener">Payer avec ${PROVIDERS[r.paymentProvider]?.label || 'le lien'}</a><span class="hint">Indiquez la référence ${team.ref || ''} si elle est demandée.</span>` : html`<span>Le règlement se fait sur place, à l’accueil, le jour du tournoi.</span>`}</div>` : ''}
    ${track && signupOn(t) ? html`<div class="card flat stack"><b>Suivre mon inscription</b><span class="hint">Gardez ce lien : statut, rang en liste d’attente, désistement. Il vous est aussi envoyé par mail quand les mails sont activés.</span><a class="btn ghost block" href="${track}">Ma page d’inscription</a></div>` : ''}
    ${formatExplain(t)}
    <div class="row" style="justify-content:center"><button class="btn ghost" data-act="ics">Ajouter à mon agenda</button><a class="btn ghost" href="#/p/${t.id}">Retour à la page du tournoi</a></div>
  </div>`);
}

// ------------------------------------------------------------------ affiche (canvas)
export async function posterCanvas(t, format = 'post', base = '') {
  const c = document.createElement('canvas');
  c.width = 1080; c.height = format === 'story' ? 1920 : 1350;
  await drawPoster(c, t, format, base);
  return c;
}

/** Image chargée pour le dessin de l'affiche ; null si elle ne se charge pas (l'affiche reste dessinable). */
function loadImage(src) {
  return new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
}

export async function drawPoster(c, t, format, base) {
  try { await Promise.all([document.fonts.load('800 120px "Barlow Condensed"'), document.fonts.load('700 60px "Barlow Condensed"'), document.fonts.load('500 40px Barlow')]); } catch { /* */ }
  const g = c.getContext('2d');
  const W = c.width, H = c.height;
  const theme = t.theme || '#1E3F94';
  const ink = contrastInk(theme) ? '#1B1D3A' : '#FFFFFF';
  g.fillStyle = theme; g.fillRect(0, 0, W, H);
  // logo du club dans une pastille blanche, sinon le ballon
  const club = t.clubLogo ? await loadImage(t.clubLogo) : null;
  g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(W - 150, 170, club ? 110 : 90, 0, Math.PI * 2); g.fill();
  if (club) {
    const k = Math.min(170 / club.naturalWidth, 170 / club.naturalHeight);
    const w = club.naturalWidth * k, h = club.naturalHeight * k;
    g.drawImage(club, W - 150 - w / 2, 170 - h / 2, w, h);
  } else {
    g.strokeStyle = '#C2185B'; g.lineWidth = 7; g.lineCap = 'round';
    g.beginPath(); g.arc(W - 150, 170, 90, -1.2, 0.6); g.stroke();
    g.beginPath(); g.moveTo(W - 235, 140); g.quadraticCurveTo(W - 150, 120, W - 80, 210); g.stroke();
  }

  g.fillStyle = ink; g.textBaseline = 'alphabetic';
  let y = format === 'story' ? 300 : 210;
  g.font = '700 52px "Barlow Condensed", sans-serif';
  g.fillText(fmtDate(t.date, { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase() + ` · ${t.startTime.replace(':', 'H')}`, 70, y);
  y += 40;
  // Titre sur plusieurs lignes
  g.font = '800 150px "Barlow Condensed", sans-serif';
  const words = t.name.toUpperCase().split(/\s+/);
  const lines = []; let line = '';
  for (const w of words) { const tryL = line ? `${line} ${w}` : w; if (g.measureText(tryL).width > W - 300 && line) { lines.push(line); line = w; } else line = tryL; }
  lines.push(line);
  const size = lines.length > 3 ? 110 : 150;
  g.font = `800 ${size}px "Barlow Condensed", sans-serif`;
  for (const l of lines.slice(0, 4)) { y += size * 0.95; g.fillText(l, 70, y); }
  y += 70;
  g.font = '500 40px Barlow, sans-serif';
  const sub = t.tagline || formatLine(t);
  for (const l of wrap(g, sub, W - 140).slice(0, 3)) { g.fillText(l, 70, y); y += 52; }
  // bandeau infos
  const by = H - (format === 'story' ? 560 : 420);
  // terrain vu du dessus en filigrane, dans l'espace libre entre le texte et le bandeau (jamais caché dessous)
  const top = y + 10, bottom = by - 40;
  if (bottom - top >= 140) {
    const mid = (top + bottom) / 2, att = Math.min(90, (bottom - top) / 4);
    g.save(); g.globalAlpha = 0.18; g.strokeStyle = ink; g.lineWidth = 10;
    g.strokeRect(70, top, W - 140, bottom - top);
    g.beginPath(); g.moveTo(70, mid); g.lineTo(W - 70, mid); g.stroke();
    g.setLineDash([18, 14]); g.beginPath(); g.moveTo(70, mid - att); g.lineTo(W - 70, mid - att); g.moveTo(70, mid + att); g.lineTo(W - 70, mid + att); g.stroke();
    g.restore();
  }
  g.fillStyle = '#1B1D3A'; roundRect(g, 50, by, W - 100, format === 'story' ? 470 : 350, 36); g.fill();
  g.fillStyle = '#FFFFFF';
  g.font = '700 58px "Barlow Condensed", sans-serif';
  g.fillText(t.venue || '', 100, by + 95);
  g.font = '500 34px Barlow, sans-serif';
  g.fillText(t.address || '', 100, by + 145);
  const r = t.registration;
  g.font = '700 46px "Barlow Condensed", sans-serif';
  g.fillStyle = '#F7AFD4';
  g.fillText(`${r.maxTeams} ÉQUIPES · ${r.fee ? euros(r.fee).toUpperCase() + (r.feeMode === 'player' ? ' / JOUEUR' : ' / ÉQUIPE') : 'GRATUIT'}`, 100, by + 215);
  if (t.charity?.enabled) { g.fillText(`AU PROFIT DU ${String(t.charity.label || '').toUpperCase()}`, 100, by + 270); }
  g.fillStyle = '#FFFFFF'; g.font = '600 32px Barlow, sans-serif';
  g.fillText('Inscriptions : scannez le QR code', 100, by + (format === 'story' ? 400 : 315));
  // QR
  if (base) {
    const q = qrcode(0, 'M'); q.addData(`${base}#/inscription/${t.id}`); q.make();
    const n = q.getModuleCount(), size2 = 250, cell = size2 / (n + 4), qx = W - 100 - size2, qy = by + 50;
    g.fillStyle = '#fff'; roundRect(g, qx, qy, size2, size2, 16); g.fill();
    g.fillStyle = '#1B1D3A';
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (q.isDark(i, j)) g.fillRect(qx + (j + 2) * cell, qy + (i + 2) * cell, cell + 0.5, cell + 0.5);
  }
}

function wrap(g, text, max) {
  const out = []; let line = '';
  for (const w of String(text).split(/\s+/)) { const tl = line ? `${line} ${w}` : w; if (g.measureText(tl).width > max && line) { out.push(line); line = w; } else line = tl; }
  if (line) out.push(line);
  return out;
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
