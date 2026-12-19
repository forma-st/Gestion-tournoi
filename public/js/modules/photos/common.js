// Mur photo : réglages et liste partagés par l'écran public, le grand écran et l'administration.
export const photoSettings = (t) => ({ moderation: 'manual', tv: true, albumUrl: '', ...(t.modules?.photos || {}) });
/** Photos visibles du public, de la plus récente à la plus ancienne. */
export const shownPhotos = (t) => (Array.isArray(t.photos) ? t.photos : []).filter((p) => p && (p.status === 'ok' || p.status == null)).slice().reverse();
export const sharePath = (t) => `#/photos/${t.id}`;
/** Petite rotation stable par photo (effet polaroïd posé à la main). */
export const tilt = (id) => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) | 0; return ((Math.abs(h) % 9) - 4) * 0.8; };
