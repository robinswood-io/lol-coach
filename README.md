<p align="center"><img src="public/icone.png" width="96" alt=""></p>
<h1 align="center">LoL Coach</h1>
<p align="center">Un coach League of Legends pour Windows, réglé sur tes propres parties.<br>Picks et runes en sélection, conseils en jeu, analyse après la partie.</p>
<p align="center"><a href="https://github.com/robinswood-io/lol-coach/releases/latest/download/LoL-Coach.zip"><b>⬇ Télécharger pour Windows (zip, environ 26 Mo)</b></a></p>
<p align="center"><a href="https://github.com/robinswood-io/lol-coach/releases/latest">Nouveautés de la dernière version</a> · <a href="https://github.com/robinswood-io/lol-coach/releases">Toutes les versions</a></p>

## Ce que fait l'application

**Pendant la sélection des champions**
- Suggère des picks d'après ton historique, ta maîtrise et les deux équipes, à mesure que les champions se dévoilent.
- Adapte les runes recommandées par Riot aux deux équipes. Si tu l'actives, elle les charge dans une page « LoL Coach », toujours la même.
- Propose un premier clear en jungle, ou un plan de lane aux autres rôles.

**Pendant la partie**, dans un bandeau de deux lignes au-dessus du jeu
- Une phrase clé et une mission courte avec son minuteur.
- L'achat conseillé selon ton or, tes objets et les adversaires.
- L'allié à aider, l'adversaire à éviter et, en jungle, la lane à ganker.
- Le bandeau s'allège à partir de Platine, et peut être coupé.

**Après la partie**
- Tes points à travailler, classés par thème : survie, or et farm, combats, vision, objectifs.
- Tes morts et tes ganks sur la carte, comparés à ceux de ton adversaire direct.
- Un objectif suivi de partie en partie et un profil qui se précise avec le temps.

La Faille de l'invocateur est la mieux prise en charge. La partie accélérée et l'ARAM ont des conseils adaptés ; les autres modes sont plus limités.

## Installer

Il faut Windows 64 bits et le client League of Legends. Rien d'autre à installer.

1. [Télécharge `LoL-Coach.zip`](https://github.com/robinswood-io/lol-coach/releases/latest/download/LoL-Coach.zip).
2. Clic droit sur le fichier, puis **Extraire tout**, dans un dossier que tu garderas.
3. Double-clique sur **Creer l'icone sur le bureau**.
4. Ouvre League, puis LoL Coach. L'analyse de tes dernières parties démarre seule.

- **Avertissement de Windows :** le programme n'est pas signé, il peut donc en afficher un au premier lancement.
- **Bandeau en jeu :** règle League sur « Sans bordure » dans les options vidéo.
- **Démarrage avec Windows :** facultatif, avec « Demarrage auto - activer ».

## Mises à jour

L'application vérifie au démarrage, puis toutes les 6 heures, si une nouvelle version est publiée ici. Elle l'installe quand tu n'es ni en file ni en partie, et remet l'ancienne si la nouvelle ne démarre pas. Tes données ne sont jamais remplacées. Cela se coupe en bas de la page.

## Confidentialité

Tes parties analysées restent dans `app\data`, sur ton PC, sans nom de joueur. L'application se connecte à Internet pour les données et images des champions, et pour chercher les mises à jour.

## Règles de Riot

- L'application n'est ni approuvée ni enregistrée par Riot Games.
- Elle n'utilise pas la position des adversaires ni leurs temps de réapparition, et ne joue rien à ta place.
- Le bandeau en jeu n'est pas garanti sans risque pour ton compte. Il se désactive sur l'accueil.

LoL Coach n'est pas soutenu par Riot Games et ne reflète pas les opinions de Riot Games ni de quiconque participant officiellement à la production ou à la gestion de League of Legends. League of Legends et Riot Games sont des marques de Riot Games, Inc.

## Développer

Node.js 20 ou plus, sans dépendance. Le fonctionnement détaillé est dans [LISEZMOI.md](LISEZMOI.md).

- `npm test` : tests
- `npm run demo` : client League simulé
- Publier : augmente `version` dans `package.json`, envoie le code, puis `installeur\publier.ps1 -Notes "Ce qui change"`
