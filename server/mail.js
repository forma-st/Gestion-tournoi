// Module « Mails automatiques », côté serveur : modèles et envoi par Resend ou Brevo (aucune dépendance).
// Les mails partent après l'enregistrement réussi de ce qui les déclenche (inscription, place libérée,
// paiement reçu…) ; chaque envoi est noté dans t.mailLog (visible de l'organisation seulement), ce qui
// évite d'envoyer deux fois le même rappel.
import { moduleOn } from '../public/js/modules/index.js';
import { tournamentRules } from '../public/js/rules.js';
import { teamDue } from '../public/js/money.js';
import { signupSettings } from '../public/js/modules/signup/logic.js';
import { MAIL_KINDS, mailSettings } from '../public/js/modules/mail/kinds.js';

export { MAIL_KINDS, mailSettings };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = (n) => (+n || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: +n % 1 ? 2 : 0 });
const day = (d) => new Date(`${d}T12:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });
const when = (iso) => new Date(iso).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });

export const mailOn = (t) => moduleOn(t, 'mail');

// ------------------------------------------------------------------ fournisseur
/** Fournisseur configuré : { name, send(msg) } ou null. */
export function mailer(env = process.env) {
  const from = (env.MAIL_FROM || '').trim();
  if (!from) return null;
  const api = (env.MAIL_API_URL || '').replace(/\/$/, '');
  if (env.RESEND_API_KEY) {
    return {
      name: 'Resend', from,
      async send(m) {
        const r = await fetch(`${api || 'https://api.resend.com'}/emails`, { method: 'POST', signal: AbortSignal.timeout(10000), headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ from, to: [m.to], subject: m.subject, html: m.html, text: m.text, ...(m.replyTo ? { reply_to: m.replyTo } : {}) }) });
        if (!r.ok) throw new Error(`Resend ${r.status} : ${(await r.text()).slice(0, 200)}`);
      },
    };
  }
  if (env.BREVO_API_KEY) {
    const mm = /^(.*)<(.+)>$/.exec(from);
    const sender = mm ? { name: mm[1].trim().replace(/^"|"$/g, ''), email: mm[2].trim() } : { email: from };
    return {
      name: 'Brevo', from,
      async send(m) {
        const r = await fetch(`${api || 'https://api.brevo.com'}/v3/smtp/email`, { method: 'POST', signal: AbortSignal.timeout(10000), headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ sender, to: [{ email: m.to }], subject: m.subject, htmlContent: m.html, textContent: m.text, ...(m.replyTo ? { replyTo: { email: m.replyTo } } : {}) }) });
        if (!r.ok) throw new Error(`Brevo ${r.status} : ${(await r.text()).slice(0, 200)}`);
      },
    };
  }
  return null;
}

// ------------------------------------------------------------------ modèles
const okEmail = (e) => /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(String(e || '').trim());

/** Mise en page commune : sobre, lisible sur téléphone, sans image externe. */
function layout(t, title, blocks, base) {
  const color = /^#[0-9a-f]{6}$/i.test(t.theme || '') ? t.theme : '#1E3F94';
  const body = blocks.filter(Boolean).join('');
  const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#F3F4F9;font-family:Arial,Helvetica,sans-serif;color:#1B1D3A">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:14px;overflow:hidden">
<tr><td style="background:${color};color:#fff;padding:20px 24px"><div style="font-size:13px;opacity:.85">${esc(day(t.date))} · ${esc(t.startTime || '')}${t.venue ? ` · ${esc(t.venue)}` : ''}</div><div style="font-size:22px;font-weight:bold;margin-top:4px">${esc(t.name)}</div></td></tr>
<tr><td style="padding:22px 24px;font-size:15px;line-height:1.5"><h1 style="font-size:20px;margin:0 0 12px">${esc(title)}</h1>${body}</td></tr>
<tr><td style="padding:14px 24px 22px;font-size:12px;color:#5D6175;border-top:1px solid #E0E1EB">${esc(t.organizer || '')}${t.contact ? ` · ${esc(t.contact)}` : ''}${base ? ` · <a href="${esc(base)}/p/${esc(t.id)}" style="color:#5D6175">page du tournoi</a>` : ''}<br>Vous recevez ce mail parce que votre équipe est inscrite à ce tournoi.</td></tr>
</table></td></tr></table></body></html>`;
  return html;
}
const p = (s) => `<p style="margin:0 0 12px">${s}</p>`;
const btn = (href, label) => `<p style="margin:16px 0"><a href="${esc(href)}" style="display:inline-block;background:#C2185B;color:#fff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:999px">${esc(label)}</a></p>`;
const box = (s) => `<div style="background:#F3F4F9;border-radius:10px;padding:12px 14px;margin:0 0 12px">${s}</div>`;
const toText = (html) => html.replace(/<(br|\/p|\/div|\/h1|\/tr|\/dd)[^>]*>/gi, '\n').replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/gi, '$2 : $1').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, '’').replace(/\n{3,}/g, '\n\n').trim();

function rulesBlock(t) {
  const rules = tournamentRules(t).filter((r) => r.title !== 'La buvette');
  return `<h2 style="font-size:16px;margin:18px 0 8px">Comment se passe le tournoi</h2>${rules.map((r) => `<p style="margin:0 0 8px"><b>${esc(r.title)}</b><br>${esc(r.text)}</p>`).join('')}`;
}

/** Contenu d'un mail pour une équipe. base : adresse publique de l'application (liens). */
export function renderMail(t, x, kind, base) {
  const r = t.registration || {};
  const track = base && x.key ? `${base}/#/suivi/${t.id}/${encodeURIComponent(x.ref)}?k=${encodeURIComponent(x.key)}` : '';
  const due = teamDue(t, x);
  const unpaid = x.payment === 'unpaid' && due > 0;
  const pay = /^https:\/\//.test(r.paymentUrl || '') && r.paymentProvider !== 'onsite' ? r.paymentUrl : '';
  const payBlock = unpaid ? box(`<b>Paiement : ${esc(eur(due))}</b><br>${pay ? `Réglez en ligne en indiquant la référence <b>${esc(x.ref)}</b>.` : 'Le règlement se fait auprès de l’organisation.'}`) + (pay ? btn(pay, 'Payer l’inscription') : '') : '';
  const pin = x.pin && x.status !== 'waitlist' ? box(`Code PIN de l’équipe : <b style="font-size:18px">${esc(x.pin)}</b><br><span style="color:#5D6175;font-size:13px">Pour saisir vos scores le jour J. Gardez-le.</span>`) : '';
  const trackBtn = track ? btn(track, 'Suivre mon inscription') : '';
  const extra = mailSettings(t).extra ? p(esc(mailSettings(t).extra).replace(/\n/g, '<br>')) : '';
  const hi = p(`Bonjour ${esc(String(x.captain || '').split(' ')[0] || x.name)},`);
  const addr = [t.venue, t.address].filter(Boolean).map(esc).join(', ');
  const album = /^https:\/\//.test(t.modules?.photos?.albumUrl || '') ? t.modules.photos.albumUrl : '';
  let subject, title, blocks;
  switch (kind) {
    case 'registered': {
      const S = {
        confirmed: ['Inscription confirmée', `L’équipe <b>${esc(x.name)}</b> est inscrite. À bientôt sur les terrains !`],
        pending: ['Inscription reçue', `L’inscription de <b>${esc(x.name)}</b> est bien arrivée : l’organisation la valide et vous recevrez un mail.`],
        hold: ['Votre place est bloquée', `La place de <b>${esc(x.name)}</b> vous est réservée jusqu’au <b>${esc(x.holdUntil ? when(x.holdUntil) : '')}</b>. Réglez l’inscription avant cette date : sinon elle est proposée à l’équipe suivante.`],
        waitlist: ['Vous êtes en liste d’attente', `Le tournoi est complet. <b>${esc(x.name)}</b> est en liste d’attente : si une place se libère, elle vous est proposée automatiquement par mail.`],
      }[x.status] || ['Inscription reçue', ''];
      subject = `${S[0]} · ${t.name}`; title = S[0];
      blocks = [hi, p(S[1]), x.status === 'waitlist' ? '' : payBlock, pin, box(`Référence : <b>${esc(x.ref)}</b> · ${esc((x.players || []).join(', '))}`), trackBtn, extra, rulesBlock(t)];
      break;
    }
    case 'offered':
      subject = `Une place s’est libérée · ${t.name}`; title = 'Une place s’est libérée pour vous !';
      blocks = [hi, p(`Bonne nouvelle : une place s’est libérée et elle est réservée à <b>${esc(x.name)}</b>${x.holdUntil ? ` jusqu’au <b>${esc(when(x.holdUntil))}</b>` : ''}.${unpaid ? ' Réglez l’inscription avant cette date pour la garder.' : ''}`), payBlock, pin, trackBtn, extra];
      break;
    case 'expired':
      subject = `Place libérée · ${t.name}`; title = 'Votre place n’a pas pu être gardée';
      blocks = [hi, p(`Le paiement de <b>${esc(x.name)}</b> n’est pas arrivé à temps : la place a été proposée à l’équipe suivante. Si vous avez réglé, répondez à ce mail, nous vérifions tout de suite.`), trackBtn];
      break;
    case 'confirmed':
      subject = `Inscription confirmée · ${t.name}`; title = 'C’est confirmé !';
      blocks = [hi, p(`Merci, l’inscription de <b>${esc(x.name)}</b> est confirmée.`), pin, trackBtn, extra];
      break;
    case 'remind15': case 'remind7': case 'remind2': {
      const n = { remind15: 15, remind7: 7, remind2: 2 }[kind];
      subject = `J-${n} · ${t.name}`; title = n === 2 ? 'C’est après-demain !' : `Plus que ${n} jours`;
      blocks = [hi, p(`Rendez-vous le <b>${esc(day(t.date))}</b>, premier match à <b>${esc(t.startTime || '')}</b>${addr ? `, ${addr}` : ''}.${n === 2 ? ' Arrivez un quart d’heure avant pour pointer votre équipe à l’accueil.' : ''}`),
        unpaid ? p('<b>Il reste le paiement de votre inscription.</b>') + payBlock : '', n === 2 ? pin : '', n === 2 ? p('Le jour J, scannez le QR code affiché au gymnase : vos matchs, vos terrains et le classement en direct, sans rien installer.') : '', trackBtn, extra, n === 15 ? rulesBlock(t) : ''];
      break;
    }
    case 'thanks':
      subject = `Merci ! · ${t.name}`; title = 'Merci pour cette soirée !';
      blocks = [hi, p(`Merci à <b>${esc(x.name)}</b> d’être venus jouer. On espère vous revoir très vite.`), album ? btn(album, 'Voir l’album photo') : '', extra];
      break;
    default: return null;
  }
  const html = layout(t, title, blocks, base);
  return { subject, html, text: toText(html) };
}

// ------------------------------------------------------------------ quoi envoyer
const EVENT_KIND = { offered: 'offered', expired: 'expired', confirmed: 'confirmed', promoted: 'confirmed' };
/** Mails à envoyer après des changements d'inscription (événements du module Inscriptions avancées). */
export function mailsForEvents(t, events) {
  if (!mailOn(t)) return [];
  const set = mailSettings(t);
  return events.map((e) => ({ team: e.team, kind: e.kind || EVENT_KIND[e.what] })).filter((m) => m.kind && set.kinds[m.kind] !== false);
}

/**
 * Rappels à envoyer maintenant, sans doublon. Le dernier rappel dont la date est passée part une seule fois :
 * un serveur éteint le jour J-7 envoie le rappel le lendemain, mais jamais un rappel déjà dépassé par le suivant.
 * Une équipe inscrite après la date d'un rappel ne le reçoit pas (elle vient d'avoir sa confirmation).
 */
const STEPS = [['remind15', 15], ['remind7', 7], ['remind2', 2]];
export function dueReminders(t, now = Date.now()) {
  if (!mailOn(t) || !/^\d{4}-\d{2}-\d{2}$/.test(t.date || '')) return [];
  const set = mailSettings(t);
  const event = Date.parse(`${t.date}T12:00:00+01:00`);
  const days = (event - now) / 86400000;
  let k = null, mark = 0;
  if (days < -0.4 && days >= -3) { k = 'thanks'; mark = event; }
  else if (days >= -0.4) for (const [kk, n] of STEPS) if (days <= n) { k = kk; mark = event - n * 86400000; }
  if (!k || set.kinds[k] === false) return [];
  const later = k === 'thanks' ? [] : STEPS.slice(STEPS.findIndex(([kk]) => kk === k) + 1).map(([kk]) => kk);
  const sent = new Set((t.mailLog || []).filter((l) => l.ok).map((l) => `${l.team}|${l.kind}`));
  const who = k === 'thanks' ? (x) => x.status === 'confirmed' && (x.checkedIn || !(t.matches || []).some((m) => m.status === 'done')) : (x) => ['confirmed', 'hold', 'pending'].includes(x.status);
  return t.teams.filter((x) => x && who(x) && okEmail(x.email) && !sent.has(`${x.id}|${k}`) && !later.some((l) => sent.has(`${x.id}|${l}`))
    && (k === 'thanks' || !x.createdAt || Date.parse(x.createdAt) < mark)).map((x) => ({ team: x.id, kind: k }));
}

/**
 * Envoie une liste de mails ; renvoie les lignes du journal à ajouter au tournoi.
 * Sans fournisseur configuré, rien ne part (journal : « non configuré »).
 */
export async function sendMails(t, list, base, m = mailer()) {
  const out = [];
  const set = mailSettings(t);
  for (const it of list.slice(0, 60)) {
    const x = t.teams.find((y) => y.id === it.team);
    if (!x || !okEmail(x.email)) continue;
    const msg = renderMail(t, x, it.kind, base);
    if (!msg) continue;
    const line = { at: new Date().toISOString(), team: x.id, kind: it.kind, to: x.email, ok: false };
    if (!m) line.err = 'Aucun service d’envoi configuré';
    else {
      try { await m.send({ to: x.email.trim(), ...msg, replyTo: okEmail(set.replyTo) ? set.replyTo : '' }); line.ok = true; }
      catch (e) { line.err = String(e.message).slice(0, 200); console.error(`  ⚠️  Mail non envoyé (${it.kind}) : ${line.err}`); }
    }
    out.push(line);
  }
  return out;
}
export { okEmail, signupSettings };
