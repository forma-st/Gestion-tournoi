// Graphiques et chiffres clés, sans dépendance : du SVG et du HTML rendus par les mêmes gabarits que le reste.
// Un seul effet : à la première apparition d'un écran (ou d'un panneau du grand écran), les nombres défilent
// jusqu'à leur valeur et les barres se remplissent. Jamais à chaque rafraîchissement, jamais si l'appareil
// demande moins d'animations.
import { html, esc, euros } from './ui.js';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const pct = (v, max) => (max > 0 ? Math.round(clamp(v / max) * 1000) / 10 : 0);

/**
 * Chiffre clé : valeur (qui défile), libellé, et un visuel qui porte une information (jauge ou tendance).
 * opts: { key, value, fmt: 'int'|'eur', of, label, meter: [v, max], spark: number[], tone, href }
 */
export function stat({ key, value, fmt = 'int', of, label, meter, spark: sp, tone = '', href, sub }) {
  const shown = fmt === 'eur' ? eur(value) : String(Math.round(value));
  const inner = html`<div class="st-v"><span class="num" data-count="${key}" data-to="${value}" data-fmt="${fmt}">${shown}</span>${of != null ? html`<span class="st-of">/${of}</span>` : ''}</div>
    <div class="st-l">${label}</div>
    ${meter ? meterBar(meter[0], meter[1], { tone }) : ''}
    ${sp && sp.length > 1 ? spark(sp) : ''}
    ${sub ? html`<div class="st-sub">${sub}</div>` : ''}`;
  return href ? html`<a class="st ${tone}" href="${href}">${inner}</a>` : html`<div class="st ${tone}">${inner}</div>`;
}
export const stats = (items) => html`<div class="sts">${items.filter(Boolean)}</div>`;

/** Jauge horizontale, avec repères facultatifs (paliers de la cagnotte). */
export function meterBar(v, max, { tone = '', marks = [], big = false, label } = {}) {
  return html`<div class="mtr ${tone} ${big ? 'big' : ''}" role="meter" aria-valuemin="0" aria-valuemax="${max || 0}" aria-valuenow="${v || 0}" ${label ? html`aria-label="${label}"` : ''}>
    <i class="grow" style="--w:${pct(v, max)}%"></i>${marks.map((m) => html`<b class="mk ${v >= m.at ? 'on' : ''}" style="left:${pct(m.at, max)}%" title="${m.label || ''}"></b>`)}</div>`;
}

/** Petite courbe de tendance (valeurs cumulées par exemple). */
export function spark(values, { w = 120, h = 28 } = {}) {
  const max = Math.max(...values, 1), n = values.length;
  const pts = values.map((v, i) => `${((i / (n - 1)) * w).toFixed(1)},${(h - 2 - (v / max) * (h - 4)).toFixed(1)}`).join(' ');
  return html`<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}"/></svg>`;
}

/**
 * Suivi des rotations, façon tableau de marque : un bloc par rotation.
 * items: [{ state: 'done'|'live'|'todo'|'final', label, title }]
 */
export function tracker(items, { label = 'Rotations' } = {}) {
  const done = items.filter((x) => x.state === 'done').length;
  return html`<div class="trk" role="img" aria-label="${label} : ${done} sur ${items.length} terminées">${items.map((x, i) => html`<span class="trk-b ${x.state}" style="--i:${i}" title="${x.title || ''}"><small>${x.label}</small></span>`)}</div>`;
}

/** Liste en barres (meilleures ventes, classement…). rows: [{ label, value, display, sub, hl }] */
export function barList(rows, { max, cls = '' } = {}) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  return html`<ol class="bl ${cls}">${rows.map((r, i) => html`<li class="${r.hl ? 'hl' : ''}" style="--i:${i}"><span class="bl-bar grow" style="--w:${pct(r.value, top)}%"></span><span class="bl-l">${r.label}${r.sub ? html` <small>${r.sub}</small>` : ''}</span><b class="bl-v num">${r.display ?? r.value}</b></li>`)}</ol>`;
}

/** Anneau de répartition, avec légende lisible (le pourcentage est écrit, pas seulement en couleur). */
export function donut(segs, { center = '', centerSub = '', size = 132 } = {}) {
  const parts = segs.filter((s) => s.value > 0);
  const total = parts.reduce((a, s) => a + s.value, 0);
  const r = 15.9155, c = 100; // circonférence 100 : les longueurs sont des pourcentages
  let off = 25;
  const arcs = parts.map((s) => { const len = (s.value / total) * c; const a = html`<circle r="${r}" cx="21" cy="21" fill="none" stroke="${s.color}" stroke-width="5.5" stroke-dasharray="${len.toFixed(2)} ${(c - len).toFixed(2)}" stroke-dashoffset="${off.toFixed(2)}"/>`; off -= len; return a; });
  return html`<div class="dn"><svg viewBox="0 0 42 42" width="${size}" height="${size}" aria-hidden="true"><circle r="${r}" cx="21" cy="21" fill="none" stroke="var(--soft)" stroke-width="5.5"/>${total ? arcs : ''}</svg>
    ${center ? html`<div class="dn-c" style="width:${size}px;height:${size}px"><b class="num">${center}</b>${centerSub ? html`<small>${centerSub}</small>` : ''}</div>` : ''}
    <ul class="dn-l">${segs.map((s) => html`<li><i style="background:${s.color}"></i><span>${s.label}</span><b class="num">${s.display ?? s.value}</b><small>${total && s.value > 0 ? `${Math.round((100 * s.value) / total)} %` : '—'}</small></li>`)}</ul></div>`;
}

/**
 * Courbe d'aire sur l'axe du temps (ventes par demi-heure).
 * points: [{ x: label, v: number }] ; la valeur la plus haute est mise en avant.
 */
export function areaChart(points, { h = 150, fmt = (v) => v, label = '' } = {}) {
  const n = points.length;
  if (n < 2) return html`<p class="muted" style="margin:0">Le graphique apparaît après les premières ventes.</p>`;
  const W = 600, top = 14, bottom = h - 22;
  const max = Math.max(1, ...points.map((p) => p.v));
  const X = (i) => (i / (n - 1)) * W, Y = (v) => bottom - (v / max) * (bottom - top);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(p.v).toFixed(1)}`).join(' ');
  const area = `${line} L${W} ${bottom} L0 ${bottom} Z`;
  const peak = points.reduce((b, p, i) => (p.v > points[b].v ? i : b), 0);
  const every = Math.max(1, Math.ceil(n / 7));
  return html`<figure class="ac" aria-label="${label}"><svg viewBox="0 0 ${W} ${h}" preserveAspectRatio="none" role="img" aria-label="${label}">
      <line x1="0" x2="${W}" y1="${bottom}" y2="${bottom}" class="ac-axis"/>
      <line x1="0" x2="${W}" y1="${top}" y2="${top}" class="ac-grid"/>
      <path d="${area}" class="ac-area"/><path d="${line}" class="ac-line"/>
      <circle cx="${X(peak)}" cy="${Y(points[peak].v)}" r="5" class="ac-peak"/>
    </svg>
    <div class="ac-x">${points.map((p, i) => (i % every === 0 || i === n - 1 ? html`<span class="${(i / every) % 2 && i !== n - 1 ? 'alt' : ''}" style="left:${(X(i) / W) * 100}%">${p.x}</span>` : ''))}</div>
    <figcaption class="ac-cap"><span>Pic : <b>${fmt(points[peak].v)}</b> à ${points[peak].x}</span><span class="muted">max ${fmt(max)}</span></figcaption></figure>`;
}

/** Ventes regroupées par tranche de 30 minutes, de la première à la dernière. */
export function salesByHalfHour(sales) {
  const ok = sales.filter((s) => !s.cancelled && s.at && s.method !== 'points' && s.method !== 'free');
  if (!ok.length) return [];
  const slot = (s) => { const d = new Date(s.at); return Math.floor(d.getTime() / 1800000); };
  const slots = ok.map(slot);
  const a = Math.min(...slots), b = Math.max(...slots);
  if (b - a > 96) return []; // plus de 2 jours : pas de sens
  const out = [];
  for (let k = a; k <= b; k++) {
    const d = new Date(k * 1800000);
    out.push({ x: `${String(d.getHours()).padStart(2, '0')}h${String(d.getMinutes()).padStart(2, '0')}`, v: 0 });
  }
  for (const s of ok) out[slot(s) - a].v += +s.total || 0;
  if (out.length === 1) out.unshift({ x: '', v: 0 });
  return out;
}

export const eur = euros;

// ------------------------------------------------------------------ l'effet d'apparition
const seen = new Set();
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/**
 * À appeler dans mount() : anime les nombres [data-count] et les barres .grow de la racine, une seule fois
 * par clé (scope) et par chargement de page. Les rafraîchissements suivants affichent directement la valeur.
 */
export function reveal(root, scope) {
  if (!root) return;
  const first = !seen.has(scope);
  seen.add(scope);
  if (!first || calm()) { root.classList.add('revealed'); return; }
  root.classList.add('revealing');
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('revealed')));
  const els = [...root.querySelectorAll('[data-count]')];
  const t0 = performance.now(), dur = 900;
  const tick = (now) => {
    const k = clamp((now - t0) / dur);
    const e = 1 - Math.pow(1 - k, 3);
    for (const el of els) {
      const to = +el.dataset.to || 0;
      el.textContent = el.dataset.fmt === 'eur' ? eur(k < 1 ? Math.round(to * e) : to) : String(Math.round(to * e));
    }
    if (k < 1) requestAnimationFrame(tick);
  };
  if (els.length) requestAnimationFrame(tick);
}
export { esc };
