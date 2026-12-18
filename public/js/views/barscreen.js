// Module Buvette : l'écran déporté de la buvette (téléviseur, ordinateur ou tablette tourné vers le public).
// Il ne suit que la buvette et les animations : une vente ou un changement de prix le met à jour, un point
// marqué sur un terrain ne le redessine pas. La caisse reste sur la tablette du bénévole (#/caisse/…).
import { store } from '../store.js';
import { html, euros, clubMark } from '../ui.js';
import { qrSvg } from '../qr.js';
import { moduleOn } from '../modules/index.js';
import { overlayBar, tickOverlays } from './overlays.js';

const ORDER = ['Boissons', 'Snacks', 'Salé', 'Sucré', 'Autre'];
const COLORS = { Boissons: '#00A6D6', Snacks: '#F2545B', Sucré: '#8E6CEF', Salé: '#FF8C42', Autre: '#3BB273' };

export async function view(ctx) {
  const { t } = ctx;
  if (!moduleOn(t, 'buvette')) {
    return { title: `${t.name} · buvette`, bodyClass: 'tv', html: html`<div class="tvwrap"><div class="empty" style="margin:auto;font-size:3vh">La buvette n’est pas activée pour ce tournoi.</div></div>` };
  }
  const items = (t.buvette || []).filter((p) => p.name && p.active !== false);
  const cats = [...new Set(items.map((p) => p.category || 'Autre'))].sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99));
  const pc = t.pointsCards !== false;
  const packs = t.cardPacks?.length ? t.cardPacks : [{ price: 5, points: 6 }, { price: 10, points: 12 }, { price: 20, points: 25 }];
  const portal = `${store.baseUrl()}#/t/${t.id}`;
  const charity = moduleOn(t, 'cagnotte') && t.charity?.includeBuvette;
  return {
    title: `${t.name} · buvette`,
    bodyClass: 'tv barscreen',
    // la carte et ses prix (bar), les offres (promo) ; le nom du tournoi ou l'arrêt de la buvette (core)
    channels: ['bar', 'promo', 'core'],
    html: html`<div class="tvwrap">
      <header class="tvhead"><span class="tvmark">${clubMark(t)}</span><h1>La buvette</h1><span class="bs-sub">${t.name}</span><span class="clock" data-clock></span></header>
      ${overlayBar(t)}
      <main class="bs-main">
        <section class="bs-menu" aria-label="La carte">
          ${items.length ? cats.map((c) => html`<div class="bs-cat" style="--c:${COLORS[c] || COLORS.Autre}"><h2>${c}</h2>
            <ul>${items.filter((p) => (p.category || 'Autre') === c).map((p) => html`<li class="${p.soldOut ? 'out' : ''}"><span class="bs-name">${p.name}</span><span class="bs-dots" aria-hidden="true"></span>
              ${p.soldOut ? html`<span class="bs-out">Épuisé</span>` : html`<span class="bs-price num">${euros(p.price)}</span>${pc ? html`<span class="bs-pts num">${p.points ?? Math.ceil(+p.price || 0)} pts</span>` : ''}`}</li>`)}</ul></div>`)
          : html`<p class="bs-empty">La carte arrive bientôt.</p>`}
        </section>
        <aside class="bs-side">
          ${pc ? html`<div class="bs-card"><h2>Carte à points</h2><p>Payez en points, sans monnaie :</p><ul>${packs.map((p) => html`<li><b class="num">${euros(p.price)}</b> = <b class="num">${p.points} points</b></li>`)}</ul></div>` : ''}
          ${charity ? html`<div class="bs-card bs-charity"><h2>Solidaire</h2><p>Les bénéfices de la buvette vont au ${t.charity.label || 'profit de la cause'}.</p></div>` : ''}
          <div class="bs-qr"><div class="qr">${qrSvg(portal)}</div><p><b>Vos matchs et la carte</b><br>sur votre téléphone</p></div>
        </aside>
      </main>
    </div>`,
    mount(root) {
      const clock = () => { const el = root.querySelector('[data-clock]'); if (el) el.textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); };
      clock();
      const h = setInterval(clock, 10000);
      const stopOv = tickOverlays(root, () => ctx.repaint());
      const poll = store.mode === 'local' ? setInterval(() => ctx.rerender(), 5000) : null;
      root.addEventListener('dblclick', () => document.documentElement.requestFullscreen?.().catch(() => {}));
      this.cleanup = () => { clearInterval(h); clearInterval(poll); stopOv(); };
    },
  };
}
