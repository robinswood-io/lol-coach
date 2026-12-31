# LoL Coach

- **LoL Coach** (icône du bureau, ou `LoL Coach.exe`) : utilise ton compte. Elle a sa propre fenêtre (`installeur/Fenetre.cs`, avec le composant Microsoft WebView2) ; un nouveau double-clic la ramène devant. Fenêtre fermée, l'application continue en arrière-plan et se connecte seule au client League. Pour l'arrêter : lien en bas de la page.
- **Demarrage auto - activer.cmd / desactiver.cmd** : lancement avec Windows ; la fenêtre s'ouvre quand le client League démarre. Relance « activer » si tu déplaces ce dossier.

Le moteur (Node.js) est fourni dans `app\moteur` : rien d'autre à installer. `LoL Coach.exe` doit rester à côté du dossier `app`.
Tes données sont dans `app\data`. Pour désinstaller : arrête l'application, lance « Demarrage auto - desactiver.cmd », puis supprime ce dossier et l'icône du bureau.
Pour installer une nouvelle version : `installeur\installer.ps1` dans le dossier de développement. Tes données sont conservées.

## Fonctionnement
L'application interroge l'API locale du client League (127.0.0.1), en lecture seule, sauf pour la page de runes « LoL Coach » (`lib/runepage.js`) et tes deux sorts d'invocateur (`lib/spells.js`), si tu valides chacun de ces imports. Elle ne pick pas, ne ban pas et n'analyse pas les autres joueurs.
Pendant la partie, elle enregistre toutes les 5 secondes tes propres données (or, niveau, objets, morts) pour l'analyse d'après-partie, sans rien afficher en jeu.
Les conseils te comparent à tes adversaires directs réels. Avec moins de 8 parties au même rôle, les médianes mesurées par rôle (`lib/roles.js`) les remplacent.
Les analyses sont gardées dans `data/`, sans nom de joueur. Seules les données publiques des champions sont téléchargées.

`superviseur.js` relance l'application après un arrêt inattendu et écrit `data/journal.log`.
Un objectif à la fois est suivi (`lib/goals.js`) : il est validé après 3 réussites de suite, puis remplacé.

Bandeau en jeu (`lib/band.js` pour l'affichage en icônes, `public/glyphs.js` pour les icônes, `lib/overlay.js`, `bandeau.ps1`) : fenêtre transparente au-dessus du jeu, à utiliser en mode « Sans bordure ». Tes données et le tableau des scores visible avec Tab (`lib/board.js`), sans temps de réapparition ni position adverse. La phrase clé (`lib/phrase.js`) donne un fait ou plusieurs choix, jamais un ordre : Riot refuse les applications qui dictent les décisions. Un adversaire fragile n'y est nommé que s'il représente au moins un quart de la menace adverse d'après ses éliminations (`PREY`) : dans 41 parties rejouées, il fait partie des deux moins dangereux 15 % du temps, contre 42 % quand seul son type comptait. Les missions courtes et leurs délais se règlent dans `lib/missions.js`.
Bilan du pick (`lib/pick.js`) : après chaque partie, compare ton champion aux autres que tu sais jouer, d'après le déroulé. Les critères de sélection sont revérifiés sur les 10 joueurs de chaque partie (champions et chiffres, jamais de noms) ; un poids ne change qu'à partir de 40 cas et d'un effet net (`LEARN`).

Style (`lib/style.js`) : ton jeu est comparé aux joueurs du même champion avec la même issue, sur cinq mesures (participation, farm, part des dégâts, morts, éliminations finies ou aidées). Pour chaque champion du rôle, une régression mesure de quoi dépendent ses victoires. L'accord entre les deux s'ajoute à son taux de victoire. Il faut 10 classées solo/duo et 150 parties recueillies par champion. Il compte aussi, pour 3 points au maximum, dans les suggestions de la sélection. Un champion de la liste « À essayer » y est proposé à part, sous les tiens, s'il vaut au moins le dernier d'entre eux.

LP (`lib/lp.js`) : le rang en classée solo/duo est relu toutes les 20 secondes hors partie, et chaque changement est gardé dans `data/lp-….json`. League ne donne pas les LP passés : la courbe commence au premier relevé. Un changement n'est rattaché à une partie que si une seule a été jouée depuis le précédent.

Runes (`lib/runes.js`) : pages recommandées par Riot, classées selon les deux équipes et tes résultats. Jusqu'à 3 runes par page sont remplacées par une autre du même emplacement quand la partie s'y prête (`value`, `MARGIN`).

Sorts (`lib/spells.js`) : la paire la plus jouée à ton rang pour ce champion et ce rôle, une seconde si elle est courante (15 % des parties), sinon le choix de Riot. L'import garde chaque sort à sa touche et s'arrête si tu changes tes sorts toi-même.
Compétences (`lib/skills.js`) : ordre recommandé par Riot pour ce champion et ce rôle, lu dans les fichiers publics du jeu et gardé dans `data/competences.json` pour le patch en cours.
Touches (`lib/clavier.js`) : A, Z, E, R sur un clavier AZERTY, sinon Q, W, E, R. League nomme les touches par leur place sur un clavier américain, donc c'est la disposition par défaut de Windows qui compte. Le choix fait dans les Paramètres est gardé dans `data/clavier.json`. Des touches changées dans League ne sont pas prises en compte.

Achats (`lib/buy.js`) : objets habituels par type de champion et poids de chaque critère, à ajuster à l'usage.

Allègement (`public/fade.js`) : tout est affiché jusqu'à Or, puis le bandeau retire des aides à chaque palier de rang en solo/duo.
Premier clear (`lib/clear.js`) : ordre des camps selon le champion, le côté de la carte et la lane à viser. Règles choisies par l'application, à ajuster dans ce fichier.
Ganks (`lib/gank.js`) : une lane au plus, seulement si elle est en avance d'au moins 3 et que la cible, peu mobile, est déjà morte une fois. Règle mesurée sur 29 parties (`lib/ganks.js` reconstitue les ganks après la partie). À avance proche, la lane où tes ganks réussissent le mieux passe devant. Un nom affiché reste tant qu'il est valable ; un nouveau n'apparaît qu'après 10 s. Aucune position n'est connue.
Modes de jeu (`lib/modes.js`) : ce qui est actif en Faille classique, partie accélérée, ARAM, ARAM du chaos, URF, Arena ou mode inconnu. Seule la Faille classique compte pour le profil et l'objectif.
Autres rôles (`lib/roles.js`) : repères, missions, or de retour et plan de lane selon le rôle et la classe du champion. Le rôle est celui de la partie en cours, pas ton rôle habituel.
Bilan des conseils (`lib/review.js`) : missions réussies et achats suivis, affichés après la partie. La réussite récente règle la difficulté et la fréquence des missions.

## Statistiques mondiales
### Fournies avec l'application
`lib/stats-partagees.js` (`lib/partage.js`) contient des totaux par champion, rôle et groupe de rangs : aucune partie, aucun joueur. L'application prend le groupe le plus proche du rang du joueur, puis le patch le plus récent, puis le plus grand nombre de parties, et fait ensuite les calculs personnels sur son PC. Les statistiques recueillies avec la clé du joueur passent devant quand elles conviennent mieux. Elles sont ignorées après 2 patchs.
Ce fichier n'est pas dans le dépôt. Il est créé par `installeur/partager.js` et ajouté au paquet seulement avec `installeur\publier.ps1 -Collecte "<dossier app\data>"`. Il faut 5 000 parties par groupe de rangs. La version 1.5.0 n'en contient pas : Riot demande une clé de production pour cet usage.
Pour recueillir aussi les autres groupes, ajoute `"share": true` dans `data/collecte.json` : une fois ton rang terminé, la collecte continue avec Or et Platine, puis Émeraude et Diamant (15 000 parties chacun).

### Avec ta propre clé (facultatif)
Chacun peut coller sa propre clé Riot dans la page Paramètres. L'application la vérifie (`probe`, `lib/riot.js`), puis lance elle-même la collecte (`lib/pilote.js`) dans un processus à part, en priorité basse. `lib/collecte.js` échantillonne des parties classées solo/duo du serveur du joueur, à son rang et au suivant, et les résume par patch dans `data/stats.json` (`lib/stats.js`). L'application relit ce fichier dans la minute et s'en sert pour les picks, les bans, les runes principales, les sorts d'invocateur et les rôles réels des champions. Sans lui, les statistiques fournies avec l'application servent.
Le résumé du profil compare aussi ton jeu à celui de ces rangs (`lib/peers.js`) : or, sbires, vision, dégâts, participation et morts, à champion et résultat égaux, sur tes 30 dernières parties classées solo (8 au minimum).

La clé est dans `data/cle-riot.txt`, en clair : jamais dans le code, le journal, l'état envoyé à l'interface, une mise à jour ou GitHub. Elle n'est envoyée qu'à `*.api.riotgames.com`. Une clé de développement expire au bout de 24 h : la collecte s'arrête, garde ses parties et attend une nouvelle clé.
Le rythme est celui d'une clé personnelle (100 requêtes toutes les 2 minutes) : environ 1 500 parties par heure mesurées, soit une vingtaine d'heures pour 30 000. La collecte s'arrête et reprend avec l'application. Aucun nom ni identifiant de joueur n'est enregistré. Les parties brutes sont dans `data/monde`, un fichier par patch ; ceux de plus de 2 patchs sont effacés. Un petit échantillon pèse peu, selon un frein calculé sur les données (`prior`), et des statistiques de plus de 2 patchs sont ignorées.
À la main : `node lib/collecte.js --verifier`, ou `--rangs BRONZE,SILVER --objectif 30000 --serveur euw1`.

Riot n'autorise pas une clé personnelle ou de développement pour une application ouverte au public, et ne dit rien du cas où chaque joueur utilise la sienne. Une clé de production reste la seule voie prévue pour servir ces statistiques à tout le monde.

## Réglages
- Poids des recommandations : `lib/recommend.js` (`score`, `matchup`, `composition`)
- Repères par rôle et conseils : `lib/roles.js` (`NORMS`) et `lib/coach.js` (`advise`, `profile`). Après une modification de `lib/analyze.js`, augmente `ANALYSIS_VERSION` dans `server.js`.
- Tests : `node --test test/`. Démo en ARAM : variable d'environnement `DEMO_MODE=ARAM`

## Limites
- Sans statistiques fournies ni recueillies, aucun taux de victoire mondial : il n'existe pas de source officielle libre. Le score repose alors sur ton historique (le client fournit les 20 dernières parties ; l’application les conserve et l’historique s’allonge au fil du temps), ta maîtrise et des règles de composition.
- Les rôles adverses sont estimés pendant la sélection.
- L'API locale n'est pas officiellement prise en charge par Riot et peut changer. Avant de distribuer l'application à d'autres joueurs, il faut l'enregistrer sur developer.riotgames.com.
