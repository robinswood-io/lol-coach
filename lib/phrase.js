// Phrase clé du bandeau : ce qui compte en ce moment, en quelques mots, tiré des mêmes lectures que les icônes.
// Règle de Riot : ne jamais dicter une décision. La phrase donne un fait du tableau des scores, ou plusieurs choix ; aucun ordre.
// Aucune position ni temps de réapparition : c'est au joueur de vérifier la mini-carte.
const { MODES } = require('./modes');
const { hits, kda } = require('./board');
const LANE_END = 14 * 60;
const cap = (x) => x[0].toUpperCase() + x.slice(1);
const HOLD = 8; // secondes minimum à l'écran, sauf urgence

const PREY = { share: 0.25, keep: 0.22, acts: 2 }; // part de la menace adverse pour être nommé, puis pour le rester ; éliminations, une assistance comptant 0,4
/** Adversaire à signaler en combat : fragile, et qui pèse d'après le tableau des scores. null si aucun ne se détache.
 * Juger sur le seul type de champion désignait 42 % du temps l'un des deux qui faisaient le moins de dégâts (41 parties rejouées). */
function prey(board, champs, avoid = []) {
  const acts = (p) => p.k + 0.4 * p.a;
  const all = board.foes.map((p) => { const c = champs?.find((x) => x.name === p.name); return { p, c, v: (acts(p) + 1) * (c?.damage || 2) }; }); const sum = all.reduce((s, x) => s + x.v, 0);
  const l = all.filter((x) => !x.p.dead && !avoid.includes(x.p.name) && x.c?.tank === 1 && acts(x.p) >= PREY.acts && x.v / sum >= (board.prey === x.p.name ? PREY.keep : PREY.share));
  const worth = (x) => x.v * (board.prey === x.p.name ? 1.15 : 1); // garde la même cible à valeur proche
  const best = l.sort((x, y) => worth(y) - worth(x))[0]; board.prey = best?.p.name || null;
  return best?.p || null;
}

/** La phrase la plus utile : { key, text, c, g, now }. now : urgente, affichée sans attendre. */
function choose({ rec, champs, role, mode = MODES.SR }, { b, off, way, gank, advice, rich }) {
  const n = rec.now; const board = rec.board; role = board?.role || role; const jg = role === 'JUNGLE'; const sup = role === 'UTILITY';
  const alert = !off.has('alert'); const help = off.has('help') ? null : b?.help; const mate = help?.who?.length === 1 ? help.who[0].name : null; const late = n.t >= LANE_END;
  const P = (key, text, c, g, now = false) => ({ key, text, c, g, now }); const gold = `${Math.round(n.gold).toLocaleString('fr-FR')} or à dépenser`;
  const alone = b?.help && !b.help.who; const free = mode.farm ? 'Camps, vagues ou vision' : 'Combat ou vague';
  if (n.dead) return mate && late ? P('back', `${mate} est en forme`, 'warn', 'crowd', true) : mode.spend && n.gold >= 300 ? P('dead', gold, 'ink', 'purse', true) : P('dead', 'Où sont tes alliés ?', 'ink', 'crowd', true);
  if (alert && b?.now) return b.now.edge > 0 ? P('edge', mode.short ? 'Vous êtes plus nombreux' : 'Plus nombreux : tourelle ou objectif', 'ok', 'tower', true) : P('less', mode.short ? 'Vous êtes moins nombreux' : 'Moins nombreux : farm ou vision', 'bad', 'shield', true);
  if (alert && b?.danger) return help?.stay ? P('stay', `${mate} est ton meilleur appui`, 'bad', 'crowd', true) : P('danger', b.danger.many ? 'Ils te tuent à plusieurs' : `${b.avoid.who[0].name} : ${hits(board, b.avoid.who[0].name)} de tes morts`, 'bad', 'shield', true);
  if (mode.spend && rich) return P('spend', gold, 'warn', 'purse');
  if (way) return P('clear', 'Premier clear possible', 'ink', 'coin');
  if (gank) return P(`gank:${gank.target.name}`, `${cap(gank.lane)} en avance face à ${gank.target.name}`, 'combat', 'gank');
  if (alert && advice?.s?.[0] === 'bolt') return P('ult', advice.s[1], 'ok', 'bolt');
  if ((late || mode.short) && board) {
    const lead = (board.myKills || 0) + board.mates.reduce((s, p) => s + p.k, 0) - board.foes.reduce((s, p) => s + p.k, 0);
    const x = off.has('help') || (lead < -8 && mate) ? null : prey(board, champs, (b?.avoid?.who || []).map((p) => p.name));
    if (x) return P(`kill:${x.name}`, `${x.name} : fragile, ${kda(x)}`, 'combat', 'target');
    if (mate) return P(`with:${mate}`, `${mate} est en forme`, 'ok', 'crowd');
    return P(mode.short ? 'group' : 'late', alone ? 'Aucun allié en avance' : free, 'ink', 'crowd');
  }
  if (!jg && role && !off.has('avoid') && b?.avoid?.who) return P('rival', `${b.avoid.who[0].name} est à ${kda(b.avoid.who[0])}`, 'warn', 'shield');
  if (!jg && help?.who) { const lane = { TOP: 'top', MIDDLE: 'mid', JUNGLE: 'jungle' }[help.who[0].pos] || 'bot'; return P(`roam:${lane}`, role ? `${cap(lane)} en avance` : `${help.who[0].name} est en forme`, 'ok', 'help'); }
  if (sup) { const adc = board?.mates.find((p) => p.pos === 'BOTTOM'); return P('adc', adc ? `Avec ${adc.name} : échange ou vision` : 'Échange ou vision', 'ok', 'shield'); }
  if (!mode.farm) return P('fight', free, 'ink', 'crowd');
  return jg ? P('farm', 'Camps, vision ou gank', 'ink', 'coin') : P('farm', 'Vague, échange ou vision', 'ink', 'coin');
}

/** Phrase affichée, stable : une phrase non urgente reste HOLD secondes. Les changements sont notés dans rec.keys pour le bilan. */
function pick(ctx, info) {
  const x = choose(ctx, info); const b = ctx.rec.board; if (!b) return x;
  const { t } = ctx.rec.now; const m = b.phrase;
  // Une cible morte ou une situation urgente passée ne doit pas rester à l'écran.
  const gone = m && (m.x.now || b.foes.some((p) => p.dead && m.x.key.endsWith(`:${p.name}`)));
  if (m && m.x.key !== x.key && !x.now && !gone && t - m.at < HOLD) return m.x;
  if (m?.x.key === x.key) { m.x = x; return x; }
  b.phrase = { x, at: t }; (ctx.rec.keys ||= []).push([t, x.text]);
  return x;
}

module.exports = { pick, choose, prey };
