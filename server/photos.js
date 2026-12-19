// Module « Mur photo », côté serveur : rangement des fichiers, contrôle des images, vue publique.
// Le tournoi ne garde que la liste des photos (adresse, auteur, état) : les fichiers sont rangés à part,
// dans Vercel Blob en ligne, ou avec les autres médias sur l'ordinateur du gymnase.
import crypto from 'node:crypto';

const BLOB_API = (process.env.VERCEL_BLOB_API_URL || 'https://vercel.com/api/blob').replace(/\/$/, '');
const BLOB_API_VERSION = '13';
/** Adresse publique d'un fichier de Vercel Blob : seules celles-ci (et nos médias) sont admises dans un tournoi. */
export const BLOB_URL = /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/photos\/[a-z0-9_-]+\/[a-z0-9_.-]+$/i;
const LOCAL_URL = /^api\/media\/[0-9a-f]{32}$/;
export const okPhotoUrl = (u) => typeof u === 'string' && (BLOB_URL.test(u) || LOCAL_URL.test(u));

export const PHOTO_MAX = 600;      // photos gardées par tournoi
export const PHOTO_WAIT_MAX = 120; // photos en attente de validation
export const PUBLIC_MAX = 48;      // photos envoyées avec le tournoi (le reste : album)
const MAX_BYTES = 1_400_000;       // après réduction sur le téléphone : 200 à 500 Ko en général

/** Identifiants Vercel Blob : jeton de lecture-écriture (BLOB_READ_WRITE_TOKEN) ou jeton OIDC + identifiant du stockage. */
function blobAuth(req) {
  const rw = (process.env.BLOB_READ_WRITE_TOKEN || '').trim();
  if (rw) return { token: rw, storeId: rw.split('_')[3] || '' };
  const storeId = (process.env.BLOB_STORE_ID || '').trim().replace(/^store_/, '');
  const oidc = String(req?.headers?.['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN || '').trim();
  return storeId && oidc ? { token: oidc, storeId } : null;
}

/** Où ranger les photos : 'blob' (Vercel Blob), 'local' (fichiers du serveur) ou null (rien de configuré). */
export function photoBackend(hosted, req) {
  if (blobAuth(req)) return 'blob';
  return hosted ? null : 'local';
}

async function blobCall(req, path, init) {
  const a = blobAuth(req);
  if (!a) throw Object.assign(new Error('Stockage des photos non configuré'), { code: 400 });
  const r = await fetch(`${BLOB_API}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${a.token}`, 'x-api-version': BLOB_API_VERSION, 'x-vercel-blob-store-id': a.storeId, ...init.headers },
    signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error(`  ⚠️  Vercel Blob ${r.status} : ${JSON.stringify(j).slice(0, 300)}`);
    throw Object.assign(new Error(r.status === 403 && /private/i.test(JSON.stringify(j)) ? 'Le stockage Vercel Blob est privé : créez un stockage public pour les photos' : 'Le stockage des photos ne répond pas, réessayez'), { code: 502 });
  }
  return j;
}

/**
 * Range une photo et renvoie son adresse.
 * storage : le stockage des tournois (pour le mode local) ; hosted : hébergement Vercel.
 */
export async function putPhoto({ storage, hosted, req }, tid, img) {
  const backend = photoBackend(hosted, req);
  if (backend === 'blob') {
    const name = `photos/${tid}/${crypto.randomBytes(8).toString('hex')}.${img.ext}`;
    const j = await blobCall(req, `/?${new URLSearchParams({ pathname: name })}`, {
      method: 'PUT',
      body: img.buf,
      headers: { 'x-vercel-blob-access': 'public', 'x-content-type': img.type, 'x-add-random-suffix': '0', 'x-cache-control-max-age': '31536000' },
    });
    if (!BLOB_URL.test(j.url || '')) throw Object.assign(new Error('Réponse inattendue du stockage des photos'), { code: 502 });
    return j.url;
  }
  if (backend === 'local') {
    const dataUrl = `data:${img.type};base64,${img.buf.toString('base64')}`;
    const hash = crypto.createHash('sha256').update(dataUrl).digest('hex').slice(0, 32);
    await storage.putMedia(hash, dataUrl);
    return `api/media/${hash}`;
  }
  throw Object.assign(new Error('Le stockage des photos n’est pas configuré : dans Vercel, ajoutez un stockage Blob public au projet (onglet Storage).'), { code: 400, why: 'no_storage' });
}

/** Efface des fichiers (photo refusée ou retirée). Sans effet bloquant : une erreur est seulement notée. */
export async function dropPhotos({ storage, req }, urls) {
  const blob = urls.filter((u) => BLOB_URL.test(u));
  const local = urls.filter((u) => LOCAL_URL.test(u));
  try {
    for (let i = 0; i < blob.length; i += 100) await blobCall(req, '/delete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ urls: blob.slice(i, i + 100) }) });
  } catch (e) { console.error(`  ⚠️  Photos non effacées du stockage : ${e.message}`); }
  for (const u of local) await storage.delMedia?.(u.slice('api/media/'.length)).catch(() => {});
}

/** Contrôle une image envoyée (data URL) : JPEG ou WebP réellement, taille raisonnable. */
export function readImage(dataUrl) {
  const m = typeof dataUrl === 'string' && dataUrl.length < MAX_BYTES * 1.4 && /^data:(image\/(?:jpeg|webp));base64,([a-z0-9+/=]+)$/i.exec(dataUrl);
  if (!m) throw Object.assign(new Error('Photo trop lourde ou illisible'), { code: 413 });
  const buf = Buffer.from(m[2], 'base64');
  const jpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const webp = buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP';
  if (buf.length > MAX_BYTES || buf.length < 500 || !(jpeg || webp)) throw Object.assign(new Error('Ce fichier n’est pas une photo'), { code: 415 });
  return { buf, type: jpeg ? 'image/jpeg' : 'image/webp', ext: jpeg ? 'jpg' : 'webp' };
}

export const photoSettings = (t) => ({ moderation: 'manual', tv: true, albumUrl: '', ...(t.modules?.photos || {}) });

/** Ce que tout le monde voit : les photos validées, les plus récentes d'abord, sans les informations internes. */
export const shownPhoto = (p) => ({ id: p.id, url: p.url, w: p.w, h: p.h, by: p.by, caption: p.caption, at: p.at, team: p.team });
export function publicPhotos(t, max = PUBLIC_MAX) {
  if (!Array.isArray(t.photos)) return undefined;
  return t.photos.filter((p) => p?.status === 'ok').slice(-max).map(shownPhoto);
}

/**
 * Enregistrement complet par l'organisation : il peut valider, légender, réordonner ou retirer des photos,
 * jamais en inventer (l'adresse et les dimensions viennent toujours de la copie du serveur).
 * Renvoie la liste à garder et les adresses retirées (fichiers à effacer).
 */
export function mergeAdminPhotos(prev, next) {
  const old = new Map((Array.isArray(prev) ? prev : []).filter((p) => p?.id).map((p) => [p.id, p]));
  const keep = [];
  const seen = new Set();
  for (const p of Array.isArray(next) ? next : []) {
    const o = p && old.get(p.id);
    if (!o || seen.has(o.id)) continue;
    seen.add(o.id);
    keep.push({ ...o, status: ['ok', 'wait'].includes(p.status) ? p.status : o.status, caption: String(p.caption ?? o.caption ?? '').slice(0, 80), by: String(p.by ?? o.by ?? '').slice(0, 40) });
  }
  const dropped = [...old.values()].filter((p) => !seen.has(p.id)).map((p) => p.url);
  return { photos: keep, dropped };
}
