# Rotation en modules optionnels : plan d'architecture

Ce document est une proposition, à valider avant de coder. Il décrit comment ajouter le mur photo, la buvette animée, les animations, les inscriptions et les nouvelles formules **sans alourdir ni ralentir le moteur du tournoi**.

## 1. Le constat aujourd'hui

- **Tout tient dans un seul document par tournoi** : équipes, matchs, ventes de la buvette, cagnotte et messages.
- Chaque écriture augmente sa version. Tous les téléphones et grands écrans voient alors une nouvelle version et rechargent **tout** le tournoi.
- **Une bière vendue a donc le même effet qu'un point marqué** : tous les écrans se rechargent et se redessinent.
- Deux écritures simultanées sur le même document se rejouent l'une après l'autre en cas de conflit.

Ajouter des photos, des votes ou une happy hour dans ce même document multiplierait ces rechargements et ces conflits. Ce serait précisément pendant les matchs, au moment où le score doit passer en priorité.

## 2. Le principe : un noyau, des modules, des canaux séparés

```
          ┌──────────────── NOYAU (toujours là) ────────────────┐
          │ moteur du tournoi : équipes, planning, scores,       │
          │ classements, feuille de match, grand écran (terrains)│
          └──────────────────────────────────────────────────────┘
   canal « tournoi »  →  ne change qu'aux scores et à l'organisation

  Modules (activés un par un, chacun avec son propre canal de données)
  ┌────────────┐ ┌────────────┐ ┌────────────┐ ┌────────────┐ ┌────────────┐
  │ Photos     │ │ Buvette    │ │ Animations │ │ Inscription│ │ Joueur     │
  │ mur, défis │ │ happy hour │ │ pronostics │ │ paiement   │ │ ma soirée  │
  │ album      │ │ flash,stock│ │ quiz, votes│ │ mails      │ │ notifs     │
  └────────────┘ └────────────┘ └────────────┘ └────────────┘ └────────────┘
```

Les règles du découpage :

1. **Le noyau ne connaît aucun module.** Il ne fait que proposer des « emplacements » (grand écran, portail, administration, réglages) où les modules viennent se brancher.
2. **Chaque module a son propre canal de données**, avec sa propre version. Exemples : une photo validée ne recharge que le mur photo, et une vente ne recharge que la buvette. Le grand écran ne relit le tournoi qu'à un vrai changement de score.
3. **Un module désactivé ne coûte rien** : son code n'est pas téléchargé, aucune donnée ne circule et aucune route n'est active.
4. **Les écritures fréquentes ne touchent pas au tournoi.** Les votes, les pronostics et l'applaudimètre sont de simples compteurs, et non des modifications du document.
5. **Un module en panne ne casse pas le noyau.** Si le mur photo plante, le grand écran continue d'afficher les terrains et les scores.

## 3. L'arborescence cible

```
server/
  core/        http, sécurité, limites d'envoi, stockage, canaux (versions, temps réel)
  tournament/  routes du noyau : score, inscription simple, pointage, équipes
  modules/
    photos/    envoi, modération, album, export ZIP
    bar/       ventes, happy hour, ventes flash, stock, précommandes
    fun/       pronostics, votes, quiz, messages des supporters
    signup/    inscriptions avancées, place bloquée 48 h, liste d'attente, paiement HelloAsso
    mail/      modèles, envois programmés (J-15, J-7, J-2), récapitulatif
    notify/    notifications « votre match dans 5 min »
public/js/
  core/        routeur, données, composants d'interface (aujourd'hui app.js, store.js, ui.js)
  engine/      moteur du tournoi découpé par sujet :
    schedule.js  standings.js  scoring.js
    formats/   pools.js  levels.js  bracket.js  swiss.js  melee.js
  modules/
    photos/    manifest.js  settings.js  tv.js  portal.js  admin.js
    bar/       …            (même modèle pour chaque module)
```

Chaque module déclare dans son `manifest.js` :
- son nom ;
- ses réglages par défaut ;
- ce qu'il ajoute au grand écran, au portail, à l'administration et à la caisse ;
- son canal de données.

Le noyau lit la liste des modules activés et charge **uniquement** ceux-là, à la demande.

**`engine.js` (1 450 lignes)** est découpé par sujet. Ajouter la ronde suisse ou la mêlée devient un nouveau fichier dans `formats/`, sans toucher aux autres formules.

## 4. Le grand écran devient un « chef d'orchestre »

- **Partie fixe, au noyau** : les terrains, les scores et la rotation suivante. Elle n'est jamais masquée par un module.
- **Panneau latéral** : une file de « scènes » à laquelle chaque module ajoute les siennes, avec une durée et une priorité. Le noyau y met le classement et les prochains matchs. Les modules y ajoutent le mur photo, la cagnotte, le quiz, les sponsors, etc.
- **Bandeaux par-dessus** : happy hour, vente flash et annonces. Ils s'affichent au-dessus du panneau sans le redessiner.
- **Entre deux rotations**, le panneau peut passer en plein écran, par exemple pour le mur photo.

Le défilement, corrigé hier, devient une seule mécanique commune. Un module ne peut pas bloquer les autres.

## 5. Les modules retenus

Ne sont pas retenus : les tournois inter-clubs, le classement par club et le classement des joueurs sur l'année.

| Module | Contenu | Solutions annexes nécessaires |
|---|---|---|
| **Photos** | QR « Partage ta photo », modération (ou validation automatique), polaroïds sur l'écran, photo liée au match gagné, photo d'équipe au pointage, défis photo avec vote, vidéos de 10 s, thème « dans le noir », album envoyé après la soirée | Stockage des fichiers (voir §6), réduction des photos sur le téléphone avant l'envoi |
| **Buvette animée** | Happy hour (bouton à la caisse, compte à rebours, remise appliquée toute seule), happy hour automatique pendant les temps creux, ventes flash, « le perdant paie sa tournée », tournée offerte, précommande depuis le téléphone, classement « assoiffés », alerte de stock | Aucune |
| **Animations** | Mur des supporters ✓ (relu ou immédiat, liens refusés, onglet Ambiance du portail, scène du grand écran) et pronostic « Qui va gagner ? » ✓ (un vote par téléphone, empreinte seulement, verdict avec le podium). À venir : pronostics avec classement, applaudimètre, musique d'entrée par équipe, présentation des équipes façon stade, statistiques amusantes, récompenses (fair-play, déguisement, remontada), quiz, mur de messages, effets lumineux « dans le noir », mode carnaval | Compteurs rapides (Redis), sons stockés comme les logos |
| **Joueur** | « Ma soirée » ✓ (onglet du portail : bilan, rang, points, prochain match, 10 badges, historique, photos de l'équipe, partage ; aussi en mêlée, par joueur). À venir : commandes buvette, bourse aux coéquipiers (« il nous manque une fille ») | — |
| **Notifications** | ✓ Web Push sans dépendance (server/push.js : VAPID + chiffrement RFC 8291, vérifié sur le vecteur officiel) : « vous jouez juste après » quand le match d'avant commence sur le terrain, « c'est à vous » quand il se termine ; arbitres aussi ; chaque message part une seule fois ; seuls les services de notification connus sont contactés. Clés VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY, sinon créées et gardées dans le stockage | Notifications web : fonctionnent sur Android, et sur iPhone seulement si l'application est ajoutée à l'écran d'accueil. Sinon, l'appel reste sur le grand écran |
| **Inscriptions** | Place bloquée 48 h, liste d'attente avec rang et priorités, lien de confirmation valable 48 h, explication de la formule | Tâche programmée chaque jour (Vercel Cron) |
| **Paiement** | HelloAsso, « payé » automatiquement à réception | Compte HelloAsso de l'association et identifiants de son API ; adresse de retour (webhook) sur notre serveur |
| **Mails** | Confirmation, J-15, J-7 et J-2, relance des non-payés, récapitulatif et album après la soirée, questionnaire de satisfaction | Service d'envoi : Brevo, français, gratuit jusqu'à 300 mails par jour, ou Resend. Il faut configurer le domaine du club pour que les mails n'arrivent pas en indésirables |
| **Partenaires et financement** | Tombola ✓ (modules/raffle : vente à la table de marque au ticket ou par lot, lots des partenaires, tirage au hasard parmi les tickets qui n'ont rien gagné, gagnant absent retiré, annonce plein écran avec le numéro qui roule, lots et « Vérifier mon ticket » dans le portail, bilan par moyen de paiement ; la vue publique ne donne qu'un prénom et une initiale). Logos des partenaires en grand sur le grand écran ✓. À venir : « ce point est offert par… », vente des tickets depuis la caisse de la buvette. Cagnotte (existe déjà) | — |
| **Diffusion** | Lien du direct dans le portail et en QR sur le grand écran ✓. Score en surimpression par terrain ✓ (#/incrustation/…?terrain=…, fond transparent pour la source « Navigateur » d'OBS : match en cours, résultat 90 s, match suivant). À venir : commentaires automatiques, rétrospective de fin de soirée | Le direct passe par YouTube ou Facebook Live : on affiche le lien et le score, la vidéo ne passe jamais par notre serveur |
| **Formules** | Bouton « Terminer maintenant » ✓ (classement arrêté, critères FIVB ramenés à la moyenne par match, reprise possible). Ronde suisse ✓ (appariements sans revanche, exempt = victoire, rondes figées au lancement, phase finale en option). Mêlée ✓ (formats/melee.js : équipes retirées à chaque rotation, équilibrées en niveau et mixité, coéquipiers variés, repos tournants, classement individuel à la moyenne) | — |

## 6. Le stockage des photos : à vérifier

- **L'hébergement actuel (Upstash Redis)** convient aux petits documents, pas à des centaines de photos. Il servira aux compteurs et aux canaux, pas aux fichiers.
- **Pendant la soirée** : stockage dédié aux fichiers, par exemple Cloudflare R2 (10 Go gratuits) ou Vercel Blob. Les photos sont réduites sur le téléphone avant l'envoi (environ 1 600 px, 200 à 300 Ko). 500 photos représentent environ 150 Mo. Elles sont effacées automatiquement 60 jours après le tournoi.
- **Après la soirée, sur le site rambouillet-volleyball.fr**, pour y attirer du trafic :
  - Le site tourne sur **Sportsregions**, une plateforme hébergée. Je n'ai trouvé aucun moyen public d'y déposer des photos automatiquement : à confirmer dans l'administration Sportsregions, avec la place disponible selon votre formule.
  - **La solution réaliste** : un bouton « Exporter l'album » (ZIP des photos validées, déjà triées et nommées) à déposer en une fois dans un album Sportsregions. Le mail de remerciement pointe ensuite vers **l'album du site du club**, pas vers l'application.
  - Le grand écran et le portail peuvent aussi afficher « Toutes les photos sur rambouillet-volleyball.fr ».
- **Evenight** : je n'ai pas pu ouvrir le lien (une session Claude Code, inaccessible depuis ici). Si son module de galerie est dans un dépôt GitHub, je peux le lire et réutiliser ce qui s'y prête.

## 7. L'ordre proposé

1. **Les fondations, sans rien de visible de nouveau** : la liste des modules et leurs manifestes, les canaux de données séparés (la buvette sort du document du tournoi), le grand écran en chef d'orchestre, et le découpage d'`engine.js`. **On peut tout tester à l'identique** : les 73 tests actuels doivent passer sans changement. On ajoute un test de charge où photos, ventes et votes arrivent en même temps que des scores, et le score doit rester instantané.
2. **Le mur photo**, avec la modération, l'affichage et l'export de l'album.
3. **La buvette animée** : happy hour et ventes flash.
4. Les inscriptions, le paiement et les mails, avant l'ouverture des inscriptions de mars.
5. Les formules : 18 équipes, ronde suisse, « Terminer maintenant ».
6. Les animations, la page « Ma soirée », les notifications, la diffusion, la tombola et le reste, module par module.

À chaque étape, le noyau reste testé seul. Un tournoi sans aucun module activé doit tourner exactement comme aujourd'hui.
