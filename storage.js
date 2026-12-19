// Stockage des tournois : fichiers JSON (ordinateur du gymnase) ou Redis Upstash (hébergement Vercel).
// put(t, prevVersion) n'écrit que si la version stockée est toujours prevVersion (sinon renvoie false) :
// deux téléphones qui enregistrent en même temps ne s'écrasent jamais.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const safeId = (id) => String(id).replace(/[^a-z0-9_-]/gi, '');
const fail = (msg, code = 500) => Object.assign(new Error(msg), { code });
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
/** Codes organisateur faux retenus par tournoi : au-delà de ce nombre, rien de plus n'est noté (le blocage est déjà acquis). */
const FAILS_CAP = 1000;

export function fileStorage(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const mediaDir = path.join(dir, 'media');
  fs.mkdirSync(mediaDir, { recursive: true });
  const cache = new Map();
  const writing = new Map();
  const adminFails = new Map(); // id → { seen: Set, t } (un seul processus : la mémoire suffit)
  const file = (id) => path.join(dir, `${safeId(id)}.json`);
  const store = {
    kind: 'file',
    async get(id) {
      if (cache.has(id)) return cache.get(id);
      // Seul un fichier absent veut dire « pas de tournoi » : un fichier illisible ou abîmé est une erreur,
      // sinon on pourrait recréer un tournoi du même nom par-dessus et perdre l'original.
      let raw;
      try { raw = await fsp.readFile(file(id), 'utf8'); } catch (e) {
        if (e.code === 'ENOENT') return null;
        console.error(`  ⚠️  Lecture impossible de ${file(id)} : ${e.message}`);
        throw fail('Lecture du tournoi impossible sur cet ordinateur, réessayez');
      }
      let t;
      try { t = JSON.parse(raw); } catch {
        console.error(`  ⚠️  Fichier abîmé : ${file(id)} (copies récentes dans ${path.join(dir, 'sauvegardes')})`);
        throw fail('Fichier du tournoi abîmé : restaurez une sauvegarde automatique (dossier data/sauvegardes)');
      }
      cache.set(id, t);
      return t;
    },
    async version(id) { return (await store.get(id))?.version ?? null; },
    /** Version et révisions par canal (core, bar…) : de quoi savoir QUOI a changé, sans relire le tournoi. */
    async stamp(id) { const t = await store.get(id); return { version: t?.version ?? null, rev: t?.rev || {} }; },
    async put(t, prev) {
      const cur = cache.get(t.id);
      if (cur && cur !== t && (cur.version || 0) !== prev) return false;
      cache.set(t.id, t);
      // Écriture atomique, sérialisée par tournoi. On attend qu'elle soit sur le disque avant de répondre :
      // un téléphone ne doit jamais voir « enregistré » pour une donnée qui disparaîtrait au redémarrage.
      const data = JSON.stringify(t);
      const p = (writing.get(t.id) || Promise.resolve()).catch(() => {}).then(async () => {
        const tmp = file(t.id) + '.tmp';
        await fsp.writeFile(tmp, data);
        await fsp.rename(tmp, file(t.id));
      });
      writing.set(t.id, p);
      try { await p; } catch (e) {
        cache.delete(t.id); // la prochaine lecture repart de ce qui est vraiment sur le disque
        console.error(`  ⚠️  Écriture impossible de ${file(t.id)} : ${e.message}`);
        throw fail('Enregistrement impossible sur cet ordinateur (disque plein ?) : rien n’a été perdu sur le téléphone, réessayez', 507);
      }
      return true;
    },
    async list() {
      const files = (await fsp.readdir(dir)).filter((f) => f.endsWith('.json'));
      // un fichier abîmé ne doit pas empêcher d'afficher les autres tournois
      return (await Promise.all(files.map((f) => store.get(f.slice(0, -5)).catch(() => null)))).filter(Boolean);
    },
    /** Suppression : le fichier est mis de côté (id.supprime-<date>.json.bak), jamais effacé. */
    async remove(id) {
      cache.delete(id);
      await (writing.get(id) || Promise.resolve()).catch(() => {});
      try { await fsp.rename(file(id), path.join(dir, `${safeId(id)}.supprime-${stamp()}.json.bak`)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    },
    async adminFail(id, value) {
      const now = Date.now();
      let b = adminFails.get(id);
      if (!b || now - b.t > 3600_000) { b = { seen: new Set(), t: now }; adminFails.set(id, b); }
      if (b.seen.size < FAILS_CAP) b.seen.add(String(value).slice(0, 64));
      return b.seen.size;
    },
    async adminFailCount(id) {
      const b = adminFails.get(id);
      return b && Date.now() - b.t <= 3600_000 ? b.seen.size : 0;
    },
    async ping() { await fsp.access(dir, fs.constants.W_OK); return true; },
    // Médias (logos, sons) : rangés à part, adressés par leur empreinte → jamais renvoyés avec le tournoi
    async putMedia(hash, dataUrl) {
      const f = path.join(mediaDir, `${safeId(hash)}.txt`);
      if (fs.existsSync(f)) return;
      await fsp.writeFile(f + '.tmp', dataUrl);
      await fsp.rename(f + '.tmp', f);
    },
    async getMedia(hash) { try { return await fsp.readFile(path.join(mediaDir, `${safeId(hash)}.txt`), 'utf8'); } catch { return null; } },
    async delMedia(hash) { await fsp.rm(path.join(mediaDir, `${safeId(hash)}.txt`), { force: true }); },
    /** Attend la fin des écritures en cours (arrêt propre du serveur). */
    async flush() { await Promise.allSettled([...writing.values()]); },
  };
  return store;
}

// Écriture conditionnelle atomique côté Redis
const CAS = `local v = redis.call('GET', KEYS[2]) or '0'
if v == ARGV[1] then
  redis.call('SET', KEYS[1], ARGV[2])
  redis.call('SET', KEYS[2], ARGV[3])
  redis.call('SADD', KEYS[3], ARGV[4])
  redis.call('SET', KEYS[4], ARGV[5])
  return 1
end
return 0`;

// Code organisateur faux pour un tournoi : noté pendant une heure, quel que soit le serveur qui l'a reçu
const FAIL = `if redis.call('SCARD', KEYS[1]) < tonumber(ARGV[3]) then redis.call('SADD', KEYS[1], ARGV[1]) end
if redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], ARGV[2]) end
return redis.call('SCARD', KEYS[1])`;

/** Redis via l'API REST d'Upstash (intégration « Upstash for Redis » de Vercel) : aucune dépendance. */
export function redisStorage({ url, token, prefix = 'rotation:' }) {
  const base = url.replace(/\/$/, '');
  // Délai maximal par requête ; les lectures sont retentées une fois (une écriture ne l'est jamais :
  // si la réponse se perd, c'est le client qui rejoue, et les saisies sont protégées contre les doublons).
  async function cmd(...args) {
    const read = ['GET', 'MGET', 'SMEMBERS'].includes(args[0]);
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await fetch(base, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(args), signal: AbortSignal.timeout(8000) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || j.error) throw Object.assign(new Error(`Base de données : ${j.error || r.status}`), { db: true });
        return j.result;
      } catch (e) {
        if (!read || attempt >= 1 || e.db) throw e;
        await new Promise((ok) => setTimeout(ok, 150));
      }
    }
  }
  const kDoc = (id) => `${prefix}t:${safeId(id)}`;
  const kVer = (id) => `${prefix}v:${safeId(id)}`;
  const kRev = (id) => `${prefix}r:${safeId(id)}`; // révisions par canal, lues avec la version
  const kSet = `${prefix}tournaments`;
  return {
    kind: 'redis',
    async get(id) { const s = await cmd('GET', kDoc(id)); return s ? JSON.parse(s) : null; },
    async version(id) { const v = await cmd('GET', kVer(id)); return v == null ? null : +v; },
    async stamp(id) {
      const [v, r] = (await cmd('MGET', kVer(id), kRev(id))) || [];
      let rev = {}; try { rev = r ? JSON.parse(r) : {}; } catch { /* ancienne clé : on relira tout */ }
      return { version: v == null ? null : +v, rev };
    },
    async put(t, prev) { return (await cmd('EVAL', CAS, '4', kDoc(t.id), kVer(t.id), kSet, kRev(t.id), String(prev || 0), JSON.stringify(t), String(t.version), safeId(t.id), JSON.stringify(t.rev || {}))) === 1; },
    async list() {
      const ids = (await cmd('SMEMBERS', kSet)) || [];
      if (!ids.length) return [];
      const docs = await cmd('MGET', ...ids.map(kDoc));
      return docs.filter(Boolean).map((s) => JSON.parse(s));
    },
    /** Suppression : une copie reste 30 jours (clé corbeille) pour pouvoir revenir en arrière. */
    async remove(id) {
      const doc = await cmd('GET', kDoc(id));
      if (doc) await cmd('SET', `${prefix}corbeille:${safeId(id)}:${stamp()}`, doc, 'EX', String(30 * 86400));
      await cmd('DEL', kDoc(id), kVer(id), kRev(id)); await cmd('SREM', kSet, safeId(id));
    },
    async adminFail(id, value) { return +(await cmd('EVAL', FAIL, '1', `${prefix}af:${safeId(id)}`, String(value).slice(0, 64), '3600', String(FAILS_CAP))) || 0; },
    async adminFailCount(id) { return +(await cmd('SCARD', `${prefix}af:${safeId(id)}`)) || 0; },
    async ping() { return (await cmd('PING')) === 'PONG'; },
    async putMedia(hash, dataUrl) { await cmd('SET', `${prefix}m:${safeId(hash)}`, dataUrl, 'NX'); },
    async getMedia(hash) { return cmd('GET', `${prefix}m:${safeId(hash)}`); },
    async delMedia(hash) { await cmd('DEL', `${prefix}m:${safeId(hash)}`); },
    async flush() {},
  };
}

/** Choix automatique : Redis si les variables Upstash/Vercel KV sont présentes, sinon fichiers. */
export function pickStorage(dataDir) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) return redisStorage({ url, token });
  return fileStorage(dataDir);
}
