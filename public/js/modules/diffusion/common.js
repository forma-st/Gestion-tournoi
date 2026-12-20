// Diffusion : réglages partagés (lien du direct, adresse de l'incrustation du score).
export function diffSettings(t) {
  const d = t?.modules?.diffusion || {};
  return { liveUrl: okLiveUrl(d.liveUrl) ? d.liveUrl : '', court: d.court || '' };
}

/** Lien de direct accepté : une adresse https (YouTube, Facebook, Twitch…). */
export const okLiveUrl = (u) => typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u) && u.length <= 300;

export const overlayPath = (t, courtId) => `#/incrustation/${t.id}${courtId ? `?terrain=${encodeURIComponent(courtId)}` : ''}`;

/** Nom court de la plateforme, pour le bouton « Regarder le direct ». */
export function platform(u) {
  if (/youtu\.?be/.test(u)) return 'YouTube';
  if (/facebook\.com|fb\.watch/.test(u)) return 'Facebook';
  if (/twitch\.tv/.test(u)) return 'Twitch';
  if (/instagram\.com/.test(u)) return 'Instagram';
  return '';
}
