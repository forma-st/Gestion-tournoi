// Module « Inscriptions avancées » : place bloquée en attendant le paiement, liste d'attente avec rang et priorités.
// Logique pure, partagée par le serveur et l'application (mode local) : aucune dépendance au navigateur.
//
// Statuts d'une équipe : confirmed (inscrite) · pending (à valider) · hold (place bloquée, paiement attendu)
// · waitlist (liste d'attente) · expired (place perdue faute de paiement) · withdrawn (désistée).
import { moduleOn } from '../index.js';

export const HOLD_HOURS = 48;
/** Priorités de la liste d'attente : la plus haute passe devant, puis l'ordre d'inscription. */
export const PRIORITIES = { 0: 'Normale', 1: 'Prioritaire', 2: 'Très prioritaire' };
export const STATUS_LABEL = { confirmed: 'Confirmée', pending: 'À valider', hold: 'Place bloquée', waitlist: 'Liste d’attente', expired: 'Place expirée', withdrawn: 'Désistée' };

export const signupSettings = (t) => ({ holdHours: HOLD_HOURS, ...(t.modules?.signup || {}) });
export const signupOn = (t) => moduleOn(t, 'signup');
const hours = (t) => Math.max(1, Math.min(14 * 24, +signupSettings(t).holdHours || HOLD_HOURS));

/** Une place est prise par une équipe inscrite, à valider ou dont la place est bloquée. */
export const takesPlace = (x) => x && ['confirmed', 'pending', 'hold'].includes(x.status);
export const placesTaken = (t) => t.teams.filter(takesPlace).length;
export const placesLeft = (t) => Math.max(0, (+t.registration?.maxTeams || 0) - placesTaken(t));
const needsPayment = (t, x) => x.payment === 'unpaid';

/** Liste d'attente dans l'ordre : priorité, puis date d'inscription. */
export function waitlist(t) {
  return t.teams.filter((x) => x?.status === 'waitlist')
    .sort((a, b) => (+b.priority || 0) - (+a.priority || 0) || String(a.waitSince || a.createdAt || '').localeCompare(String(b.waitSince || b.createdAt || '')));
}
export const waitRank = (t, id) => waitlist(t).findIndex((x) => x.id === id) + 1;

/** Statut d'une nouvelle inscription d'équipe. */
export function entryStatus(t, team, now = Date.now()) {
  const r = t.registration || {};
  // sans le module, comme avant : seules les équipes confirmées comptent
  const full = r.maxTeams && (signupOn(t) ? placesTaken(t) : t.teams.filter((x) => x?.status === 'confirmed').length) >= r.maxTeams;
  if (full) return { status: 'waitlist', waitSince: new Date(now).toISOString() };
  if (r.requireValidation) return { status: 'pending' };
  if (signupOn(t) && needsPayment(t, team)) return { status: 'hold', holdUntil: new Date(now + hours(t) * 3600000).toISOString() };
  return { status: 'confirmed' };
}

const log = (t, team, what, now) => {
  t.signupLog = [...(Array.isArray(t.signupLog) ? t.signupLog : []), { at: new Date(now).toISOString(), team: team.id, what }].slice(-300);
};

/**
 * Fait avancer les inscriptions (à appeler à chaque passage, il n'y a pas de tâche de fond) :
 *  - place bloquée payée → confirmée ;
 *  - place bloquée non payée à l'échéance → expirée, la place se libère ;
 *  - places libres → proposées dans l'ordre de la liste d'attente (place bloquée à son tour).
 * Modifie t ; renvoie la liste des changements [{ team, what }] (vide : rien à enregistrer).
 */
export function sweep(t, now = Date.now()) {
  const out = [];
  if (!signupOn(t) || !Array.isArray(t.teams)) return out;
  const started = (t.matches || []).some((m) => m.status === 'live' || m.status === 'done');
  for (const x of t.teams) {
    if (x?.status !== 'hold') continue;
    if (!needsPayment(t, x)) { x.status = 'confirmed'; delete x.holdUntil; out.push({ team: x.id, what: 'confirmed' }); log(t, x, 'confirmed', now); }
    else if (!started && x.holdUntil && Date.parse(x.holdUntil) <= now) { x.status = 'expired'; x.expiredAt = new Date(now).toISOString(); delete x.holdUntil; out.push({ team: x.id, what: 'expired' }); log(t, x, 'expired', now); }
  }
  // les places libérées vont à la liste d'attente, tant que les inscriptions sont ouvertes et que le tournoi n'a pas commencé
  if (!started && !t.archived && t.registration?.maxTeams) {
    for (const x of waitlist(t)) {
      if (placesLeft(t) <= 0) break;
      const s = needsPayment(t, x) ? { status: 'hold', holdUntil: new Date(now + hours(t) * 3600000).toISOString() } : { status: 'confirmed' };
      Object.assign(x, s, { offeredAt: new Date(now).toISOString() });
      out.push({ team: x.id, what: s.status === 'hold' ? 'offered' : 'promoted' });
      log(t, x, s.status === 'hold' ? 'offered' : 'promoted', now);
    }
  }
  return out;
}

/** Ce que l'équipe voit sur sa page de suivi (sans données des autres équipes). */
export function teamStatus(t, x, now = Date.now()) {
  return {
    id: x.id, name: x.name, ref: x.ref, status: x.status, payment: x.payment, players: x.players || [], captain: x.captain,
    holdUntil: x.holdUntil || null, rank: x.status === 'waitlist' ? waitRank(t, x.id) : null, waitCount: waitlist(t).length,
    placesLeft: placesLeft(t), maxTeams: +t.registration?.maxTeams || 0, pin: ['confirmed', 'hold', 'pending'].includes(x.status) ? x.pin : undefined,
    barOption: !!x.barOption, hoursLeft: x.holdUntil ? Math.max(0, Math.round((Date.parse(x.holdUntil) - now) / 3600000)) : null,
  };
}
