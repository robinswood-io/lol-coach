# LoL Coach

Coach League of Legends pour Windows : suggestions de picks et de runes, bandeau de conseils en jeu et analyse après chaque partie. Tout tourne sur ton PC, à partir de tes propres parties.

## Installer

1. Télécharge `LoL-Coach.zip` depuis la page [Releases](../../releases/latest).
2. Extrais **tout** le dossier, puis double-clique sur « Creer l'icone sur le bureau ».
3. Ouvre League, puis LoL Coach. L'analyse de tes dernières parties démarre seule.

Le programme n'est pas signé : Windows peut afficher un avertissement au premier lancement.

## Mises à jour

L'application vérifie au démarrage, puis toutes les 6 heures, si une nouvelle version est publiée ici. Elle l'installe quand tu n'es ni en file ni en partie, et remet l'ancienne si la nouvelle ne démarre pas. Tes données ne sont jamais remplacées. Cela se coupe en bas de la page.

## Confidentialité et règles de Riot

- Tes parties analysées restent dans `app\data`, sur ton PC. Aucun nom de joueur n'est enregistré.
- L'application n'est ni approuvée ni enregistrée par Riot Games. Le bandeau en jeu n'est pas garanti sans risque pour ton compte ; il se désactive sur l'accueil.

LoL Coach n'est pas soutenu par Riot Games et ne reflète pas les opinions de Riot Games ni de quiconque participant officiellement à la production ou à la gestion de League of Legends. League of Legends et Riot Games sont des marques de Riot Games, Inc.

## Développer

Node.js 20 ou plus, sans dépendance. Le fonctionnement détaillé est dans [LISEZMOI.md](LISEZMOI.md).

- `npm test` : tests
- `npm run demo` : client League simulé
- Publier : augmente `version` dans `package.json`, envoie le code, puis `installeur\publier.ps1 -Notes "Ce qui change"`
