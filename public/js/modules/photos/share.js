// Page « Partage ta photo » : ouverte par le QR du grand écran ou des tables. Un spectateur prend ou choisit
// des photos ; elles sont réduites sur le téléphone (≈ 1 600 px, 200 à 400 Ko) avant l'envoi, pour passer
// même sur la 4G saturée d'un gymnase.
import { store } from '../../store.js';
import { html, toast, clubMark, safeUrl, plural, $ } from '../../ui.js';
import { photoSettings, shownPhotos, tilt } from './common.js';
import { moduleOn } from '../index.js';

const MAX_SIDE = 1600, MAX_FILES = 6;
const NAME_KEY = 'rot:photoBy';

/** Réduit une photo sur le téléphone : JPEG, plus grand côté 1 600 px, orientation de l'appareil respectée. */
export async function shrink(file) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    src = await new Promise((ok, ko) => { const u = URL.createObjectURL(file); const i = new Image(); i.onload = () => { URL.revokeObjectURL(u); ok(i); }; i.onerror = () => { URL.revokeObjectURL(u); ko(new Error('Photo illisible')); }; i.src = u; });
  }
  const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight;
  if (!w0 || !h0) throw new Error('Photo illisible');
  const k = Math.min(1, MAX_SIDE / Math.max(w0, h0));
  const w = Math.round(w0 * k), h = Math.round(h0 * k);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(src, 0, 0, w, h);
  src.close?.();
  let data = '';
  for (const q of [0.82, 0.72, 0.6, 0.5]) { data = c.toDataURL('image/jpeg', q); if (data.length < 1_300_000) break; }
  return { data, w, h };
}

export async function view(ctx) {
  const { t } = ctx;
  if (!moduleOn(t, 'photos')) return { title: 'Photos', html: html`<main class="sheet"><div class="empty">Pas de mur photo pour ce tournoi.</div><p class="small" style="text-align:center"><a href="#/t/${t.id}">Matchs et classements</a></p></main>` };
  const set = photoSettings(t);
  const photos = shownPhotos(t);
  const album = safeUrl(set.albumUrl);
  let picked = []; // { file, url (aperçu) }
  return {
    title: `Partage ta photo · ${t.name}`,
    bodyClass: 'phshare-body',
    html: html`<main class="phshare">
      <header class="phs-head"><a class="phs-mark" href="#/t/${t.id}" aria-label="Retour aux matchs">${clubMark(t)}</a><div><h1>Partage ta photo</h1><p>${t.name}</p></div></header>
      <section class="phs-send" aria-labelledby="phs-send-h">
        <h2 id="phs-send-h" class="sr">Envoyer des photos</h2>
        <label class="phs-pick"><input type="file" accept="image/*" multiple class="sr" id="phs-file"><span class="phs-pick-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.6"/></svg></span><b>Prendre ou choisir des photos</b><span>${MAX_FILES} au plus à la fois</span></label>
        <div id="phs-picked" class="phs-picked" hidden></div>
        <form id="phs-form" class="stack" hidden>
          <label class="f">Ton prénom ou ton équipe <span class="muted">(facultatif)</span><input name="by" maxlength="40" autocomplete="given-name"></label>
          <label class="f">Une légende <span class="muted">(facultatif)</span><input name="caption" maxlength="80" placeholder="Le smash de la soirée !"></label>
          <button class="btn ball block phs-go" id="phs-go">Envoyer</button>
          <p class="phs-note">${set.moderation === 'auto' ? 'Tes photos passent tout de suite sur le grand écran.' : 'Tes photos passent sur le grand écran après validation par l’organisation.'} En envoyant, tu acceptes qu’elles soient affichées pendant la soirée et publiées dans l’album du club.</p>
        </form>
        <p id="phs-done" class="phs-done" role="status" aria-live="polite"></p>
      </section>
      <section class="phs-wall" aria-labelledby="phs-wall-h">
        <h2 id="phs-wall-h">${photos.length ? `Les dernières photos (${photos.length})` : 'Le mur est encore vide'}</h2>
        ${photos.length ? html`<div class="phs-grid">${photos.slice(0, 30).map((p) => html`<a class="phs-pol" href="${p.url}" target="_blank" rel="noopener" style="--r:${tilt(p.id)}deg"><img src="${p.url}" alt="${p.caption || 'Photo du tournoi'}" loading="lazy" decoding="async"><span>${p.caption || p.by || ''}</span></a>`)}</div>`
          : html`<p class="phs-note">Sois le premier : ta photo s’affichera sur le grand écran du gymnase.</p>`}
        ${album ? html`<a class="btn ghost block phs-album" href="${album}" target="_blank" rel="noopener">Tout l’album sur le site du club</a>` : ''}
      </section>
      <p class="phs-foot"><a href="#/t/${t.id}">Matchs et classements</a></p>
    </main>`,
    keep: () => picked.length > 0 || !!document.activeElement?.closest?.('#phs-form'),
    mount(root) {
      const form = $('#phs-form', root), list = $('#phs-picked', root), done = $('#phs-done', root), go = $('#phs-go', root);
      form.by.value = localStorage.getItem(NAME_KEY) || '';
      const paint = () => {
        list.hidden = form.hidden = !picked.length;
        list.innerHTML = '';
        picked.forEach((p, i) => {
          const f = document.createElement('figure');
          f.className = 'phs-thumb';
          f.innerHTML = `<img alt=""><button type="button" class="phs-rm" aria-label="Retirer cette photo">×</button>`;
          f.querySelector('img').src = p.url;
          f.querySelector('button').addEventListener('click', () => { URL.revokeObjectURL(p.url); picked.splice(i, 1); paint(); });
          list.append(f);
        });
        go.textContent = picked.length > 1 ? `Envoyer les ${picked.length} photos` : 'Envoyer la photo';
      };
      $('#phs-file', root).addEventListener('change', (e) => {
        const files = [...e.target.files].filter((f) => /^image\//.test(f.type) || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name));
        e.target.value = '';
        if (picked.length + files.length > MAX_FILES) toast(`${MAX_FILES} photos au plus à la fois`);
        for (const f of files.slice(0, MAX_FILES - picked.length)) picked.push({ file: f, url: URL.createObjectURL(f) });
        done.textContent = '';
        paint();
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!picked.length) return;
        const by = form.by.value.trim(), caption = form.caption.value.trim();
        localStorage.setItem(NAME_KEY, by);
        go.disabled = true;
        let ok = 0, waiting = 0, failed = 0, lastErr = '';
        const queue = picked.slice();
        for (let i = 0; i < queue.length; i++) {
          go.textContent = `Envoi ${i + 1} sur ${queue.length}…`;
          try {
            const img = await shrink(queue[i].file);
            const r = await store.photoUpload(t.id, { image: img.data, w: img.w, h: img.h, by, caption });
            ok++; if (r.status === 'wait') waiting++;
            URL.revokeObjectURL(queue[i].url);
            picked = picked.filter((p) => p !== queue[i]);
          } catch (err) { failed++; lastErr = err.message; if (err.status === 429 || err.status === 409) break; }
        }
        go.disabled = false;
        form.caption.value = '';
        paint();
        done.textContent = ok ? `${plural(ok, 'photo envoyée', 'photos envoyées')} ! ${waiting ? 'Elles passent sur le grand écran dès qu’elles sont validées.' : 'Regarde le grand écran.'}` : '';
        if (failed) toast(`${plural(failed, 'photo non envoyée', 'photos non envoyées')} : ${lastErr}`, 'err', 6000);
        else if (ok) toast('Merci !', 'ok');
      });
    },
  };
}
