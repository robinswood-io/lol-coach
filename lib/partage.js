// Statistiques livrées avec l'application : tout le monde en profite, sans clé Riot.
// `stats-partagees.js` est produit par installeur/partager.js au moment de publier. Il ne contient que des totaux par champion, rôle et
// groupe de rangs : aucune partie, aucun joueur. Les calculs qui te concernent (style, comparaison, picks) se font ensuite sur ton PC.
const { open, age, aggregate } = require('./stats');

const LADDER = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'];
// Deux rangs voisins ont les mêmes champions forts (vérifié entre Bronze et Argent), mais l'or, le farm et les dégâts montent avec le rang.
const GROUPS = [['BRONZE', 'SILVER'], ['GOLD', 'PLATINUM'], ['EMERALD', 'DIAMOND']];
const UNRANKED = 'SILVER'; // joueur non classé : le milieu du classement
const LEAST = 5000; // parties nécessaires pour livrer un groupe
const ENOUGH = 10000; // en dessous, le patch précédent complète
const SOLID = 3000; // parties à partir desquelles le rang et le patch comptent plus que le nombre

const shipped = () => { try { return require('./stats-partagees'); } catch { return []; } }; // absentes de cette version

/** Écart, en rangs, entre un joueur et les parties recueillies. */
function gap(tiers, tier) { const at = LADDER.indexOf(LADDER.includes(tier) ? tier : UNRANKED); return Math.min(...tiers.map((t) => Math.abs(LADDER.indexOf(t) - at))); }

/**
 * Les statistiques qui conviennent le mieux : le rang le plus proche, puis le patch le plus récent, puis le plus de parties.
 * own : celles recueillies avec la clé du joueur (data/stats.json), ou null. Renvoie { stats, shared, near } ou null.
 */
function choose({ own, tier, version, shared = shipped() }) {
  const all = [...(own ? [{ raw: own, shared: false }] : []), ...shared.map((raw) => ({ raw, shared: true }))].map((x) => ({ shared: x.shared, stats: open(x.raw, version) })).filter((x) => x.stats && Object.keys(x.stats.tiers).length);
  const solid = all.filter((x) => x.stats.matches >= SOLID);
  const key = (x) => [gap(Object.keys(x.stats.tiers), tier), version ? age(x.stats.patch, version) : 0, -x.stats.matches, x.shared ? 1 : 0];
  const best = (solid.length ? solid : all).map((x) => ({ x, k: key(x) })).sort((a, b) => { const i = a.k.findIndex((v, j) => v !== b.k[j]); return i < 0 ? 0 : a.k[i] - b.k[i]; })[0]?.x;
  return best ? { ...best, near: Object.keys(best.stats.tiers).includes(tier) } : null;
}

/** Un résumé par groupe de rangs assez fourni. games : parties réduites de la collecte ; before : patch précédent. */
function build(games, { patch, before, now }) {
  return GROUPS.map((g) => {
    const l = games.filter((x) => g.includes(x.b)); const cur = l.filter((x) => x.v === patch);
    return aggregate(cur.length >= ENOUGH ? cur : [...cur, ...l.filter((x) => x.v === before)], { patch, now });
  }).filter((s) => s.matches >= LEAST);
}

module.exports = { GROUPS, LEAST, LADDER, gap, choose, build, shipped };
