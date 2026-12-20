// Diffusion, côté organisation : lien du direct, incrustation du score par terrain, mode d'emploi OBS.
import { store } from '../../store.js';
import { html } from '../../ui.js';
import { diffSettings, overlayPath, platform } from './common.js';

export function panel(ctx) {
  const { t } = ctx;
  const d = diffSettings(t);
  const raw = t.modules?.diffusion?.liveUrl || '';
  const base = store.baseUrl();
  return html`<div class="stack">
    <div><h2 style="margin:0">Diffusion en direct</h2><p class="hint" style="margin:.25rem 0 0">Filmez un terrain avec un téléphone ou une caméra, diffusez sur YouTube ou Facebook, et posez le score du match par-dessus l’image. La vidéo ne passe jamais par l’application : elle reste chez YouTube ou Facebook.</p></div>
    <div class="wizard">
      <div class="stack">
        <form class="card stack" data-nosubmit><h3 style="margin:0">Lien du direct</h3>
          <label class="f">Adresse du direct<input type="url" data-path="modules.diffusion.liveUrl" value="${raw}" placeholder="https://www.youtube.com/live/…" maxlength="300"></label>
          ${raw && !d.liveUrl ? html`<p class="small" style="margin:0;color:var(--loss)">Adresse non reconnue : elle doit commencer par https://</p>` : ''}
          <p class="hint" style="margin:0">${d.liveUrl ? `Le bouton « Regarder le direct${platform(d.liveUrl) ? ` sur ${platform(d.liveUrl)}` : ''} » apparaît dans le portail des joueurs, et un QR passe sur le grand écran.` : 'Une fois le direct programmé sur YouTube ou Facebook, collez son adresse ici : les spectateurs le retrouvent dans le portail et sur le grand écran.'}</p>
        </form>
        <section class="card stack" aria-labelledby="dif-ov-h"><h3 id="dif-ov-h" style="margin:0">Score en surimpression</h3>
          <p style="margin:0">Une adresse par terrain. Le bandeau montre le match en cours, le résultat pendant 90 secondes, puis le match suivant.</p>
          <ul class="stack" style="list-style:none;margin:0;padding:0;gap:.5rem">${t.courts.map((c) => {
            const url = `${base}${overlayPath(t, c.id)}`;
            return html`<li class="card flat stack" style="gap:.4rem"><div class="row between"><b>${c.name}</b><span class="row" style="gap:.3rem"><button class="btn ghost sm" data-act="copy" data-text="${url}">Copier l’adresse</button><a class="btn ghost sm" href="${overlayPath(t, c.id)}" target="_blank" rel="noopener">Aperçu</a></span></div><code class="small" style="word-break:break-all">${url}</code></li>`;
          })}</ul>
          <p class="hint" style="margin:0">Ajoutez <code>&amp;pos=haut</code> à l’adresse pour placer le bandeau en haut de l’image.</p>
        </section>
      </div>
      <aside class="stack">
        <div class="card stack"><h3 style="margin:0">Avec OBS Studio (gratuit)</h3>
          <ol class="small" style="margin:0;padding-left:1.2rem;display:grid;gap:.35rem">
            <li>Ajoutez votre caméra ou votre téléphone comme source vidéo.</li>
            <li>Sources, « + », <b>Navigateur</b> : collez l’adresse du terrain, largeur 1920, hauteur 1080.</li>
            <li>Placez cette source au-dessus de la vidéo : le fond est transparent, seul le score apparaît.</li>
            <li>Paramètres, Stream : choisissez YouTube ou Facebook et lancez le direct.</li>
          </ol>
          <p class="hint" style="margin:0">L’ordinateur d’OBS doit être connecté à internet (ou au même réseau que l’application si elle tourne au gymnase).</p>
        </div>
        <div class="card stack"><h3 style="margin:0">Avec un téléphone seul</h3>
          <p class="small" style="margin:0">Les applications YouTube et Facebook ne savent pas ajouter une page web par-dessus l’image. Pour le score à l’écran, passez par un ordinateur avec OBS, ou par une application de direct qui accepte une « source web » (Streamlabs, Prism Live).</p>
        </div>
      </aside>
    </div>
  </div>`;
}
