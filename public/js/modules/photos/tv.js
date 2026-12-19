// Mur photo sur le grand écran : une scène du panneau latéral, en polaroïds.
// Chargé seulement si le module est activé ; aucune requête réseau (les photos validées arrivent avec le tournoi).
import { html } from '../../ui.js';
import { qrSvg } from '../../qr.js';
import { store } from '../../store.js';
import { photoSettings, shownPhotos, sharePath, tilt } from './common.js';

export function scenes(ctx) {
  const { t } = ctx;
  if (photoSettings(t).tv === false) return [];
  const all = shownPhotos(t);
  const url = `${store.baseUrl()}${sharePath(t)}`;
  const invite = html`<div class="phtv-cta"><div class="phtv-qr">${qrSvg(url)}</div><div><b>Partagez vos photos</b><span>Scannez : elles s’affichent ici${photoSettings(t).moderation === 'auto' ? '' : ' après validation'}</span></div></div>`;
  if (!all.length) {
    return [{ title: 'Mur photo', body: html`<div class="phtv phtv-empty"><div class="phtv-frame" aria-hidden="true"><span></span></div><p>Le mur est vide : à vous de le remplir !</p>${invite}</div>` }];
  }
  // à chaque passage, la photo la plus récente en grand, puis trois autres prises au fil de l'album
  const turn = Math.floor(Date.now() / 12000);
  const rest = all.slice(1);
  const pick = rest.length <= 3 ? rest : [0, 1, 2].map((i) => rest[(turn * 3 + i) % rest.length]);
  const card = (p, big) => html`<figure class="phtv-pol ${big ? 'big' : ''}" style="--r:${tilt(p.id)}deg"><img src="${p.url}" alt="${p.caption || 'Photo du tournoi'}" loading="lazy" decoding="async"><figcaption>${p.caption || p.by || ''}</figcaption></figure>`;
  return [{
    title: `Mur photo · ${all.length} photo${all.length > 1 ? 's' : ''}`,
    body: html`<div class="phtv"><div class="phtv-wall n${pick.length}">${card(all[0], true)}${pick.map((p) => card(p, false))}</div>${invite}</div>`,
  }];
}
