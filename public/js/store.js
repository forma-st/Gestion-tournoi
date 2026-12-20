import { clock } from './time.js';
import { issueCard, cardSale, findCard, blankCards, cancelSale, changeSaleMethod, barLog, saleLine } from './money.js';
import { freshPin, dedupePins, fixSwiss } from './engine.js';
import { sweep as signupSweep, entryStatus, teamStatus } from './modules/signup/logic.js';
// Couche de données : serveur (temps réel, multi-appareils) ou local (navigateur seul, hors-ligne).
// La même interface dans les deux cas. En mode serveur, les saisies de score faites hors réseau
// sont mises en file d'attente et renvoyées automatiquement au retour de la connexion.

const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) {
    const s = JSON.stringify(v);
    try { localStorage.setItem(k, s); } catch {
      // Mémoire du navigateur pleine : on libère les copies de tournois consultés (elles se rechargent),
      // pour ne jamais perdre la file des scores en attente ni les codes.
      try {
        for (const x of Object.keys(localStorage)) if (x.startsWith('rot:cache:') && x !== k) localStorage.removeItem(x);
        localStorage.setItem(k, s);
      } catch { /* mode privé : tant pis, tout reste en mémoire */ }
    }
  },
  del(k) { try { localStorage.removeItem(k); } catch { /* */ } },
};

/** Refus passager du serveur (trop de requêtes, serveur surchargé) : on garde l'envoi pour le renvoyer, sans rien perdre. */
const retryable = (e) => !e.status || e.status === 429 || e.status >= 500;

/** Canaux dont la révision a changé ; undefined (= tout) si on ne peut pas le savoir (ancien serveur, premier passage). */
function changedCh(before, after) {
  if (!before || !after) return undefined;
  const ch = Object.keys(after).filter((k) => after[k] !== before[k]);
  return ch.length ? ch : undefined;
}

const listeners = new Set();
const emit = (msg) => listeners.forEach((f) => f(msg));

export const store = {
  mode: 'local',
  lan: [],
  pending: LS.get('rot:outbox', []),
  bc: 'BroadcastChannel' in self ? new BroadcastChannel('rotation') : null,

  publicUrl: '',
  online: false,
  lastOk: 0, // dernière réponse reçue du serveur (indicateur de santé)
  inflight: {},
  keyRequired: false,
  realtime: true,
  hosted: false,
  watching: null,
  lastVer: {},
  lastRev: {}, // révisions par canal (core, bar…) : on sait ce qui a changé sans relire le tournoi

  async ping() {
    try {
      const r = await fetch('api/ping', { cache: 'no-store' });
      const j = r.ok ? await r.json() : null;
      if (j?.time) clock.offset = j.time - Date.now();
      if (j?.server) { this.mode = 'server'; this.lan = j.lan || []; this.publicUrl = j.publicUrl || ''; this.online = !!j.online; this.keyRequired = !!j.keyRequired; this.realtime = j.realtime !== false; this.hosted = !!j.hosted; this.photoBackend = j.photos ?? null; this.mailProvider = j.mail ?? null; }
    } catch { /* pas de serveur : mode local */ }
  },

  async init() {
    await this.ping();
    if (this.mode === 'server') {
      this.connect();
      // Retour sur l'onglet (téléphone en veille, appli en arrière-plan) : on se remet à jour tout de suite
      document.addEventListener('visibilitychange', () => { if (!document.hidden && this.watching) { emit({ type: 'update', id: this.watching }); this.flush(); } });
    }
    this.bc?.addEventListener('message', (e) => emit(e.data));
    addEventListener('storage', (e) => { if (e.key?.startsWith('rot:t:')) emit({ type: 'update', id: e.key.slice(6) }); });
    addEventListener('online', () => { this.online = true; this.flush(); emit({ type: 'net' }); });
    addEventListener('offline', () => { this.online = false; emit({ type: 'net' }); });
    setInterval(() => this.flush(), 15000);
    return this;
  },

  /** Tournoi affiché à l'écran : c'est lui qu'on surveille quand il n'y a pas de connexion permanente. */
  watch(id) { this.watching = id || null; },

  /** Hébergement sans connexion permanente (Vercel) : on vérifie la version toutes les 3 secondes. */
  startPolling(every = 3000) {
    if (this.polling) return;
    this.polling = setInterval(async () => {
      const id = this.watching;
      if (!id || document.hidden) return;
      try {
        const r = await fetch(`api/t/${encodeURIComponent(id)}/v`, { cache: 'no-store' });
        if (!r.ok) return;
        const { version, rev } = await r.json();
        if (!this.online) { this.online = true; emit({ type: 'net' }); this.flush(); }
        this.lastOk = Date.now();
        if (this.lastVer[id] != null && version != null && version !== this.lastVer[id]) {
          this.lastVer[id] = version;
          emit({ type: 'update', id, ch: changedCh(this.lastRev[id], rev) });
        } else if (version != null) this.lastVer[id] = version;
        if (rev) this.lastRev[id] = rev;
      } catch { if (this.online) { this.online = false; emit({ type: 'net' }); } }
    }, every);
  },

  connect() {
    if (!this.realtime || !('EventSource' in self)) return this.startPolling();
    // Filet de sécurité : si la connexion permanente se fige sans prévenir (tunnel, 4G), on vérifie quand même
    this.startPolling(10000);
    const es = new EventSource('api/events');
    es.onmessage = (e) => {
      let msg; try { msg = JSON.parse(e.data); } catch { return; }
      if (msg.type === 'net') this.ping().then(() => emit({ type: 'net' })); // l'adresse publique vient d'apparaître
      else emit(msg);
    };
    es.onopen = () => {
      const wasOff = !this.online;
      this.online = true; this.lastOk = Date.now();
      emit({ type: 'net' }); this.flush();
      // reconnexion après une coupure : des mises à jour ont pu être manquées
      if (wasOff && this.watching) emit({ type: 'update', id: this.watching });
    };
    es.onerror = () => { this.online = false; emit({ type: 'net' }); };
  },

  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  // -------------------------------------------------------------- admin (code organisateur)
  pin(id) { return LS.get('rot:pins', {})[id] || ''; },
  setPin(id, pin) { const p = LS.get('rot:pins', {}); p[id] = pin; LS.set('rot:pins', p); },

  // -------------------------------------------------------------- portail (PIN équipe/bénévole)
  role(id) { return LS.get('rot:roles', {})[id] || null; },
  setRole(id, role) { const r = LS.get('rot:roles', {}); if (role) r[id] = role; else delete r[id]; LS.set('rot:roles', r); },

  async api(path, opt = {}, id) {
    const headers = { 'content-type': 'application/json', ...(opt.headers || {}) };
    const pin = id && this.pin(id);
    if (pin) headers['x-admin-pin'] = pin;
    const key = LS.get('rot:adminKey', '');
    if (key && !headers['x-admin-key']) headers['x-admin-key'] = key; // la clé générale ouvre tous les tournois
    const ms = opt.timeout || ((opt.method || 'GET') === 'GET' ? 12000 : 15000);
    let r;
    try { r = await fetch(`api/${path}`, { ...opt, headers, cache: 'no-store', signal: AbortSignal.timeout(ms) }); }
    catch (e) {
      if (this.online && this.mode === 'server') { this.online = false; emit({ type: 'net' }); }
      throw Object.assign(new Error(e?.name === 'TimeoutError' ? 'Le réseau ne répond pas' : 'Pas de réseau'), { network: true });
    }
    this.lastOk = Date.now();
    if (!this.online && this.mode === 'server') { this.online = true; emit({ type: 'net' }); setTimeout(() => this.flush(), 0); }
    const j = await r.json().catch(() => ({}));
    // 502/503/504 : le tunnel ou le serveur est momentanément indisponible → traité comme une coupure réseau
    if (r.status >= 502 && r.status <= 504) throw Object.assign(new Error('Serveur momentanément indisponible'), { network: true });
    if (!r.ok) throw Object.assign(new Error(j.error || `Erreur ${r.status}`), { status: r.status, body: j });
    return j;
  },

  // -------------------------------------------------------------- lecture
  async list() {
    if (this.mode === 'server') {
      try { const l = await this.api('tournaments'); LS.set('rot:list', l); return l; } catch { return LS.get('rot:list', []); }
    }
    return LS.get('rot:index', []).map((id) => LS.get(`rot:t:${id}`)).filter(Boolean);
  },

  async get(id) {
    if (this.mode === 'server') {
      if (this.inflight[id]) return this.inflight[id].then((t) => (t ? structuredClone(t) : t));
      const p = this.fetchDoc(id);
      this.inflight[id] = p;
      try { return await p; } finally { delete this.inflight[id]; }
    }
    return LS.get(`rot:t:${id}`, null);
  },

  async fetchDoc(id, raw = false) {
    {
      try {
        // Hébergement Vercel, simple spectateur : on demande la version précise, que le CDN met en cache pour tout le monde
        const ver = this.lastVer[id];
        const viewer = !this.realtime && ver != null && !this.pin(id) && !LS.get('rot:adminKey', '');
        const t = await this.api(viewer ? `t/${id}/pub/${ver}` : `t/${id}`, {}, viewer ? undefined : id);
        LS.set(`rot:cache:${id}`, t);
        this.lastVer[id] = t.version; if (t.rev) this.lastRev[id] = t.rev;
        return raw ? t : this.applyOutbox(t);
      } catch (e) {
        if (e.status === 404) return null;
        const c = LS.get(`rot:cache:${id}`);
        return c ? (raw ? c : this.applyOutbox(c)) : null;
      }
    }
  },

  /** État de la connexion pour les indicateurs : ok, lent (pas de nouvelles depuis 30 s), coupé. */
  health() {
    if (this.mode === 'local') return { state: 'local', pending: 0 };
    const age = this.lastOk ? Date.now() - this.lastOk : Infinity;
    return { state: !this.online ? 'off' : age > 30000 ? 'slow' : 'ok', age, pending: this.pending.length };
  },

  isAdmin(t) { return this.mode === 'local' || (t && t.adminPin != null); },

  async login(id, pin) {
    if (this.mode === 'local') return true;
    this.setPin(id, pin);
    try { await this.api(`t/${id}/auth`, { method: 'POST' }, id); return true; } catch (e) { this.setPin(id, ''); throw e; }
  },

  // -------------------------------------------------------------- écriture
  async create(t) {
    if (this.mode === 'server') {
      const key = LS.get('rot:adminKey', '');
      const r = await this.api('tournaments', { method: 'POST', body: JSON.stringify(t), headers: key ? { 'x-admin-key': key } : {} });
      this.setPin(t.id, t.adminPin);
      return r;
    }
    t.version = 1;
    LS.set(`rot:t:${t.id}`, t);
    LS.set('rot:index', [...new Set([...LS.get('rot:index', []), t.id])]);
    this.notify(t.id);
    return t;
  },

  /** Applique fn(copie) puis enregistre ; en cas de conflit, relit et rejoue. */
  async mutate(id, fn) {
    for (let attempt = 0; attempt < 4; attempt++) {
      // côté serveur : le document tel qu'enregistré, sans les scores encore en file d'attente sur cet appareil
      // (sinon ils seraient enregistrés ici, puis ajoutés une seconde fois à leur envoi)
      const cur = this.mode === 'server' ? await this.fetchDoc(id, true) : await this.get(id);
      if (!cur) throw new Error('Tournoi introuvable');
      const next = structuredClone(cur);
      const res = fn(next) || next;
      if (Array.isArray(res.teams)) dedupePins(res); // deux rôles ne partagent jamais un code
      if (Array.isArray(res.matches)) fixSwiss(res); // ronde suisse commencée : affiches figées
      if (this.mode === 'local') {
        res.version = (cur.version || 0) + 1;
        res.updatedAt = new Date().toISOString();
        LS.set(`rot:t:${id}`, res);
        this.notify(id);
        return res;
      }
      for (const m of res.matches || []) delete m.queued;
      try {
        const saved = await this.api(`t/${id}`, { method: 'PUT', body: JSON.stringify({ baseVersion: cur.version, doc: res }) }, id);
        LS.set(`rot:cache:${id}`, saved);
        this.lastVer[id] = saved.version;
        return saved;
      } catch (e) {
        if (e.status !== 409) throw e;
      }
    }
    throw new Error('Conflit de mise à jour, réessayez');
  },

  async remove(id) {
    if (this.mode === 'server') await this.api(`t/${id}`, { method: 'DELETE' }, id);
    else { LS.del(`rot:t:${id}`); LS.set('rot:index', LS.get('rot:index', []).filter((x) => x !== id)); this.notify(id); }
  },

  notify(id) { const msg = { type: 'update', id }; this.bc?.postMessage(msg); emit(msg); },

  // -------------------------------------------------------------- feuille de match
  /** payload : {matchId, token|pin, sets, status, ...} */
  async submitScore(id, payload) {
    if (this.mode === 'local') {
      return this.mutate(id, (t) => {
        const m = t.matches.find((x) => x.id === payload.matchId);
        if (!m) throw new Error('Match introuvable');
        Object.assign(m, pick(payload, ['sets', 'status', 'tieWinner', 'submittedBy', 'signatures', 'comment', 'timer', 'forfeit']));
        if (payload.status === 'live' && !m.startedAt) m.startedAt = new Date().toISOString();
        if (payload.status === 'done') { m.finishedAt = new Date().toISOString(); m.validated = !t.scoreValidation; }
      });
    }
    payload = { ...payload, op: payload.op || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}` };
    // des envois du même match attendent déjà : on passe derrière eux pour garder l'ordre
    if (this.pending.some((p) => p.id === id && (p.kind || 'score') === 'score' && p.payload.matchId === payload.matchId)) {
      this.queue(id, 'score', payload);
      this.flush();
      return { queued: true };
    }
    try {
      return await this.api(`t/${id}/score`, { method: 'POST', body: JSON.stringify({ ...payload, pin: payload.pin || this.role(id)?.pin }) }, id);
    } catch (e) {
      if (!retryable(e)) throw e; // refus du serveur : on remonte l'erreur
      // réseau absent : file d'attente ; renvoyé tel quel (même identifiant) → jamais compté deux fois
      this.queue(id, 'score', payload);
      return { queued: true };
    }
  },

  queue(id, kind, payload) {
    this.syncOutbox();
    this.pending.push({ id, kind, payload, at: Date.now(), qid: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}` });
    LS.set('rot:outbox', this.pending);
    emit({ type: 'net' });
  },

  /**
   * Plusieurs onglets (administration + caisse) partagent la même file d'attente : avant d'écrire,
   * on reprend ce que les autres onglets y ont mis, pour ne jamais effacer leurs envois en attente.
   */
  syncOutbox() {
    const key = (p) => p.qid || `${p.id}|${p.kind}|${p.payload?.sid || p.payload?.op || JSON.stringify(p.payload)}`;
    const mine = new Set(this.pending.map(key));
    this.pending = [...this.pending, ...LS.get('rot:outbox', []).filter((p) => !mine.has(key(p)))];
    return key;
  },

  /** Envois refusés par le serveur au retour du réseau (ex. vente d'un produit retiré de la carte) : à traiter à la main. */
  rejected: LS.get('rot:rejected', []),
  dismissRejected(id) { this.rejected = this.rejected.filter((x) => x.tid !== id); LS.set('rot:rejected', this.rejected); emit({ type: 'net' }); },

  // -------------------------------------------------------------- buvette
  /** sale : {items:[{pid, qty}], method, by} ; pin : code buvette/bénévole (ou admin). */
  async sale(id, sale, pin) {
    const payload = { ...sale, sid: sale.sid || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: sale.at || new Date().toISOString(), pin };
    if (payload.fix && this.mode === 'local') return this.mutate(id, (t) => { changeSaleMethod(t, payload.fix, payload.method, payload.by); });
    if (payload.fix) return this.api(`t/${id}/sale`, { method: 'POST', body: JSON.stringify(payload) }, id);
    if (sale.method === 'points') {
      if (this.mode === 'local') { let r; await this.mutate(id, (t) => { r = cardSale(t, { code: payload.card, items: payload.items, sid: payload.sid, at: payload.at }); }); return { ok: true, pts: r.pts, balance: r.card.balance, name: r.card.name, code: r.card.code }; }
      try { return await this.api(`t/${id}/sale`, { method: 'POST', body: JSON.stringify(payload) }, id); }
      catch (e) { if (!e.status) throw new Error('Pas de réseau : le paiement par carte a besoin de la connexion. Payez en espèces ou réessayez.'); throw e; }
    }
    if (this.mode === 'local') {
      if (payload.cancel) return this.mutate(id, (t) => { cancelSale(t, payload.cancel); });
      return this.mutate(id, (t) => {
        t.sales ??= [];
        const items = payload.items.map((it) => { if (it.pid === 'libre') return +it.price > 0 && { pid: 'libre', name: it.name || 'Montant libre', qty: 1, price: Math.round(+it.price * 100) / 100 }; const l = saleLine(t, it, payload.at); if (l) delete l.pts; return l; }).filter(Boolean);
        t.sales.push({ id: payload.sid, at: payload.at, items, total: Math.round(items.reduce((a, i) => a + i.qty * i.price, 0) * 100) / 100, method: payload.method, by: payload.by || '' });
      });
    }
    try { return await this.api(`t/${id}/sale`, { method: 'POST', body: JSON.stringify(payload) }, id); }
    catch (e) { if (!retryable(e)) throw e; this.queue(id, 'sale', payload); return { queued: true }; }
  },

  // -------------------------------------------------------------- buvette animée
  /** Lancer ({ op: 'start', offer }) ou arrêter ({ op: 'stop', id }) une happy hour ou une vente flash. */
  async promo(id, payload, pin) {
    if (this.mode === 'local') {
      return this.mutate(id, (t) => {
        t.promo ??= {}; t.promo.offers ??= [];
        if (payload.op === 'stop') { const o = t.promo.offers.find((x) => x.id === payload.id); if (o) o.until = new Date().toISOString(); return; }
        const o = payload.offer, now = Date.now();
        const p = (t.buvette || []).find((x) => x.id === o.pid);
        t.promo.offers.push({ ...o, id: Math.random().toString(36).slice(2, 10), from: new Date(now).toISOString(), until: new Date(now + o.minutes * 60000).toISOString(),
          detail: o.kind === 'flash' ? `${p?.name || ''} à ${String(o.price).replace('.', ',')} €` : `${o.pct ? `−${o.pct} %` : `−${o.off} €`} ${o.cats?.length ? `sur ${o.cats.join(', ').toLowerCase()}` : 'sur toute la carte'}` });
      });
    }
    return this.api(`t/${id}/promo`, { method: 'POST', body: JSON.stringify({ ...payload, pin }) }, id);
  },

  // -------------------------------------------------------------- accueil sur tablette
  /** Pointe (ou dépointe) l'arrivée d'une équipe avec le code buvette/bénévole ; sans teamId, vérifie seulement le code. */
  async checkin(id, teamId, checkedIn, pin) {
    if (this.mode === 'local') {
      if (teamId == null) return { ok: true };
      return this.mutate(id, (t) => {
        const y = t.teams.find((x) => x.id === teamId);
        if (!y) return;
        y.forceIn = !!checkedIn; y.checkedIn = !!checkedIn;
        if (checkedIn) { y.late = false; y.arrivedAt = new Date().toISOString(); } else y.present = [];
      });
    }
    const payload = { teamId, checkedIn: !!checkedIn, pin };
    if (teamId == null) return this.api(`t/${id}/checkin`, { method: 'POST', body: JSON.stringify(payload) }, id);
    // un pointage de la même équipe attend déjà le réseau : on passe derrière lui
    if (this.pending.some((p) => p.id === id && p.kind === 'checkin' && p.payload.teamId === teamId)) { this.queue(id, 'checkin', payload); this.flush(); return { queued: true }; }
    try { return await this.api(`t/${id}/checkin`, { method: 'POST', body: JSON.stringify(payload) }, id); }
    catch (e) { if (!retryable(e)) throw e; this.queue(id, 'checkin', payload); return { queued: true }; }
  },

  /** Buvette : total encaissé et historique (code buvette/bénévole ou organisateur). */
  async barLog(id, pin) {
    if (this.mode === 'local') { const t = await this.get(id); return { ...barLog(t), version: t.version }; }
    return this.api(`t/${id}/barlog`, { method: 'POST', body: JSON.stringify({ pin }) }, id);
  },

  /** Cartes à points : op = 'issue' | 'lookup' | 'blank'. */
  async card(id, op, data, pin) {
    if (this.mode === 'local') {
      let out;
      if (op === 'lookup') { const t = await this.get(id); const c = findCard(t, data.code); if (!c) throw new Error('Carte inconnue : vérifiez le code'); return { ...c }; }
      await this.mutate(id, (t) => {
        if (op === 'issue') out = { ...issueCard(t, data) };
        if (op === 'blank') { blankCards(t, data.n || 30); out = { ok: true }; }
      });
      return out;
    }
    try { return await this.api(`t/${id}/card`, { method: 'POST', body: JSON.stringify({ ...data, op, pin }) }, id); }
    catch (e) { if (!e.status) throw new Error('Pas de réseau : réessayez dans un instant.'); throw e; }
  },

  /** Carte virtuelle du joueur (lien secret). */
  async myCard(id, code, key) {
    if (this.mode === 'local') { const t = await this.get(id); const c = findCard(t, code); if (!c || c.key !== key) throw new Error('Carte introuvable'); return { code: c.code, name: c.name, balance: c.balance, ops: (c.ops || []).slice(-15).reverse() }; }
    return this.api(`t/${id}/card/${encodeURIComponent(code)}?k=${encodeURIComponent(key)}`);
  },

  // -------------------------------------------------------------- inscriptions avancées : page de suivi d'une équipe
  async signupStatus(id, ref, key, op) {
    if (this.mode === 'local') {
      let out;
      const run = (t) => { const x = t.teams.find((y) => y.ref === ref && (!y.key || y.key === key)); if (!x) throw new Error('Inscription introuvable'); if (op === 'withdraw') { x.status = 'withdrawn'; delete x.holdUntil; signupSweep(t); } out = teamStatus(t, x); };
      if (op) await this.mutate(id, run); else run(await this.get(id));
      return out;
    }
    if (op) { const r = await this.api(`t/${id}/signup/${encodeURIComponent(ref)}`, { method: 'POST', body: JSON.stringify({ k: key, op }) }); emit({ type: 'update', id }); return r; }
    return this.api(`t/${id}/signup/${encodeURIComponent(ref)}?k=${encodeURIComponent(key)}`);
  },

  // -------------------------------------------------------------- mur photo (serveur seulement : les fichiers sont rangés à part)
  photoBackend: null,
  mailProvider: null,
  async mailAction(id, payload) {
    if (this.mode === 'local') throw new Error('Les mails ont besoin du serveur');
    const r = await this.api(`t/${id}/mail`, { method: 'POST', body: JSON.stringify(payload), timeout: 60000 }, id);
    if (payload.op === 'run') emit({ type: 'update', id });
    return r;
  },
  async photoUpload(id, payload) {
    if (this.mode === 'local') throw new Error('Le mur photo a besoin du serveur (lancez l’application en ligne ou sur l’ordinateur du gymnase)');
    const r = await this.api(`t/${id}/photo`, { method: 'POST', body: JSON.stringify(payload), timeout: 60000 }, id);
    emit({ type: 'update', id });
    return r;
  },
  async photoMod(id, op, ids, pin) {
    if (this.mode === 'local') throw new Error('Le mur photo a besoin du serveur');
    const r = await this.api(`t/${id}/photo`, { method: 'POST', body: JSON.stringify({ op, id: ids, pin }) }, id);
    emit({ type: 'update', id });
    return r;
  },
  async album(id) {
    if (this.mode === 'local') return { photos: [], albumUrl: '' };
    return this.api(`t/${id}/photos`);
  },

  // -------------------------------------------------------------- cagnotte
  async donate(id, d) {
    if (this.mode === 'local') return this.mutate(id, (t) => { (t.charity.donations ??= []).push({ id: Math.random().toString(36).slice(2, 8), ...d, at: new Date().toISOString(), validated: false }); });
    return this.api(`t/${id}/donation`, { method: 'POST', body: JSON.stringify(d) });
  },

  applyOutbox(t) {
    for (const p of this.pending.filter((x) => x.id === t.id && (x.kind || 'score') === 'score')) {
      const m = t.matches.find((x) => x.id === p.payload.matchId);
      if (m) Object.assign(m, pick(p.payload, ['sets', 'status', 'tieWinner', 'timer']), { queued: true });
    }
    for (const p of this.pending.filter((x) => x.id === t.id && x.kind === 'checkin')) {
      const y = t.teams?.find((x) => x.id === p.payload.teamId);
      if (y) y.checkedIn = p.payload.checkedIn;
    }
    return t;
  },

  async flush() {
    if (this.mode !== 'server' || !this.pending.length || this.flushing) return;
    this.flushing = true;
    try {
      const batch = this.pending.slice();
      const left = [], blocked = new Set();
      for (const p of batch) {
        const path = ['sale', 'checkin'].includes(p.kind) ? p.kind : 'score';
        const key = `${p.id}|${path}|${p.payload.matchId || p.payload.teamId || ''}`;
        // un envoi a échoué pour ce match : les suivants attendent (l'ordre compte : « terminé » en dernier)
        if (blocked.has(key)) { left.push(p); continue; }
        try { await this.api(`t/${p.id}/${path}`, { method: 'POST', body: JSON.stringify({ ...p.payload, pin: p.payload.pin || this.role(p.id)?.pin }) }, p.id); }
        catch (e) {
          if (retryable(e)) { left.push(p); blocked.add(key); continue; }
          console.warn('Envoi refusé par le serveur', e.message, p);
          if (p.kind === 'sale' || p.kind === 'checkin') {
            const { pin, ...data } = p.payload;
            this.rejected = [...LS.get('rot:rejected', []), { tid: p.id, kind: p.kind, error: e.message, payload: data, at: p.at }].slice(-50);
            LS.set('rot:rejected', this.rejected);
          }
        }
      }
      // les envois ajoutés pendant la boucle (dans cet onglet ou un autre) restent en file, derrière
      const k = this.syncOutbox();
      const inBatch = new Set(batch.map(k));
      this.pending = [...left, ...this.pending.filter((p) => !inBatch.has(k(p)))];
      LS.set('rot:outbox', this.pending);
    } finally {
      this.flushing = false;
    }
    emit({ type: 'net' });
  },

  // -------------------------------------------------------------- portail
  async pinLogin(id, pin) {
    if (this.mode === 'local') {
      const t = await this.get(id);
      if (pin === t.volunteerPin) return { role: 'volunteer', pin };
      const team = t.teams.find((x) => x.pin === pin);
      if (team) return { role: 'team', teamId: team.id, name: team.name, pin };
      throw new Error('Code inconnu');
    }
    const r = await this.api(`t/${id}/pin`, { method: 'POST', body: JSON.stringify({ pin }) });
    return { ...r, pin };
  },

  /** Animations : message sur le mur des supporters ({ kind: 'cheer', name, text, team }) ou pronostic ({ kind: 'vote', team, device }). */
  async funPost(id, body) {
    if (this.mode === 'local') throw new Error('Les animations ont besoin du serveur');
    const r = await this.api(`t/${id}/fun`, { method: 'POST', body: JSON.stringify(body) }, id);
    emit({ type: 'update', id });
    return r;
  },
  async message(id, from, text) {
    if (this.mode === 'local') return this.mutate(id, (t) => { (t.messages ??= []).push({ id: Math.random().toString(36).slice(2, 8), from, text, at: new Date().toISOString(), read: false }); });
    return this.api(`t/${id}/message`, { method: 'POST', body: JSON.stringify({ from, text }) });
  },

  // -------------------------------------------------------------- inscription
  async register(id, data) {
    if (this.mode === 'server') return this.api(`t/${id}/register`, { method: 'POST', body: JSON.stringify(data) });
    let out;
    if (data.kind === 'player') {
      await this.mutate(id, (t) => {
        t.players ??= [];
        if (t.players.some((p) => p.name.toLowerCase() === data.name.trim().toLowerCase())) throw new Error('Vous êtes déjà inscrit(e)');
        t.players.push({ id: Math.random().toString(36).slice(2, 8), name: data.name.trim(), level: +data.level || 2, gender: data.gender || '', contact: data.contact || '', present: false, paid: false, source: 'online', createdAt: new Date().toISOString() });
      });
      return { ok: true };
    }
    await this.mutate(id, (t) => {
      const r = t.registration || {};
      if (!r.open) throw new Error('Les inscriptions sont fermées');
      if (t.teams.some((x) => x.name.toLowerCase() === data.name.trim().toLowerCase())) throw new Error('Ce nom d’équipe est déjà pris');
      const team = {
        id: Math.random().toString(36).slice(2, 8), pin: freshPin(t),
        name: data.name.trim(), captain: data.captain, email: data.email, phone: data.phone, players: data.players || [], level: +data.level || 2, comment: data.comment,
        payment: r.fee > 0 || (r.barCard?.enabled && data.barOption) ? 'unpaid' : 'free', barOption: !!(r.barCard?.enabled && data.barOption),
        checkedIn: false, source: 'online', createdAt: new Date().toISOString(), ref: `${t.id.slice(0, 3).toUpperCase()}-${Math.random().toString(16).slice(2, 6).toUpperCase()}`,
        key: Math.random().toString(16).slice(2, 14),
      };
      signupSweep(t);
      Object.assign(team, entryStatus(t, team));
      t.teams.push(team);
      out = { ok: true, team };
    });
    return out;
  },

  setAdminKey(k) { LS.set('rot:adminKey', (k || '').trim()); },
  adminKey() { return LS.get('rot:adminKey', ''); },
  /** Vérifie une clé organisateur auprès du serveur ; renvoie un message d'erreur ou ''. */
  async checkAdminKey(k) {
    try { await this.api('key', { method: 'POST', headers: { 'x-admin-key': (k || '').trim() } }); return ''; }
    catch (e) { return e.status ? e.message : 'Pas de réseau : réessayez'; }
  },

  /**
   * Adresse à mettre dans les QR codes, par ordre de priorité :
   * adresse saisie à la main › adresse publique du serveur (tunnel / hébergement) ›
   * adresse de la page si elle est déjà publique › IP du réseau local.
   */
  baseUrl() {
    const custom = LS.get('rot:baseUrl', '');
    if (custom) return custom.replace(/\/$/, '') + '/';
    if (this.publicUrl) return this.publicUrl.replace(/\/$/, '') + '/';
    const u = new URL('.', location.href);
    if (/^(localhost|127\.)/.test(u.hostname) && this.lan[0]) u.hostname = this.lan[0];
    return u.href.split('#')[0];
  },

  /** Comment les téléphones joignent l'application. */
  reach() {
    if (this.mode === 'local') return 'local';
    if (this.hosted || this.publicUrl || !/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname)) return 'internet';
    return 'lan';
  },
  setBaseUrl(v) { LS.set('rot:baseUrl', v || ''); },
  LS,
};

function pick(o, keys) { const r = {}; for (const k of keys) if (k in o) r[k] = o[k]; return r; }

// Un autre onglet a modifié la file d'attente (envoi réussi, nouvelle vente) : on la reprend telle quelle
if (typeof addEventListener === 'function') {
  addEventListener('storage', (e) => {
    if (e.key === 'rot:outbox' && !store.flushing) { store.pending = LS.get('rot:outbox', []); emit({ type: 'net' }); }
    if (e.key === 'rot:rejected') store.rejected = LS.get('rot:rejected', []);
  });
}
