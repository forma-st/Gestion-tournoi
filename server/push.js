// Notifications sur le téléphone (Web Push, sans dépendance) : « Préparez-vous, vous jouez juste après
// sur le terrain 2 », puis « C'est à vous ! ». Envoyées par le serveur quand un match commence ou se termine,
// même si le portail est fermé (Android ; iPhone : application ajoutée à l'écran d'accueil).
//
// Abonnements : t.push = [{ id, endpoint, keys: { p256dh, auth }, teamId, playerId, at, sent: [clés déjà envoyées] }]
// (jamais dans la vue publique). Clés VAPID du serveur : VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY, sinon créées
// une fois et rangées dans le stockage.
import crypto from 'node:crypto';
import { resolve as resolveMatches } from '../public/js/engine.js';

export const PUSH_MAX = 3000;
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s || ''), 'base64url');

/** Services de notification connus : le serveur n'envoie jamais de requête ailleurs. */
const PUSH_HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com|android\.googleapis\.com)$/;
export function okSubscription(s) {
  try {
    const u = new URL(s?.endpoint);
    // PUSH_TEST_HOST : un faux service de notification local, pour les tests seulement
    const test = process.env.PUSH_TEST_HOST && u.host === process.env.PUSH_TEST_HOST;
    if ((!test && (u.protocol !== 'https:' || !PUSH_HOSTS.test(u.hostname))) || s.endpoint.length > 1000) return false;
    return unb64u(s.keys?.p256dh).length === 65 && unb64u(s.keys?.auth).length === 16;
  } catch { return false; }
}
export const subId = (endpoint) => crypto.createHash('sha256').update(String(endpoint)).digest('hex').slice(0, 16);

// ---------------------------------------------------------------- clés VAPID
let vapidP = null;
export function vapidKeys(storage) {
  vapidP ??= (async () => {
    if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) return fromJwk(jwkOf(process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY));
    let raw = await storage.getMedia?.('vapid-keys');
    if (!raw) {
      const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
      await storage.putMedia?.('vapid-keys', JSON.stringify(privateKey.export({ format: 'jwk' })));
      raw = await storage.getMedia?.('vapid-keys'); // un autre serveur a pu ranger les siennes en même temps : on prend celles qui sont gardées
    }
    if (!raw) throw new Error('Clés de notification introuvables');
    return fromJwk(JSON.parse(raw));
  })().catch((e) => { vapidP = null; throw e; });
  return vapidP;
}
function jwkOf(pub, priv) {
  const p = unb64u(pub);
  return { kty: 'EC', crv: 'P-256', x: b64u(p.subarray(1, 33)), y: b64u(p.subarray(33, 65)), d: priv };
}
function fromJwk(jwk) {
  const key = crypto.createPrivateKey({ key: jwk, format: 'jwk' });
  const pub = Buffer.concat([Buffer.from([4]), unb64u(jwk.x), unb64u(jwk.y)]);
  return { key, publicKey: b64u(pub) };
}

function vapidHeader(endpoint, v, subject) {
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject }));
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key: v.key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${v.publicKey}`;
}

// ---------------------------------------------------------------- chiffrement (RFC 8291, aes128gcm)
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
export function encrypt(sub, payload, fixed = {}) {
  const uaPub = unb64u(sub.keys.p256dh), auth = unb64u(sub.keys.auth);
  const ecdh = crypto.createECDH('prime256v1');
  if (fixed.asPrivate) ecdh.setPrivateKey(unb64u(fixed.asPrivate)); else ecdh.generateKeys();
  const asPub = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPub);
  const salt = fixed.salt ? unb64u(fixed.salt) : crypto.randomBytes(16);
  const prkKey = hmac(auth, shared);
  const ikm = hmac(prkKey, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub, Buffer.from([1])])).subarray(0, 32);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, body]);
}

/** Envoie une notification. Renvoie 'ok', 'gone' (abonnement expiré : à oublier) ou 'error'. */
export async function sendPush(sub, msg, v, subject = 'https://gestion-tournoi.vercel.app') {
  try {
    const r = await fetch(sub.endpoint, {
      method: 'POST',
      headers: { authorization: vapidHeader(sub.endpoint, v, subject), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '600', urgency: 'high' },
      body: encrypt(sub, JSON.stringify(msg)),
      signal: AbortSignal.timeout(4000),
    });
    if (r.status === 404 || r.status === 410) return 'gone';
    return r.ok ? 'ok' : 'error';
  } catch { return 'error'; }
}

// ---------------------------------------------------------------- quoi envoyer, à qui
const membersOf = (t, team) => t.melee?.teams?.[team] || null;

/**
 * Notifications dues après une modification : un match qui commence annonce le suivant sur le même terrain
 * (« vous jouez juste après »), un match fini l'appelle (« c'est à vous »). Fonction pure : pour les tests.
 */
export function dueNotifications(prev, next) {
  const subs = Array.isArray(next.push) ? next.push : [];
  if (!subs.length) return [];
  const before = Object.fromEntries((prev?.matches || []).map((m) => [m.id, m.status]));
  const { resolved } = resolveMatches(next);
  const out = [];
  for (const m of next.matches || []) {
    const was = before[m.id];
    if (!(m.id in before) || was === m.status || !['live', 'done'].includes(m.status)) continue;
    const after = (next.matches || []).filter((x) => x.courtId === m.courtId && x.slot > m.slot && x.status === 'scheduled').sort((a, b) => a.slot - b.slot)[0];
    if (!after) continue;
    const kind = m.status === 'live' ? 'soon' : 'now';
    const r = resolved[after.id] || {};
    const a = r.a ?? after.teamA, b = r.b ?? after.teamB, ref = r.referee ?? after.referee;
    const court = (next.courts || []).find((c) => c.id === after.courtId)?.name || 'votre terrain';
    const name = (id) => (next.melee?.teams?.[id] ? membersOf(next, id).map((pid) => String((next.players || []).find((p) => p.id === pid)?.name || '').split(' ')[0]).join(' · ') : (next.teams || []).find((x) => x.id === id)?.name || '');
    for (const s of subs) {
      let role = null, opp = '';
      if (s.teamId && (s.teamId === a || s.teamId === b)) { role = 'play'; opp = name(s.teamId === a ? b : a); }
      else if (s.playerId && [a, b].some((x) => membersOf(next, x)?.includes(s.playerId))) { const mine = membersOf(next, a)?.includes(s.playerId) ? a : b; role = 'play'; opp = name(mine === a ? b : a); }
      else if (s.teamId && s.teamId === ref) role = 'ref';
      if (!role) continue;
      const key = `${after.id}:${kind}`;
      if ((s.sent || []).includes(key)) continue;
      const body = role === 'ref'
        ? (kind === 'now' ? `À vous d’arbitrer sur le ${court} !` : `Préparez-vous : vous arbitrez juste après sur le ${court}.`)
        : (kind === 'now' ? `C’est à vous sur le ${court}${opp ? ` contre ${opp}` : ''} !` : `Préparez-vous : vous jouez juste après sur le ${court}${opp ? ` contre ${opp}` : ''}.`);
      out.push({ sub: s, key, msg: { title: next.name || 'Tournoi', body, tag: `${after.id}:${role}`, url: `#/t/${next.id}` } });
    }
  }
  return out;
}
