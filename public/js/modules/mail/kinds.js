// Mails automatiques : la liste des mails et les réglages, partagés par le serveur et l'administration.
export const MAIL_KINDS = {
  registered: { label: 'Confirmation d’inscription', when: 'À l’inscription, avec la formule expliquée et le lien de suivi' },
  offered: { label: 'Place libérée', when: 'Quand une place se libère pour une équipe en liste d’attente' },
  expired: { label: 'Place expirée', when: 'Quand une place bloquée n’a pas été payée à temps' },
  confirmed: { label: 'Paiement reçu', when: 'Quand une place bloquée est payée' },
  remind15: { label: 'Rappel J-15', when: '15 jours avant, avec la formule et le rappel du paiement si besoin' },
  remind7: { label: 'Rappel J-7', when: '7 jours avant' },
  remind2: { label: 'Rappel J-2', when: '2 jours avant : horaire, adresse, code PIN' },
  thanks: { label: 'Merci et album', when: 'Le lendemain : remerciements et lien vers l’album photo' },
};

export function mailSettings(t) {
  const s = t.modules?.mail || {};
  return { replyTo: '', extra: '', ...s, kinds: { ...Object.fromEntries(Object.keys(MAIL_KINDS).map((k) => [k, true])), ...(s.kinds || {}) } };
}
