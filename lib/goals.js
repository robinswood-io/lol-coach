// Un seul objectif mesurable à la fois, choisi parmi tes défauts récurrents et vérifié après chaque partie.
const NEED = 3; // réussites de suite pour valider un objectif
const EASY = 0.6; // palier déjà tenu dans 60 % des parties récentes : trop facile, on passe au suivant
const RECENT = 10;

const pl = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
const fr = (x) => x.toLocaleString('fr-FR', { maximumFractionDigits: 2 });

// id = même identifiant que la remarque (lib/coach.js). max : true = ne pas dépasser. levels : du plus accessible au plus exigeant.
const GOALS = {
  earlyDeaths: { k: 'earlyDeaths', max: true, levels: [1, 0], title: (t) => (t ? `${pl(t, 'mort')} maximum avant 14 min` : 'Aucune mort avant 14 min'), val: (v) => `${pl(v, 'mort')} avant 14 min`, tip: 'Abandonne un combat dès que tu perds l’avantage du nombre ou des points de vie.' },
  deaths: { k: 'deaths', max: true, levels: [7, 5, 3], title: (t) => `${t} morts maximum`, val: (v) => pl(v, 'mort'), tip: 'Après chaque mort, attends un allié avant de reprendre un combat.' },
  costly: { k: 'costly', max: true, levels: [0], title: () => 'Aucune mort juste avant un objectif adverse', val: (v) => (v ? `${pl(v, 'mort')} suivie${v > 1 ? 's' : ''} d’un objectif adverse` : 'Aucune mort suivie d’un objectif adverse'), tip: 'Dans la minute avant un objectif, évite les combats isolés.' },
  solo: { k: 'solo', max: true, levels: [1, 0], title: (t) => (t ? `${t} mort${t > 1 ? 's' : ''} maximum en un contre un` : 'Aucune mort en un contre un'), val: (v) => `${v} mort${v > 1 ? 's' : ''} en un contre un`, tip: 'Avant un duel, compare les niveaux, les objets terminés et les sorts ultimes.' },
  deep: { k: 'deep', max: true, levels: [1, 0], title: (t) => (t ? `${pl(t, 'mort')} maximum en territoire adverse` : 'Aucune mort en territoire adverse'), val: (v) => `${pl(v, 'mort')} en territoire adverse`, tip: 'Passe la rivière avec une vague poussée ou deux alliés à côté de toi.' },
  // Une partie courte laisse trop peu de retours à la base pour juger.
  control: { k: 'controlWards', levels: [1, 2, 3], ok: (g) => g.duration >= 1200, title: (t) => `${pl(t, 'balise')} de contrôle achetée${t > 1 ? 's' : ''}`, val: (v) => `${pl(v, 'balise')} de contrôle achetée${v > 1 ? 's' : ''}`, tip: 'Achètes-en une dès ton premier ou deuxième retour à la base.' },
  vision: { k: 'visionMin', levels: { UTILITY: [1.5, 2, 2.5], all: [0.8, 1, 1.2] }, title: (t) => `Score de vision d’au moins ${fr(t)} par minute`, val: (v) => `${fr(v)} de vision par minute`, tip: 'Utilise ta relique dès qu’elle est disponible.' },
  kp: { k: 'kp', levels: { TOP: [30, 40, 50], all: [40, 50, 60] }, title: (t) => `Participer à ${t} % des éliminations`, val: (v) => `${v} % de participation`, tip: 'Regarde la carte à la fin de chaque camp ou vague et rejoins le combat le plus proche.' },
  cs: { k: 'csMin', levels: { UTILITY: [], all: [5, 6, 7] }, title: (t) => `Au moins ${t} sbires par minute`, val: (v) => `${fr(v)} sbires par minute`, tip: 'Remplis chaque temps mort avec un camp ou une vague.' },
  held: { k: 'heldHigh', max: true, levels: [25, 15], title: (t) => `Pas plus de ${t} % du temps avec 1 300 or en poche`, val: (v) => `${v} % du temps avec 1 300 or ou plus`, tip: 'Rentre dès que tu peux acheter ton prochain composant.' },
};
const levelsOf = (d, role) => (Array.isArray(d.levels) ? d.levels : d.levels[role] || d.levels.all);

/** Résultat d'une partie pour un objectif, ou null si elle ne permet pas de juger. */
function check(goal, g) {
  const d = GOALS[goal.id]; const v = g.m?.[d.k];
  if (g.role !== goal.role || typeof v !== 'number' || (d.ok && !d.ok(g))) return null;
  return { v, ok: d.max ? v <= goal.target : v >= goal.target };
}
/** Résultats des parties récentes, de la plus récente à la plus ancienne. */
const recent = (goal, games) => games.map((g) => check(goal, g)).filter(Boolean).slice(0, RECENT);

/** Objectifs possibles, du plus utile au moins utile. games : du plus récent au plus ancien. */
function candidates(state, games, profile) {
  if (!profile) return [];
  const out = [];
  for (const t of profile.trends.items) {
    const d = GOALS[t.id]; if (!d) continue;
    for (const target of levelsOf(d, profile.role)) {
      const goal = { id: t.id, target, role: profile.role };
      if (state.done.some((x) => x.id === goal.id && x.target === target && x.role === goal.role)) continue;
      const r = recent(goal, games);
      if (r.length < 4) break;
      const base = { ok: r.filter((x) => x.ok).length, n: r.length };
      if (base.ok / base.n >= EASY) continue;
      out.push({ ...goal, base, tip: t.tip }); break;
    }
  }
  // Varie : le thème qui vient d'être validé repasse en dernier.
  const last = state.done[state.done.length - 1]?.id;
  return out.sort((a, b) => (a.id === last) - (b.id === last));
}

const empty = () => ({ v: 1, goal: null, log: [], done: [], skipped: [] });
function choose(state, games, profile, since) {
  let list = candidates(state, games, profile).filter((c) => !state.skipped.includes(c.id));
  if (!list.length && state.skipped.length) { state.skipped = []; list = candidates(state, games, profile); }
  state.goal = list[0] ? { ...list[0], since } : null;
}

/**
 * Met à jour le suivi avec les nouvelles parties. `games` est trié de la plus récente à la plus ancienne ;
 * `profileOf(games)` calcule le profil. Seules les parties jouées après le choix de l'objectif comptent.
 */
function update(state, games, profileOf) {
  if (!games.length) return state;
  if (!state.goal) choose(state, games, profileOf(games), games[0].date);
  for (const g of games.filter((x) => x.date > (state.goal?.since ?? Infinity)).reverse()) {
    if (!state.goal || g.date <= state.goal.since || state.log.some((x) => x.gameId === g.gameId)) continue;
    const r = check(state.goal, g); if (!r) continue;
    const { id, target, role } = state.goal;
    const streak = r.ok ? streakOf(state) + 1 : 0;
    state.log.push({ gameId: g.gameId, id, target, role, since: state.goal.since, v: r.v, ok: r.ok, streak });
    if (streak >= NEED) {
      state.done.push({ id, target, role, date: g.date, n: state.log.filter((x) => x.since === state.goal.since && x.id === id).length });
      state.skipped = [];
      const upTo = games.filter((x) => x.date <= g.date);
      choose(state, upTo, profileOf(upTo), g.date);
    }
  }
  state.log = state.log.slice(-200);
  return state;
}
const current = (state) => state.log.filter((x) => x.id === state.goal.id && x.since === state.goal.since);
const streakOf = (state) => { const l = current(state); return l.length ? l[l.length - 1].streak : 0; };

/** L'utilisateur préfère un autre objectif. */
function skip(state, games, profile) {
  if (!state.goal || !games.length) return state;
  state.skipped.push(state.goal.id);
  choose(state, games, profile, games[0].date);
  return state;
}

const describe = (x) => ({ id: x.id, target: x.target, title: GOALS[x.id].title(x.target) });
/** Objectif en cours, prêt à afficher. */
function view(state, games) {
  const done = state.done.map((x) => ({ ...describe(x), date: x.date, n: x.n })).reverse();
  if (!state.goal) return { current: null, done };
  const g = state.goal; const d = GOALS[g.id];
  const series = games.map((x) => ({ x, r: check(g, x) })).filter((y) => y.r).slice(0, 20).reverse()
    .map(({ x, r }) => ({ gameId: x.gameId, date: x.date, v: r.v, ok: r.ok, text: d.val(r.v), counts: x.date > g.since }));
  return { done, current: { ...describe(g), role: g.role, max: !!d.max, tip: g.tip || d.tip, need: NEED, streak: streakOf(state), played: current(state).length, base: g.base, series } };
}
/** Résultat de l'objectif pour une partie donnée. */
function resultOf(state, gameId) {
  const x = state.log.find((y) => y.gameId === gameId);
  return x ? { ...describe(x), ok: x.ok, text: GOALS[x.id].val(x.v), streak: x.streak, need: NEED } : null;
}

module.exports = { GOALS, NEED, empty, update, skip, view, resultOf, check };
