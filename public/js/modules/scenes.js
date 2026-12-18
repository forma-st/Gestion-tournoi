// Scènes que les modules ajoutent au panneau latéral du grand écran (le noyau garde les terrains et les scores).
// Chaque module actif fournit scenes(ctx) → [{ title, body, weight? }] depuis son propre fichier, chargé
// seulement s'il est activé. Un module qui plante est ignoré : le grand écran continue sans lui.
import { moduleOn } from './index.js';

const LOADERS = {
  // photos: () => import('./photos/tv.js'),   ← exemple : le mur photo, à venir
};

export async function moduleScenes(ctx) {
  const out = [];
  for (const [id, load] of Object.entries(LOADERS)) {
    if (!moduleOn(ctx.t, id)) continue;
    try { out.push(...((await load()).scenes?.(ctx) || [])); } catch (e) { console.error(`Module ${id} : scène ignorée`, e); }
  }
  return out;
}
