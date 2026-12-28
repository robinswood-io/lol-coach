// Ce qui change selon ton rôle et la classe de ton champion.

// Médianes mesurées sur 20 parties, 40 joueurs par rôle (Bronze, patch 16.24). Servent tant que tu as trop peu de parties à ce rôle.
const NORMS = {
  TOP: { cs5: 28, cs10: 65, csMin: 6, kp: 33, visionMin: 0.75, dmgShare: 22 },
  JUNGLE: { cs5: 29, cs10: 62, csMin: 6.2, kp: 44, visionMin: 0.75, dmgShare: 16 },
  MIDDLE: { cs5: 29, cs10: 66, csMin: 5.7, kp: 42, visionMin: 0.61, dmgShare: 23 },
  BOTTOM: { cs5: 27, cs10: 59, csMin: 6, kp: 48, visionMin: 0.68, dmgShare: 21 },
  UTILITY: { cs5: 6, cs10: 15, csMin: 1.4, kp: 46, visionMin: 1.73, dmgShare: 13 },
};

/** Rôle joué dans cette partie. Sans aucun rôle attribué (ARAM), null : aucun conseil de lane ou de jungle. */
function roleOf(rec, usual) {
  const b = rec?.board; if (!b?.me) return usual || null;
  return b.role || (b.mates.length && !b.mates.some((p) => p.pos) ? null : usual || null);
}

/** Or à partir duquel un retour vaut le coup : un support gagne moins vite et achète de plus petits composants. */
const rich = (role) => (role === 'UTILITY' ? 1000 : 1300);

const CARRY = new Set(['marksman', 'mage']);
/** Missions par ordre d'intérêt pour ce rôle et cette classe. early : avant 14 min. */
function missionsFor(role, cls, early) {
  if (role === 'UTILITY') return ['vision', 'kp', 'survive'];
  const l = cls === 'tank' || cls === 'assassin' ? ['kp', 'farm', 'survive'] : cls === 'fighter' ? ['farm', 'kp', 'survive'] : ['farm', 'survive', 'kp'];
  // En lane, un carry ou un top ne quitte pas sa vague pour chercher une élimination.
  const stay = early && role && role !== 'JUNGLE' && (role === 'TOP' || role === 'BOTTOM' || CARRY.has(cls));
  return stay ? l.filter((x) => x !== 'kp') : l;
}

// ---------- conseils d'après-partie ----------
const KP = {
  TOP: 'Pousse ta vague, puis rejoins le combat : garde ta téléportation pour un objectif si tu l’as prise.',
  MIDDLE: 'Pousse ta vague, puis va voir la rivière ou la lane voisine avant de revenir.',
  BOTTOM: 'Une fois la première tourelle tombée, suis ton support vers les objectifs au lieu de rester bot.',
  UTILITY: 'Quand ton ADC est à l’abri sous sa tourelle, déplace-toi avec ton jungler.',
};
const DMG = {
  marksman: 'En combat, frappe la cible la plus proche sans danger plutôt que d’attendre leur carry.',
  mage: 'Reste derrière tes alliés et lance tes sorts dès qu’une cible approche, sans attendre l’occasion parfaite.',
  assassin: 'Laisse leurs contrôles partir sur un allié, puis vise une cible fragile isolée.',
  fighter: 'Entre après le premier engagement et reste au contact de la cible la plus proche.',
  tank: 'Avec un champion résistant, engage en premier et reste au contact : tes contrôles comptent autant que tes dégâts.',
};

// ---------- sélection : plan de lane ----------
const LANE = { TOP: 'top', MIDDLE: 'mid', BOTTOM: 'bot', UTILITY: 'bot' };
const AFTER = {
  tank: 'Après la lane : engage quand au moins deux alliés peuvent suivre.', assassin: 'Après la lane : cherche les cibles isolées, pas le combat de face.',
  marksman: 'Après la lane : reste derrière ton équipe et frappe la cible la plus proche.', mage: 'Après la lane : reste à portée de sort, jamais en première ligne.',
  fighter: 'Après la lane : pousse un côté, puis rejoins l’objectif avant le combat.', support: 'Après la lane : reste près de ton allié le plus fort.',
};
/**
 * Plan de lane pendant la sélection, d'après les profils publics des champions. Règles de l'application, pas des statistiques.
 * mine, foe, jungler : champions ou null ; ref : { cs5, cs10 }. Renvoie { style, why: [..] } ou null.
 */
function lanePlan({ mine, role, foe, jungler, early, ref }) {
  if (!mine || !LANE[role]) return null;
  const why = []; let v = 0;
  if (foe) {
    if (mine.ranged && !foe.ranged) { v += foe.mobility >= 3 ? 0 : 1; why.push(`Tu joues à distance face à ${foe.name} : frappe quand il va chercher un sbire${foe.mobility >= 2 ? ', mais garde de la marge, il peut te sauter dessus' : ''}.`); }
    else if (!mine.ranged && foe.ranged) { v -= mine.mobility >= 3 ? 0 : 1; why.push(`${foe.name} joue à distance : laisse des sbires plutôt que tes points de vie, et attends que la vague vienne à toi.`); }
    if (foe.cc >= 3 && mine.mobility <= 1) { v -= 1; why.push(`${foe.name} a de gros contrôles et tu t’échappes mal : reste derrière tes sbires.`); }
    if (foe.classes[0] === 'assassin' && mine.tank <= 1) { v -= 1; why.push(`${foe.name} peut t’éliminer vite : recule quand son niveau 6 approche.`); }
    if (mine.tank - foe.tank >= 2 && !why.length) why.push(`Tu encaisses mieux que ${foe.name} : des échanges courts et répétés te vont bien.`);
    if (!why.length) why.push(`Face à ${foe.name}, rien ne se détache : joue les échanges quand son sort principal vient de partir.`);
  }
  if (jungler && early) { v -= 0.5; why.push(`${jungler.name} est fort tôt : place une balise avant 3 min et ne pousse pas sans vision.`); }
  if (role === 'UTILITY') why.push('Une balise de contrôle dès le premier retour, puis à chaque retour où ton or le permet.');
  else if (ref) why.push(`Repères de farm : ${Math.round(ref.cs5)} sbires à 5 min, ${Math.round(ref.cs10)} à 10 min.`);
  why.push(AFTER[mine.classes[0]] || AFTER.fighter);
  return { style: !foe ? 'Adversaire inconnu' : v >= 1 ? 'Prends l’initiative' : v <= -1 ? 'Joue prudent' : 'Lane équilibrée', c: !foe ? '' : v >= 1 ? 'up' : v <= -1 ? 'down' : '', why };
}

module.exports = { NORMS, roleOf, rich, missionsFor, lanePlan, KP, DMG };
