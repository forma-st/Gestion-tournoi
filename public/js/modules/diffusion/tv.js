// Diffusion sur le grand écran : une scène « En direct » avec le QR du direct, pour la famille restée à la maison.
import { html } from '../../ui.js';
import { qrSvg } from '../../qr.js';
import { diffSettings, platform } from './common.js';

export function scenes(ctx) {
  const { liveUrl } = diffSettings(ctx.t);
  if (!liveUrl) return [];
  const p = platform(liveUrl);
  return [{
    title: 'En direct',
    body: html`<div class="diftv"><span class="diftv-dot" aria-hidden="true"></span><p class="diftv-big">Le tournoi est filmé${p ? ` sur ${p}` : ''}</p>
      <div class="diftv-qr">${qrSvg(liveUrl)}</div><p class="diftv-sub">Scannez pour partager le direct avec ceux qui ne sont pas là</p></div>`,
  }];
}
