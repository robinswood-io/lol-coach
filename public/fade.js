// Le bandeau s'allège avec le rang en solo/duo : tout jusqu'à Or, puis une aide de moins à chaque palier.
// Commun au serveur et à la page. Chaque palier retire « off » en plus de ce que les précédents ont déjà retiré.
const FADE = [
  { tiers: [], name: 'Jusqu’à Or', off: [], text: 'Tout est affiché' },
  { tiers: ['PLATINUM'], name: 'Platine', off: ['clear', 'gank', 'help'], text: 'Sans le premier clear, les compétences, les ganks ni l’allié en avance' },
  { tiers: ['EMERALD'], name: 'Émeraude', off: ['avoid', 'alert'], text: 'Sans l’adversaire dangereux ni les alertes' },
  { tiers: ['DIAMOND'], name: 'Diamant', off: ['buy'], text: 'Sans les achats conseillés' },
  { tiers: ['MASTER', 'GRANDMASTER', 'CHALLENGER'], name: 'Maître et plus', off: ['mission'], text: 'Seulement ton objectif suivi' },
];
/** Palier d'allègement, 0 si le rang est inconnu ou non classé. */
const fadeLevel = (tier) => Math.max(0, FADE.findIndex((x) => x.tiers.includes(tier)));
/** Aides retirées à ce palier. */
const fadeOff = (level) => new Set(FADE.slice(0, (level || 0) + 1).flatMap((x) => x.off));
if (typeof module !== 'undefined') module.exports = { FADE, fadeLevel, fadeOff };
