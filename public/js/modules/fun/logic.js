// Animations : mur des supporters (messages validés puis affichés sur le grand écran) et pronostics
// (« Qui va gagner le tournoi ? », un vote par téléphone). Sans dépendance : lu aussi par le serveur.
//
// Données (canal « fun ») :
//   t.fun.wall = [{ id, name, text, team, at, status: 'wait' | 'ok' }]
//   t.fun.poll = { votes: { [empreinte du téléphone]: teamId }, closed }   (la vue publique ne garde que les totaux)
// Réglages : t.modules.fun = { moderation: 'manual' | 'auto', wall, poll }

export const WALL_MAX = 300, WALL_WAIT_MAX = 60, WALL_PUBLIC = 40, TEXT_MAX = 140, NAME_MAX = 30;

export const funSettings = (t) => ({ moderation: 'manual', wall: true, poll: true, ...(t?.modules?.fun || {}) });

export const wallOf = (t) => (Array.isArray(t?.fun?.wall) ? t.fun.wall.filter(Boolean) : []);
export const shownWall = (t) => wallOf(t).filter((m) => m.status === 'ok');

/** Le pronostic a-t-il un sens ? (en mêlée, les équipes changent à chaque rotation) */
export const pollPossible = (t) => t?.format?.type !== 'melee' && (t?.teams || []).filter((x) => x?.status === 'confirmed').length >= 2;

/** Totaux par équipe, du plus voté au moins voté (données complètes ou publiques). */
export function pollCounts(t) {
  const p = t?.fun?.poll || {};
  const counts = {};
  if (p.votes && typeof p.votes === 'object') for (const v of Object.values(p.votes)) counts[v] = (counts[v] || 0) + 1;
  else if (p.counts && typeof p.counts === 'object') Object.assign(counts, p.counts);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const rows = Object.entries(counts).filter(([id]) => (t.teams || []).some((x) => x.id === id)).map(([team, n]) => ({ team, n, pct: total ? Math.round((n / total) * 100) : 0 })).sort((a, b) => b.n - a.n);
  return { total, rows, closed: !!p.closed };
}

/** Texte saisi par le public : une ligne, sans liens ni balises (le rendu échappe déjà tout). */
export function cleanText(s, max) {
  return String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
export const hasLink = (s) => /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|fr|net|org|io|ly)\b)/i.test(s);

/** Vue publique : messages validés (les plus récents) et totaux du pronostic, sans les empreintes. */
export function publicFunParts(t) {
  const out = {};
  if (Array.isArray(t?.fun?.wall)) out.wall = shownWall(t).slice(-WALL_PUBLIC).map((m) => ({ id: m.id, name: m.name, text: m.text, team: m.team, at: m.at, status: 'ok' }));
  if (t?.fun?.poll) { const c = pollCounts(t); out.poll = { counts: Object.fromEntries(c.rows.map((r) => [r.team, r.n])), closed: c.closed }; }
  return out;
}

/** Identifiant de ce téléphone pour le pronostic (aléatoire, gardé dans le navigateur). */
export function deviceId() {
  try {
    let v = localStorage.getItem('rot:dev');
    if (!v) { v = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('rot:dev', v); }
    return v;
  } catch { return ''; }
}
