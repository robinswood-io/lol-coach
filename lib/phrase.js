// Phrase clé du bandeau : la priorité du moment en quelques mots, tirée des mêmes conseils que les icônes.
// Aucune position ni temps de réapparition : c'est au joueur de vérifier la mini-carte.
const { MODES } = require('./modes');
const LANE_END = 14 * 60;
const HOLD = 8; // secondes minimum à l'écran, sauf urgence

/** Cible à viser en combat : fragile, dangereuse et déjà morte souvent. Sur 20 parties, elle meurt dans la minute 32 % du temps,
 * contre 29 % pour un adversaire au hasard : le gain est faible, elle sert surtout à désigner ceux qui font les dégâts. */
function prey(board, champs, avoid = []) {
  const l = board.foes.filter((p) => !p.dead && !avoid.includes(p.name)).map((p) => ({ p, c: champs?.find((c) => c.name === p.name) })).filter((x) => x.c?.tank === 1);
  const worth = (x) => x.c.damage + 0.3 * x.p.d + (board.prey === x.p.name ? 1 : 0); // garde la même cible à valeur proche
  const best = l.sort((x, y) => worth(y) - worth(x))[0]; board.prey = best?.p.name || null;
  return best?.p || null;
}

/** La phrase la plus utile : { key, text, c, g, now }. now : urgente, affichée sans attendre. */
function choose({ rec, champs, role, mode = MODES.SR }, { b, off, way, gank, advice, rich }) {
  const n = rec.now; const board = rec.board; role = board?.role || role; const jg = role === 'JUNGLE'; const sup = role === 'UTILITY';
  const alert = !off.has('alert'); const help = off.has('help') ? null : b?.help; const mate = help?.who?.length === 1 ? help.who[0].name : null; const late = n.t >= LANE_END;
  const P = (key, text, c, g, now = false) => ({ key, text, c, g, now });
  if (n.dead) return mate && late ? P('back', `Reviens avec ${mate}`, 'warn', 'crowd', true) : P('dead', mode.spend ? 'Prépare ton achat' : 'Repère tes alliés', 'ink', mode.spend ? 'purse' : 'crowd', true);
  if (alert && b?.now) return b.now.edge > 0 ? P('edge', mode.short ? 'Avance, ils sont moins' : 'Prends une tourelle', 'ok', 'tower', true) : P('less', 'Évite le combat', 'bad', 'shield', true);
  if (alert && b?.danger) return help?.stay ? P('stay', `Reste avec ${mate}`, 'bad', 'crowd', true) : P('danger', b.danger.many ? 'N’avance pas seul' : `Évite ${b.avoid.who[0].name}`, 'bad', 'shield', true);
  if (mode.spend && rich) return P('spend', 'Rentre acheter', 'warn', 'purse');
  if (way) return P('clear', 'Finis ton premier clear', 'ink', 'coin');
  if (gank) return P(`gank:${gank.target.name}`, `Gank ${gank.lane}, tue ${gank.target.name}`, 'combat', 'gank');
  if (alert && advice?.s?.[0] === 'bolt') return P('ult', advice.s[1], 'ok', 'bolt');
  if ((late || mode.short) && board) {
    const lead = (board.myKills || 0) + board.mates.reduce((s, p) => s + p.k, 0) - board.foes.reduce((s, p) => s + p.k, 0);
    const x = off.has('help') || (lead < -8 && mate) ? null : prey(board, champs, (b?.avoid?.who || []).map((p) => p.name));
    if (x) return P(`kill:${x.name}`, `En combat, tue ${x.name}`, 'combat', 'target');
    if (mate) return P(`with:${mate}`, `Joue avec ${mate}`, 'ok', 'crowd');
    return mode.short ? P('group', 'Combats en groupe', 'ink', 'crowd') : P('late', mode.farm ? 'Farme près de tes alliés' : 'Reste près d’un allié', 'ink', 'crowd');
  }
  if (!jg && role && !off.has('avoid') && b?.avoid?.who) return P('rival', `Prudence face à ${b.avoid.who[0].name}`, 'warn', 'shield');
  if (!jg && help?.who) { const lane = { TOP: 'top', MIDDLE: 'mid', JUNGLE: 'jungle' }[help.who[0].pos] || 'bot'; return P(`roam:${lane}`, `Va aider ${lane}`, 'ok', 'help'); }
  if (sup) { const adc = board?.mates.find((p) => p.pos === 'BOTTOM'); return P('adc', adc ? `Protège ${adc.name}` : 'Protège ton ADC', 'ok', 'shield'); }
  if (!mode.farm) return P('fight', 'Joue près d’un allié', 'ink', 'crowd');
  return jg ? P('farm', 'Farme tes camps', 'ink', 'coin') : P('farm', 'Farme ta lane', 'ink', 'coin');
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
