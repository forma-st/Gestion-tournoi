// Registre des modules optionnels. Le noyau (moteur du tournoi, feuilles de match, grand écran des terrains)
// ne dépend d'aucun module : chaque module s'active pour un tournoi, et un module éteint ne charge rien.
// Ce fichier reste petit et sans dépendance : il est lu par l'administration, le grand écran et le portail.
//
// Champs d'un module :
//   id, label, group, desc     présentation dans l'onglet Modules
//   ready                      false : prévu, pas encore disponible (affiché « Bientôt »)
//   needs                      service extérieur à configurer avant de l'utiliser (texte)
//   requires                   autres modules nécessaires
//   tabs                       onglets d'administration qu'il ajoute
//   screens(t)                 écrans qu'il propose (lien, titre, à quoi il sert)
//   get(t) / set(d, on)        quand l'état est déjà rangé ailleurs dans le tournoi (cagnotte)
//   defaultOn(t)               état par défaut d'un tournoi qui n'a jamais réglé ce module
//   channel                    canal de données (voir server.js, CHANNELS)

export const MODULES = [
  {
    id: 'buvette', label: 'Buvette', group: 'Soirée', ready: true, tabs: ['buvette'], channel: 'bar',
    desc: 'Caisse sur tablette ou ordinateur, carte et prix, cartes à points, stock.',
    defaultOn: () => true,
    screens: (t) => [
      { href: `#/caisse/${t.id}`, label: 'Caisse', hint: 'Tablette ou ordinateur du bénévole (code buvette)' },
      { href: `#/ecran-buvette/${t.id}`, label: 'Écran de la buvette', hint: 'Deuxième écran tourné vers le public : la carte, les prix, les offres' },
    ],
  },
  {
    id: 'animbar', label: 'Buvette animée', group: 'Soirée', ready: true, requires: ['buvette'], channel: 'promo',
    desc: 'Happy hour et ventes flash lancées depuis la caisse en un geste : la remise s’applique toute seule et un compte à rebours s’affiche sur le grand écran et l’écran de la buvette. À venir : happy hour automatique pendant les temps creux, tournée offerte, « le perdant paie sa tournée », précommande.',
    defaultOn: () => false,
  },
  {
    id: 'cagnotte', label: 'Cagnotte solidaire', group: 'Soirée', ready: true, tabs: ['cagnotte'],
    desc: 'Dons, objectif et paliers, points marqués transformés en euros, QR pour donner.',
    get: (t) => !!t.charity?.enabled,
    set: (d, on) => { d.charity ??= {}; d.charity.enabled = on; },
    screens: (t) => [{ href: `#/don/${t.id}`, label: 'Page de don', hint: 'Ouverte par le QR de la cagnotte' }],
  },
  {
    id: 'photos', label: 'Mur photo', group: 'Ambiance', ready: true, tabs: ['photos'], channel: 'photos',
    needs: 'En ligne : un stockage Vercel Blob public relié au projet. Sur l’ordinateur du gymnase : rien, les photos restent sur l’ordinateur.',
    desc: 'QR « Partage ta photo » : les spectateurs envoient leurs photos depuis leur téléphone, vous les validez (ou validation automatique), elles passent en polaroïds sur le grand écran. Album exporté en ZIP pour le site du club.',
    defaultOn: () => false,
    screens: (t) => [
      { href: `#/photos/${t.id}`, label: 'Partage ta photo', hint: 'Page ouverte par le QR : envoi des photos et dernières photos' },
      { href: `#/admin/${t.id}/photos`, label: 'Validation et album', hint: 'Valider, retirer, exporter l’album' },
    ],
  },
  {
    id: 'fun', label: 'Animations', group: 'Ambiance', ready: true, tabs: ['animations'], channel: 'fun',
    desc: 'Mur des supporters (messages relus ou affichés tout de suite, sur le grand écran) et pronostic « Qui va gagner le tournoi ? » (un vote par téléphone, résultats en barres sur le grand écran, verdict avec le podium). Depuis l’onglet Ambiance du portail. À venir : applaudimètre, quiz entre les rotations, présentation des équipes façon stade, musiques d’entrée, récompenses spéciales.',
    defaultOn: () => false,
    screens: (t) => [
      { href: `#/t/${t.id}/ambiance`, label: 'Ambiance', hint: 'Portail des spectateurs : écrire sur le mur, pronostiquer' },
      { href: `#/admin/${t.id}/animations`, label: 'Relecture des messages', hint: 'Afficher, masquer, supprimer' },
    ],
  },
  {
    id: 'soiree', label: 'Ma soirée', group: 'Joueurs', ready: true,
    desc: 'Un onglet « Ma soirée » dans le portail de chaque équipe (ou de chaque joueur en mêlée) : bilan victoires et défaites, rang, points marqués et encaissés, prochain match, badges gagnés en route (Remontada, Le mur, Attaque de feu…), historique des matchs, photos de l’équipe, bouton « Partager ma soirée ». À venir : bourse aux coéquipiers.',
    defaultOn: () => false,
    screens: (t) => [{ href: `#/t/${t.id}/soiree`, label: 'Ma soirée', hint: 'Dans le portail, après « Je suis une équipe »' }],
  },
  {
    id: 'notif', label: 'Notifications', group: 'Joueurs', ready: true,
    needs: 'Android et ordinateur : rien à faire. iPhone : l’application doit être ajoutée à l’écran d’accueil (le portail l’explique).',
    desc: '« Préparez-vous : vous jouez juste après sur le terrain 2 » quand le match d’avant commence, puis « C’est à vous ! » quand il se termine. Envoyé par le serveur, même téléphone en veille. Le joueur l’active dans le portail (« Me prévenir »).',
    defaultOn: () => false,
  },
  {
    id: 'signup', label: 'Inscriptions avancées', group: 'Avant le tournoi', ready: true, tabs: [],
    needs: 'Paiement marqué automatiquement : à venir avec HelloAsso. En attendant, vous cochez « payé » dans l’onglet Équipes.',
    desc: 'Place bloquée 48 h en attendant le paiement, puis libérée automatiquement ; liste d’attente avec rang et priorités, la place libérée est proposée au suivant ; page de suivi pour chaque équipe (statut, rang, désistement) ; formule du tournoi expliquée à l’inscription.',
    defaultOn: () => false,
  },
  {
    id: 'mail', label: 'Mails automatiques', group: 'Avant le tournoi', ready: true, tabs: ['mails'],
    needs: 'Un service d’envoi : Resend ou Brevo (gratuits pour un club), avec l’adresse du club comme expéditeur. Voir l’onglet Mails.',
    desc: 'Confirmation avec la formule expliquée, place libérée, place expirée, paiement reçu, rappels à J-15, J-7 et J-2, merci et album le lendemain. Chaque mail s’active à part, avec aperçu et envoi d’essai.',
    defaultOn: () => false,
  },
  {
    id: 'partners', label: 'Partenaires et tombola', group: 'Financement', ready: true, tabs: ['tombola'], channel: 'fun',
    desc: 'Tombola : tickets vendus à la table de marque (prix au ticket ou par lot), lots offerts par les partenaires, tirage au sort en direct sur le grand écran avec les numéros qui roulent, gagnants dans le portail, bilan des ventes. Les logos des partenaires passent en grand sur le grand écran.',
    defaultOn: () => false,
    screens: (t) => [
      { href: `#/admin/${t.id}/tombola`, label: 'Tombola', hint: 'Vente des tickets et tirage (ordinateur de la table de marque)' },
      { href: `#/t/${t.id}/infos`, label: 'Lots et gagnants', hint: 'Dans le portail des joueurs : « Vérifier mon ticket »' },
    ],
  },
  {
    id: 'diffusion', label: 'Diffusion en direct', group: 'Ambiance', ready: true, tabs: ['diffusion'],
    desc: 'Lien du direct YouTube ou Facebook dans le portail et en QR sur le grand écran ; score du terrain filmé en surimpression sur la vidéo (OBS). À venir : commentaires automatiques, diaporama de fin de soirée.',
    defaultOn: () => false,
    screens: (t) => t.courts.map((c) => ({ href: `#/incrustation/${t.id}?terrain=${c.id}`, label: `Score en surimpression · ${c.name}`, hint: 'Source « Navigateur » d’OBS, 1920 × 1080, fond transparent' })),
  },
];

const BY_ID = Object.fromEntries(MODULES.map((m) => [m.id, m]));
export const moduleDef = (id) => BY_ID[id];

/** Le module est-il actif pour ce tournoi ? Un module « Bientôt » est toujours éteint. */
export function moduleOn(t, id) {
  const m = BY_ID[id];
  if (!m || !m.ready || !t) return false;
  if ((m.requires || []).some((r) => !moduleOn(t, r))) return false;
  if (m.get) return m.get(t);
  const s = t.modules?.[id];
  if (typeof s?.on === 'boolean') return s.on;
  return !!m.defaultOn?.(t);
}

/** Allume ou éteint un module dans un brouillon de tournoi (à appeler dans store.mutate). */
export function setModule(d, id, on) {
  const m = BY_ID[id];
  if (!m || !m.ready) return;
  if (m.set) return m.set(d, !!on);
  d.modules ??= {};
  d.modules[id] = { ...(d.modules[id] || {}), on: !!on };
}

/** Onglets d'administration masqués parce que leur module est éteint. */
export function hiddenTabs(t) {
  return new Set(MODULES.filter((m) => m.tabs && !moduleOn(t, m.id)).flatMap((m) => m.tabs));
}
