// Toi face aux joueurs des rangs collectés, à champion et résultat égaux (statistiques mondiales, lib/stats.js).
// Un tank fait moins de dégâts qu'un assassin et une défaite fait baisser presque tout : chaque partie est donc comparée
// à la moyenne des joueurs du même champion, au même rôle, avec la même issue.
const QUEUE = 420; // classée solo/duo, comme la collecte
const LAST = 30; const MIN = 8; const SHORT = 900; // parties gardées ; minimum pour comparer ; durée minimale en secondes
const NET = 2.2; // écart jugé régulier : moyenne / erreur type, comme dans le profil

// better : 1 = plus haut est mieux, -1 = plus bas est mieux.
const ROWS = [['kp', 'Participation aux éliminations (%)', 0, 1], ['goldMin', 'Or par minute', 0, 1], ['csMin', 'Sbires par minute', 1, 1], ['visionMin', 'Score de vision par minute', 2, 1], ['dmgMin', 'Dégâts par minute', 0, 1], ['deaths30', 'Morts pour 30 min de jeu', 1, -1]];
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

/** games : de la plus récente à la plus ancienne. null sans statistiques ou avec trop peu de parties classées. */
function peers(games, role, stats) {
  if (!stats || !role) return null;
  const l = games.filter((g) => g.queueId === QUEUE && g.role === role && g.m && g.duration >= SHORT).slice(0, LAST)
    .map((g) => ({ win: g.win, me: { ...g.m, deaths30: (g.d * 1800) / g.duration }, ref: stats.norm(g.championId, role, g.win) })).filter((x) => x.ref);
  if (l.length < MIN) return null;
  const rows = ROWS.map(([key, label, d, better]) => {
    const p = l.filter((x) => Number.isFinite(x.me[key])); if (p.length < MIN) return null;
    const diff = p.map((x) => x.me[key] - x.ref[key]); const avg = mean(diff);
    const se = Math.sqrt(diff.reduce((s, x) => s + (x - avg) ** 2, 0) / (diff.length - 1) / diff.length);
    return { key, label, d, better, me: mean(p.map((x) => x.me[key])), ref: mean(p.map((x) => x.ref[key])), score: Math.sign(avg) * better, clear: Math.abs(avg) >= NET * Math.max(se, 1e-9) };
  }).filter(Boolean);
  return { n: l.length, w: l.filter((x) => x.win).length, tiers: Object.keys(stats.tiers), rows };
}

module.exports = { peers, MIN };