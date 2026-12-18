// QR codes en SVG, calculés sur l'appareil (aucun service extérieur, marche hors ligne).
// Module à part : seuls les écrans qui affichent un QR (grand écran, admin, impressions, buvette) le chargent.
import qrcode from '../vendor/qrcode.mjs';
import { raw } from './ui.js';

export function qrSvg(text, { margin = 2, dark = '#1B1D3A' } = {}) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount(), s = n + margin * 2;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + margin} ${r + margin}h1v1h-1z`;
  return raw(`<svg viewBox="0 0 ${s} ${s}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${s}" height="${s}" fill="#fff"/><path d="${d}" fill="${dark}"/></svg>`);
}

