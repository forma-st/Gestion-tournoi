// Notifications, côté téléphone : abonnement Web Push pour être prévenu avant les matchs de son équipe.
// Android et ordinateur : directement. iPhone : seulement une fois l'application ajoutée à l'écran d'accueil.
import { store } from '../../store.js';
import { html, toast } from '../../ui.js';

const ios = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in self && 'Notification' in self;
const flag = (t) => `rot:push:${t.id}`;
export const subscribed = (t) => { try { return localStorage.getItem(flag(t)) || ''; } catch { return ''; } };

const b64 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };

/** Carte « Me prévenir avant mes matchs » (vide si l'on ne sait pas encore qui est le joueur). */
export function card(t, role) {
  const who = role?.teamId || role?.playerId;
  if (!who) return html`<div class="card notifcard"><b>Être prévenu avant vos matchs</b><p class="small" style="margin:.2rem 0 0">Choisissez d’abord votre équipe (« Je suis une équipe »), puis activez les notifications ici.</p></div>`;
  if (!pushSupported()) {
    if (ios() && !standalone()) return html`<div class="card notifcard stack" style="gap:.4rem"><b>Être prévenu avant vos matchs</b><p class="small" style="margin:0">Sur iPhone, ajoutez d’abord l’application à l’écran d’accueil : bouton Partager <span aria-hidden="true">⎋</span>, puis « Sur l’écran d’accueil ». Ouvrez-la depuis l’icône et revenez ici.</p></div>`;
    return html`<div class="card notifcard"><b>Notifications</b><p class="small" style="margin:.2rem 0 0">Ce navigateur ne sait pas recevoir de notifications. L’appel reste sur le grand écran.</p></div>`;
  }
  const on = subscribed(t) === who && Notification.permission === 'granted';
  if (Notification.permission === 'denied') return html`<div class="card notifcard"><b>Notifications bloquées</b><p class="small" style="margin:.2rem 0 0">Vous les avez refusées pour ce site : autorisez-les dans les réglages du navigateur pour être prévenu avant vos matchs.</p></div>`;
  return html`<div class="card notifcard row between" style="gap:.8rem">
    <div style="flex:1;min-width:12rem"><b>${on ? 'Vous serez prévenu avant vos matchs' : 'Être prévenu avant vos matchs'}</b><p class="small" style="margin:.2rem 0 0">${on ? '« Préparez-vous » quand le match d’avant commence sur votre terrain, puis « C’est à vous ! ». Même téléphone en veille.' : 'Une notification quand le match d’avant commence sur votre terrain, puis quand c’est à vous.'}</p></div>
    <button class="btn ${on ? 'ghost' : 'ball'} sm" data-act="${on ? 'notif-off' : 'notif-on'}">${on ? 'Ne plus prévenir' : 'Me prévenir'}</button></div>`;
}

async function registration() {
  const reg = await navigator.serviceWorker.getRegistration() || await navigator.serviceWorker.register('sw.js');
  return navigator.serviceWorker.ready.then(() => reg);
}

export async function subscribe(t, role) {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications refusées : rien ne sera envoyé');
  const { key } = await store.api('push-key');
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
  await store.api(`t/${t.id}/push`, { method: 'POST', body: JSON.stringify({ op: 'sub', sub: sub.toJSON(), teamId: role.teamId || null, playerId: role.playerId || null }) });
  try { localStorage.setItem(flag(t), role.teamId || role.playerId); } catch { /* */ }
}

export async function unsubscribe(t) {
  const reg = await registration();
  const sub = await reg.pushManager.getSubscription();
  if (sub) await store.api(`t/${t.id}/push`, { method: 'POST', body: JSON.stringify({ op: 'unsub', sub: sub.toJSON() }) });
  try { localStorage.removeItem(flag(t)); } catch { /* */ }
}

/** Clic sur un bouton de la carte. Renvoie true si traité. */
export async function onClick(ctx, b, role) {
  const act = b.dataset.act;
  if (act !== 'notif-on' && act !== 'notif-off') return false;
  b.disabled = true;
  try {
    if (act === 'notif-on') { await subscribe(ctx.t, role); toast('C’est noté : vous serez prévenu avant vos matchs', 'ok'); }
    else { await unsubscribe(ctx.t); toast('Notifications arrêtées pour ce tournoi', 'ok'); }
  } catch (e) { toast(e.message, 'err'); }
  ctx.rerender();
  return true;
}
