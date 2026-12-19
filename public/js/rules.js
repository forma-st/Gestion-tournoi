// Règles du tournoi rédigées automatiquement à partir des réglages, et mode d'emploi de l'application.
import { SPORTS, RANKING_RULES, scoringFor, scheduleStats, bestExtra, swissRounds } from './engine.js';
import { meleePlan } from './formats/melee.js';
import { filRougeOn } from './money.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
const eur = (n) => (+n || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: +n % 1 ? 2 : 0 });

function formatText(t) {
  const f = t.format || {};
  const n = t.teams.filter((x) => x.status === 'confirmed').length;
  const sports = [...new Set(t.courts.filter((c) => c.active !== false).map((c) => c.sport))];
  const multi = sports.length > 1;
  switch (f.type) {
    case 'roundrobin': {
      const legs = f.legs || 1;
      let s = legs === 1 ? 'Chaque équipe rencontre toutes les autres une fois' : `Chaque équipe rencontre toutes les autres ${legs} fois`;
      if (multi) s += legs === 1 ? ', les sports étant répartis équitablement : chacun joue autant de fois chaque sport.' : `, à chaque fois dans un sport différent.`;
      else s += '.';
      if (f.finalsTop >= 2) s += f.finalsTop === 2 ? ' Les 2 premiers du classement jouent la finale.' : ` Les ${f.finalsTop} premiers jouent ${f.finalsTop === 4 ? 'les demi-finales' : 'les quarts de finale'}, puis la finale${f.thirdPlace ? ' et la petite finale' : ''}.`;
      return s;
    }
    case 'melee': {
      const p = meleePlan(t);
      return `Mêlée : à chaque rotation, de nouvelles équipes${p.ok ? ` de ${p.size}` : ''} sont tirées au sort, équilibrées en niveau${f.mixed !== false ? ' et en mixité' : ''}, en évitant de rejouer avec les mêmes coéquipiers. Chaque joueur marque les points de son équipe : le classement est individuel, à la moyenne par match joué.`;
    }
    case 'swiss': {
      const R = swissRounds(f, n || 8);
      let s = `Ronde suisse en ${R} rondes : à chaque ronde, vous affrontez une équipe qui a à peu près autant de points que vous, jamais deux fois la même. Les affiches d’une ronde sont connues dès que la précédente est terminée.`;
      if (n % 2) s += ' À chaque ronde, une équipe se repose et marque les points d’une victoire.';
      if (f.finalsTop >= 2) s += f.finalsTop === 2 ? ' Les 2 premiers jouent la finale.' : ` Les ${f.finalsTop} premiers jouent ${f.finalsTop === 4 ? 'les demi-finales' : 'les quarts de finale'}, puis la finale${f.thirdPlace ? ' et la petite finale' : ''}.`;
      return s;
    }
    case 'pools':
      return `${plural(f.pools || 2, 'poule')}${n ? ` de ${Math.floor(n / (f.pools || 2))} à ${Math.ceil(n / (f.pools || 2))} équipes` : ''}. ${(+f.qualifiers || 2) === 1 ? 'Le premier de chaque poule est qualifié' : `Les ${f.qualifiers || 2} premiers de chaque poule sont qualifiés`}${(() => { const q = +f.qualifiers || 2, ex = bestExtra(f, f.pools || 2, q); return ex ? `, avec ${ex === 1 ? `le meilleur ${q + 1}e` : `les ${ex} meilleurs ${q + 1}es`} toutes poules confondues,` : ''; })()} pour ${f.finals === 'double' ? 'un tableau final en double élimination (on peut perdre une fois)' : 'le tableau final'}${+f.tiers === 3 ? ' ; les suivants jouent la consolante, les derniers la super-consolante' : (+f.tiers || (f.consolation ? 2 : 1)) === 2 ? ' ; les autres jouent la consolante' : ''}.`;
    case 'levels':
      return `Brassage en poules de ${f.poolSize || 3}, puis poules de niveau (les équipes de niveau proche se retrouvent ensemble)${f.placement !== false ? ', puis matchs de classement : chaque équipe repart avec sa place, de la première à la dernière' : ''}.`;
    case 'double':
      return 'Double élimination : une équipe qui perd passe dans le tableau de repêchage ; il faut perdre deux fois pour être éliminé. Grande finale entre les vainqueurs des deux tableaux.';
    default:
      return `Élimination directe : le perdant est éliminé${f.thirdPlace ? ', avec une petite finale pour la 3e place' : ''}.`;
  }
}

/** Règle de score en quelques mots, pour les tuiles et les bandeaux : « 1 set de 11 pts · 2 pts d’écart », « 8 min · nul possible ». */
export function ruleShort(sc, { bracket = false } = {}) {
  if (!sc) return '';
  if (sc.mode === 'time') return `${sc.durationMin} min${bracket ? ' · un vainqueur' : sc.allowDraw !== false ? ' · nul possible' : ''}`;
  const sets = sc.setsToWin > 1 ? `${sc.setsToWin} sets gagnants de ${sc.pointsPerSet} pts${sc.tiebreakPoints ? ` (décisif ${sc.tiebreakPoints})` : ''}` : `1 set de ${sc.pointsPerSet} pts`;
  return `${sets}${sc.winBy2 !== false ? ' · 2 pts d’écart' : ''}${sc.cap ? ` · plafond ${sc.cap}` : ''}`;
}

function scoreText(t, sc) {
  if (sc.mode === 'time') return `${sc.durationMin} minutes, le plus de points (ou de buts) l’emporte${sc.allowDraw !== false ? ' ; match nul possible en championnat' : ''}`;
  const sets = sc.setsToWin > 1 ? `${sc.setsToWin} sets gagnants de ${sc.pointsPerSet} points${sc.tiebreakPoints ? `, set décisif à ${sc.tiebreakPoints}` : ''}` : `1 set de ${sc.pointsPerSet} points`;
  return `${sets}${sc.winBy2 !== false ? ', 2 points d’écart' : ''}${sc.cap ? `, plafond à ${sc.cap}` : ''}${sc.durationMin ? ` (ou ${sc.durationMin} minutes)` : ''}`;
}

/** Règles du tournoi : liste de {icon, title, text}. */
export function tournamentRules(t) {
  const out = [];
  const courts = t.courts.filter((c) => c.active !== false);
  out.push({ icon: '🏆', title: 'Le format', text: formatText(t) });
  // Règles de jeu : une ligne par sport si elles diffèrent
  // Une ligne par règle de jeu ; les sports qui partagent la même règle sont regroupés
  const groups = new Map();
  for (const c of courts) {
    const txt = scoreText(t, scoringFor(t, { courtId: c.id, phase: 'pool' }));
    const sp = SPORTS[c.sport]?.label || c.sport;
    if (!groups.has(txt)) groups.set(txt, []);
    if (!groups.get(txt).includes(sp)) groups.get(txt).push(sp);
  }
  const lines = [...groups].map(([txt, sp]) => (groups.size > 1 ? `${sp.join(', ')} : ${txt}` : txt));
  const allSports = [...new Set(courts.map((c) => SPORTS[c.sport]?.label || c.sport))];
  const intro = groups.size === 1 && allSports.length > 1 ? `${allSports.join(', ')} : ` : '';
  out.push({ icon: '⏱️', title: 'Les matchs', text: `${intro}${lines.join(' · ')}.` });
  const st = t.matches.length ? scheduleStats(t) : null;
  const rot = `Une rotation toutes les ${t.slotMinutes} minutes (match + changement de terrain)`;
  const when = st ? `, de ${t.startTime} à environ ${st.end}` : `, premier match à ${t.startTime}`;
  const brk = (t.breaks || []).map((b) => `${b.label || 'pause'} de ${b.minutes} min`).join(', ');
  out.push({ icon: '🕒', title: 'Le déroulé', text: `${rot}${when}.${brk ? ` ${brk[0].toUpperCase()}${brk.slice(1)}.` : ''}${(t.scoring.mode === 'time' || courts.some((c) => c.scoring?.mode === 'time')) && t.timerControl !== 'players' ? ' Le chrono est lancé par l’organisation pour tous les terrains en même temps.' : ''}` });
  const rr = RANKING_RULES[t.scoring.ranking] || RANKING_RULES.win3;
  out.push({ icon: '📊', title: 'Le classement', text: `${rr.label}. En cas d’égalité : nombre de victoires, puis ${t.scoring.mode === 'time' ? 'différence de buts' : 'ratio de sets et de points'}, puis confrontation directe.` });
  out.push({ icon: '🙋', title: 'L’arbitrage', text: t.referees === 'teams' ? 'L’équipe au repos arbitre (sur tous les terrains si elle est seule au repos) : elle est prévenue sur son téléphone et tient le score.' : 'Les deux équipes s’arbitrent elles-mêmes et tiennent le score ensemble.' });
  if (t.pointsCards !== false && (t.buvette || []).length) {
    const packs = (t.cardPacks?.length ? t.cardPacks : []).map((p) => `${eur(p.price)} = ${p.points} pts`).join(', ');
    out.push({ icon: '🥪', title: 'La buvette', text: `Payez en espèces, par carte ou avec la carte à points${packs ? ` (${packs})` : ''} : pas de monnaie, et votre solde est sur votre téléphone.` });
  }
  if (t.charity?.enabled) {
    const c = t.charity;
    out.push({ icon: '💛', title: `Pour le ${c.label || 'cagnotte'}`, text: `${c.includeFees ? 'Les inscriptions' : ''}${c.includeFees && c.includeBuvette ? ' et ' : ''}${c.includeBuvette ? 'la buvette' : ''}${c.includeFees || c.includeBuvette ? ' sont reversées. ' : ''}${filRougeOn(c) && +c.pointPledge ? `Chaque point marqué rapporte ${eur(c.pointPledge)}. ` : ''}${c.goal && !c.hidden ? `Objectif : ${eur(c.goal)}.` : ''}`.trim() });
  }
  if (t.infos) out.push({ icon: 'ℹ️', title: 'À savoir', text: t.infos });
  return out;
}

/** Mode d'emploi de l'application pour les joueurs, en 4 étapes. */
export function appSteps(t) {
  return [
    { title: 'Scannez le QR code', text: 'Avec l’appareil photo de votre téléphone. Pas d’application à installer, pas de compte à créer.' },
    t.format?.type === 'melee' ? { title: 'Choisissez votre nom', text: 'Touchez « Je suis un joueur » : à chaque rotation, vous voyez avec qui et contre qui vous jouez, et sur quel terrain.' } : { title: 'Choisissez votre équipe', text: 'Touchez « Je suis une équipe » : votre poule, vos matchs et vos terrains s’affichent.' },
    { title: 'Suivez vos matchs', text: 'Le portail indique « N matchs avant le vôtre » et vous prévient quand c’est bientôt votre tour de jouer ou d’arbitrer.' },
    { title: 'Tenez le score', text: `Pendant le match${t.referees === 'teams' ? ' (ou quand vous arbitrez)' : ''} : « Score en direct », puis +1 à chaque point, −1 pour corriger, « Terminer le match » à la fin. Le grand écran et les classements suivent tout seuls.` },
  ];
}

/** Le tournoi a-t-il commencé ? (au moins un match en cours ou terminé) */
export const hasStarted = (t) => t.matches.some((m) => m.status === 'live' || m.status === 'done');

// ------------------------------------------------------------------ règles du jeu par sport
/**
 * Rappels des règles les plus courantes, par sport. Le premier modèle de chaque sport est celui proposé par défaut.
 * Une ligne = une règle, courte, lisible d'un coup d'œil au bord du terrain.
 */
export const GAME_RULES = {
  volley: [
    { id: 'normal', label: 'Règles normales', lines: [
      'Chaque échange rapporte un point, quelle que soit l’équipe qui sert.',
      '3 touches maximum par équipe avant de renvoyer le ballon (le contre ne compte pas).',
      'Un joueur ne touche pas le ballon deux fois de suite (sauf après un contre).',
      'Service derrière la ligne de fond, un seul essai. L’équipe qui gagne l’échange sert.',
      'Quand on reprend le service, on tourne d’une place dans le sens des aiguilles d’une montre.',
      'Faute : toucher le filet, passer dans le camp adverse, porter ou pousser le ballon.',
      'Ballon sur la ligne = bon. Ballon qui touche le plafond ou un obstacle = faute.',
      'Les joueurs arrière attaquent derrière la ligne des 3 mètres.',
    ] },
    { id: 'loisir', label: 'Loisir (plus souple)', lines: [
      'Chaque échange rapporte un point.',
      '3 touches maximum par équipe, pas deux touches de suite par le même joueur.',
      'Service par en dessous accepté, de la ligne de fond (ou un pas devant pour les débutants).',
      'On tourne d’une place à chaque reprise de service : tout le monde sert à son tour.',
      'Faute : toucher le filet ou passer dans le camp adverse.',
      'Ballon sur la ligne = bon. En cas de doute, on rejoue le point.',
    ] },
  ],
  beach: [
    { id: 'normal', label: 'Règles normales', lines: [
      '2 joueurs par équipe, sans remplaçant.',
      'Chaque échange rapporte un point. 3 touches maximum, le contre compte comme une touche.',
      'Les deux joueurs servent à tour de rôle quand l’équipe reprend le service.',
      'Feinte du bout des doigts interdite : on attaque en frappant ou avec les phalanges.',
      'Changement de côté tous les 7 points (tous les 5 au set décisif).',
      'Toucher le filet = faute. Passer sous le filet est permis si on ne gêne pas l’adversaire.',
    ] },
  ],
  tennistable: [
    { id: 'tournante', label: 'Tournante (finales à 1 point)', lines: [
      'Tous les joueurs des deux équipes tournent autour de la table, en alternant les équipes dans la file.',
      'Chacun frappe une seule fois la balle, puis court se placer dans la file de l’autre côté.',
      'Le service est fait par le premier de la file : un rebond de chaque côté.',
      'Ensuite, la balle doit rebondir une fois dans le camp d’en face. Pas de volée.',
      'Balle ratée, dehors, dans le filet ou deux rebonds : le joueur est éliminé. Pas de vie.',
      'Quand il ne reste que deux joueurs, ils jouent la finale en un point.',
      'Chaque finale gagnée rapporte 1 point à l’équipe du gagnant. Tout le monde revient et on relance.',
    ], score: '+1 pour l’équipe du gagnant de chaque finale.' },
    { id: 'match', label: 'Match en 11 points', lines: [
      'Matchs en 11 points, 2 points d’écart. Les joueurs de chaque équipe se relaient.',
      'Chacun sert 2 fois de suite (1 fois chacun à partir de 10-10).',
      'Au service : balle lancée à plat depuis la paume, un rebond de chaque côté.',
      'Service qui touche le filet puis tombe bon : on le rejoue.',
      'La balle doit rebondir une fois dans le camp adverse. Pas de volée.',
    ] },
  ],
  dodgeball: [
    { id: 'elimination', label: 'Élimination totale', lines: [
      'Même nombre de joueurs dans chaque équipe au début de chaque manche.',
      'Au signal, les ballons sont posés sur la ligne du milieu et les joueurs partent du fond.',
      'Un joueur touché par un ballon lancé, avant que le ballon touche le sol ou un mur, est éliminé.',
      'Ballon attrapé à la volée : c’est le lanceur qui est éliminé.',
      'On peut parer avec un ballon tenu en main. Si on le lâche, on est éliminé.',
      'Tirs à la tête interdits : le tir ne compte pas.',
      'Franchir la ligne du milieu = éliminé. Les joueurs éliminés sortent sur le côté.',
      'Une manche est gagnée quand tous les adversaires sont éliminés : 1 point. On enchaîne jusqu’à la fin du temps.',
    ], score: '+1 pour l’équipe qui élimine tous ses adversaires.' },
    { id: 'retour', label: 'Avec retour en jeu', lines: [
      'Même nombre de joueurs dans chaque équipe au début de chaque manche.',
      'Un joueur touché par un ballon lancé, avant qu’il touche le sol ou un mur, est éliminé.',
      'Ballon attrapé à la volée : le lanceur est éliminé et un coéquipier éliminé revient en jeu.',
      'Tirs à la tête interdits : le tir ne compte pas.',
      'Franchir la ligne du milieu = éliminé.',
      'Une manche est gagnée quand tous les adversaires sont éliminés : 1 point.',
    ], score: '+1 pour l’équipe qui élimine tous ses adversaires.' },
  ],
  foot: [
    { id: 'salle', label: 'Foot en salle', lines: [
      'Pas de tacle glissé, pas de contact dangereux : coup franc direct.',
      'Le gardien seul joue à la main, dans sa zone.',
      'Ballon sorti en touche : remise au pied, au sol.',
      'Ballon qui touche le plafond : remise en jeu pour l’autre équipe.',
      'Remplacements libres, sans arrêter le jeu.',
    ] },
  ],
  hand: [
    { id: 'normal', label: 'Règles courantes', lines: [
      '3 pas maximum avec le ballon en main, et 3 secondes pour le garder.',
      'Pas de reprise de dribble après avoir tenu le ballon.',
      'Seul le gardien entre dans la zone. Tir valable s’il part avant la ligne de zone.',
      'On défend face à l’adversaire : ni ceinturer, ni pousser, ni arracher le ballon.',
      'Faute grave dans une occasion de but : jet de 7 mètres.',
    ] },
  ],
  basket: [
    { id: 'normal', label: 'Règles courantes', lines: [
      'On dribble pour avancer : pas de marcher, pas de reprise de dribble.',
      'Panier = 2 points, 3 points derrière la ligne à 3 points, lancer franc = 1 point.',
      'Pas de contact pour défendre : faute personnelle.',
      'Faute sur un tireur : lancers francs.',
      'Remise en jeu de la ligne de touche après un panier ou une sortie.',
    ] },
  ],
  badminton: [
    { id: 'normal', label: 'Règles courantes', lines: [
      'Chaque échange rapporte un point. Set de 21 points, 2 points d’écart (plafond à 30).',
      'Service en diagonale, sous la ceinture : à droite quand on a un score pair, à gauche s’il est impair.',
      'Le volant sur la ligne est bon.',
      'Faute : toucher le filet, frapper deux fois, volant qui touche le corps ou le plafond.',
    ] },
  ],
  ultimate: [
    { id: 'normal', label: 'Règles courantes', lines: [
      'On marque en attrapant le disque dans la zone d’en-but adverse.',
      'Avec le disque, on ne court pas : un pied pivot, 10 secondes pour passer.',
      'Disque tombé, intercepté ou sorti : l’autre équipe attaque.',
      'Aucun contact. Pas d’arbitre : les joueurs annoncent leurs fautes, dans l’esprit du jeu.',
    ] },
  ],
  petanque: [
    { id: 'normal', label: 'Règles courantes', lines: [
      'On lance le cochonnet à 6-10 mètres, depuis un cercle tracé au sol.',
      'Les pieds restent dans le cercle jusqu’à ce que la boule touche le sol.',
      'L’équipe qui n’a pas le point joue jusqu’à reprendre le point ou finir ses boules.',
      'À la fin de la mène, chaque boule plus proche que la meilleure adverse = 1 point.',
      'Partie en 13 points (ou au temps).',
    ] },
  ],
  autre: [
    { id: 'libre', label: 'À rédiger', lines: ['Fair-play avant tout : en cas de doute, on rejoue le point.'] },
  ],
};

/** Règles du jeu d'un sport pour ce tournoi : modèle choisi, ou texte réécrit par l'organisation. */
export function gameRulesFor(t, sport) {
  const presets = GAME_RULES[sport] || GAME_RULES.autre;
  const cfg = t.gameRules?.[sport] || {};
  const preset = presets.find((p) => p.id === cfg.preset) || presets[0];
  const custom = String(cfg.text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  return { sport, label: custom.length ? 'Règles du club' : preset.label, preset: preset.id, custom: custom.length > 0, lines: custom.length ? custom : preset.lines, score: custom.length ? '' : preset.score || '' };
}

/** Sports joués (terrains utilisés), dans l'ordre des terrains. */
export const playedSports = (t) => [...new Set((t.courts || []).filter((c) => c.active !== false).map((c) => c.sport))];
