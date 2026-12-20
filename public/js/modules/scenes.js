// Scènes que les modules ajoutent au panneau latéral du grand écran (le noyau garde les terrains et les scores).
// Chaque module actif fournit scenes(ctx) → [{ title, body, weight? }] depuis son propre fichier, chargé
// seulement s'il est activé. Un module qui plante est ignoré : le grand écran continue sans lui.
import { moduleOn } from './index.js';

const LOADERS = {
  photos: () => import('./photos/tv.js'),
  partners: () => import('./raffle/tv.js'),
  diffusion: () => import('./diffusion/tv.js'),
  fun: () => import('./fun/tv.js'),
};

export async function moduleScenes(ctx) {
  const out = [];
  for (const [id, load] of Object.entries(LOADERS)) {
    if (!moduleOn(ctx.t, id)) continue;
    try { out.push(...((await load()).scenes?.(ctx) || [])); } catch (e) { console.error(`Module ${id} : scène ignorée`, e); }
  }
  return out;
}

/**
 * Annonce plein écran posée par un module au-dessus de tout (tirage de la tombola).
 * Renvoie { html, mount(root, repaint) → arrêt } ou null.
 */
export async function moduleTakeover(ctx) {
  if (!moduleOn(ctx.t, 'partners') || !ctx.t.fun?.raffle?.live) return null;
  try {
    const m = await import('./raffle/tv.js');
    const h = m.takeover(ctx);
    return h ? { html: h, mount: m.mountTakeover } : null;
  } catch (e) { console.error('Tombola : annonce ignorée', e); return null; }
}
