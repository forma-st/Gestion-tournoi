// Mur photo, côté organisation : réglages, QR à afficher, photos à valider, album et export ZIP.
// Chargé seulement à l'ouverture de l'onglet Photos.
import { store } from '../../store.js';
import { html, toast, confirmBox, download, plural } from '../../ui.js';
import { qrSvg } from '../../qr.js';
import { photoSettings, sharePath, tilt } from './common.js';
import { makeZip } from './zip.js';

const STORAGE = {
  blob: ['ok', 'Les photos sont rangées dans Vercel Blob (stockage en ligne du projet).'],
  local: ['ok', 'Les photos sont rangées sur l’ordinateur qui fait tourner l’application (dossier data/media).'],
};

export function panel(ctx) {
  const { t } = ctx;
  const set = photoSettings(t);
  const all = Array.isArray(t.photos) ? t.photos : [];
  const wait = all.filter((p) => p.status === 'wait').slice().reverse();
  const shown = all.filter((p) => p.status !== 'wait').slice().reverse();
  const url = `${store.baseUrl()}${sharePath(t)}`;
  const st = store.mode === 'local' ? ['warn', 'Le mur photo a besoin du serveur : lancez l’application en ligne ou sur l’ordinateur du gymnase.']
    : STORAGE[store.photoBackend] || ['warn', 'Aucun stockage de photos n’est configuré. Dans Vercel : onglet Storage, créez un stockage Blob en accès public et reliez-le à ce projet, puis redéployez. Les photos pourront alors être envoyées.'];
  const card = (p, pending) => html`<figure class="phadm-item ${pending ? 'wait' : ''}" data-ph="${p.id}">
    <a href="${p.url}" target="_blank" rel="noopener" class="phadm-img" style="--r:${tilt(p.id)}deg"><img src="${p.url}" alt="${p.caption || 'Photo'}" loading="lazy" decoding="async"></a>
    <figcaption><b>${p.by || 'Anonyme'}</b>${p.caption ? html` · ${p.caption}` : ''}<span class="hint">${new Date(p.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span></figcaption>
    <div class="row" style="gap:.4rem">${pending
      ? html`<button class="btn sm" data-act="ph-ok" data-id="${p.id}">Valider</button><button class="btn ghost sm" data-act="ph-del" data-id="${p.id}">Refuser</button>`
      : html`<button class="btn ghost sm" data-act="ph-wait" data-id="${p.id}" title="Retirer du grand écran sans l’effacer">Masquer</button><button class="btn danger sm" data-act="ph-del" data-id="${p.id}">Supprimer</button>`}</div>
  </figure>`;
  return html`<div class="stack">
    <div><h2 style="margin:0">Mur photo</h2><p class="hint" style="margin:.25rem 0 0">Les spectateurs envoient leurs photos depuis leur téléphone ; elles passent en polaroïds sur le grand écran. Après la soirée, exportez l’album pour le déposer sur le site du club.</p></div>
    ${st[0] === 'warn' ? html`<div class="next-step"><p style="margin:0">${st[1]}</p></div>` : ''}
    <div class="wizard">
      <div class="stack">
        <section class="card stack" aria-labelledby="ph-wait-h">
          <div class="row between"><h3 id="ph-wait-h" style="margin:0">À valider${wait.length ? html` <span class="badge">${wait.length}</span>` : ''}</h3>${wait.length > 1 ? html`<button class="btn sm" data-act="ph-okall">Tout valider</button>` : ''}</div>
          ${wait.length ? html`<div class="phadm-grid">${wait.map((p) => card(p, true))}</div>`
            : html`<p class="hint" style="margin:0">${set.moderation === 'auto' ? 'Validation automatique : les photos passent directement sur le mur.' : 'Aucune photo en attente. Les nouvelles apparaissent ici toutes seules.'}</p>`}
        </section>
        <section class="card stack" aria-labelledby="ph-ok-h">
          <h3 id="ph-ok-h" style="margin:0">Sur le mur (${shown.length})</h3>
          ${shown.length ? html`<div class="phadm-grid">${shown.map((p) => card(p, false))}</div>` : html`<p class="hint" style="margin:0">Pas encore de photo affichée.</p>`}
        </section>
      </div>
      <aside class="stack">
        <form class="card stack" data-nosubmit><h3 style="margin:0">Réglages</h3>
          <label class="f">Validation des photos<select data-path="modules.photos.moderation">
            <option value="manual" ${set.moderation !== 'auto' ? 'selected' : ''}>Je valide chaque photo avant l’affichage</option>
            <option value="auto" ${set.moderation === 'auto' ? 'selected' : ''}>Affichage immédiat (je retire après coup)</option></select></label>
          <label class="check"><input type="checkbox" data-path="modules.photos.tv" ${set.tv !== false ? 'checked' : ''}> Afficher le mur sur le grand écran</label>
          <label class="f">Album sur le site du club<input type="url" data-path="modules.photos.albumUrl" value="${set.albumUrl}" placeholder="https://www.rambouillet-volleyball.fr/…"></label>
          <p class="hint" style="margin:0">Une fois l’album déposé sur le site, collez son adresse : la page des photos y renverra.</p>
          <p class="small muted" style="margin:0">${STORAGE[store.photoBackend]?.[1] || ''}</p>
        </form>
        <div class="card stack"><h3 style="margin:0">QR « Partage ta photo »</h3>
          <div style="max-width:220px">${qrSvg(url)}</div>
          <code class="small" style="word-break:break-all">${url}</code>
          <div class="row"><button class="btn ghost sm" data-act="copy" data-text="${url}">Copier le lien</button><a class="btn ghost sm" href="${sharePath(t)}" target="_blank" rel="noopener">Ouvrir la page</a></div>
          <p class="hint" style="margin:0">Le QR passe aussi sur le grand écran avec le mur.</p></div>
        <div class="card stack"><h3 style="margin:0">Album</h3>
          <p class="small" style="margin:0">${plural(shown.length, 'photo validée', 'photos validées')}, nommées et classées par heure : prêtes à déposer dans un album du site du club.</p>
          <button class="btn" data-act="ph-zip" ${shown.length ? '' : 'disabled'}>Exporter l’album (ZIP)</button>
          ${all.length ? html`<button class="btn danger sm" data-act="ph-clear">Supprimer toutes les photos</button>` : ''}</div>
      </aside>
    </div>
  </div>`;
}

const slug = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

async function exportZip(t, btn) {
  const list = (t.photos || []).filter((p) => p.status !== 'wait').sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const files = [];
  let miss = 0;
  for (let i = 0; i < list.length; i++) {
    btn.textContent = `Préparation ${i + 1}/${list.length}…`;
    const p = list[i];
    try {
      const r = await fetch(p.url, { mode: /^https?:/.test(p.url) ? 'cors' : 'same-origin' });
      if (!r.ok) throw new Error();
      const ext = /webp/.test(r.headers.get('content-type') || '') ? 'webp' : 'jpg';
      files.push({ name: `${slug(t.name) || 'tournoi'}-${String(i + 1).padStart(3, '0')}${p.by ? `-${slug(p.by)}` : ''}.${ext}`, data: new Uint8Array(await r.arrayBuffer()), date: new Date(p.at) });
    } catch { miss++; }
  }
  if (!files.length) throw new Error('Aucune photo n’a pu être récupérée');
  download(`album-${slug(t.name) || t.id}-${t.date || ''}.zip`.replace(/-\.zip$/, '.zip'), makeZip(files));
  return miss;
}

/** Actions de l'onglet (data-act="ph-…"). Renvoie true si l'action a été traitée. */
export async function onAction(ctx, act, b) {
  const { t } = ctx;
  const ids = b.dataset.id ? [b.dataset.id] : [];
  try {
    if (act === 'ph-ok' || act === 'ph-wait') { b.disabled = true; await store.photoMod(t.id, act.slice(3), ids); }
    else if (act === 'ph-okall') { await store.photoMod(t.id, 'ok', t.photos.filter((p) => p.status === 'wait').map((p) => p.id)); toast('Photos validées', 'ok'); }
    else if (act === 'ph-del') {
      const p = t.photos.find((x) => x.id === ids[0]);
      if (p?.status !== 'wait' && !(await confirmBox('Supprimer cette photo ?', 'Elle disparaît du grand écran et de l’album. Le fichier est effacé.', 'Supprimer'))) return true;
      b.disabled = true; await store.photoMod(t.id, 'del', ids);
    } else if (act === 'ph-clear') {
      if (!(await confirmBox('Supprimer toutes les photos ?', `Les ${t.photos.length} photos sont effacées du mur, de l’album et du stockage. Pensez à exporter l’album avant.`, 'Tout supprimer'))) return true;
      for (let i = 0; i < t.photos.length; i += 100) await store.photoMod(t.id, 'del', t.photos.slice(i, i + 100).map((p) => p.id));
      toast('Photos supprimées', 'ok');
    } else if (act === 'ph-zip') {
      const label = b.textContent; b.disabled = true;
      try { const miss = await exportZip(t, b); toast(miss ? `Album exporté (${plural(miss, 'photo manquante', 'photos manquantes')})` : 'Album exporté', miss ? '' : 'ok'); }
      finally { b.disabled = false; b.textContent = label; }
      return true;
    } else return false;
  } catch (e) { toast(e.message, 'err'); b.disabled = false; return true; }
  ctx.rerender();
  return true;
}

export const photoBadge = (t) => (Array.isArray(t.photos) ? t.photos.filter((p) => p.status === 'wait').length : 0);
