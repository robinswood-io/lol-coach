// Lecture du tableau des scores (ce que tu vois avec Tab) : quel allié aider, quel adversaire éviter.
// Les objets de chacun servent seulement aux achats conseillés (lib/buy.js).
// Volontairement absents : temps de réapparition, position, niveau et sbires adverses. Rien n'est enregistré sur disque.
const LANE = { TOP: 'top', JUNGLE: 'jungle', MIDDLE: 'mid', BOTTOM: 'bot', UTILITY: 'bot' };
const LANE_END = 14 * 60; // ensuite on raisonne par joueur, plus par ligne
const RECENT = 180;
const DANGER = 240; // deux morts dans ce délai : le bandeau nomme ceux qui te tuent
/** Nombre de tes morts auxquelles un adversaire a participé. */
const hits = (b, name) => (b.died || []).filter((x) => x.by.includes(name)).length;
const kda = (p) => `${p.k}/${p.d}/${p.a}`;
const force = (p) => p.k + 0.4 * p.a - p.d;

const LEAD = 3; // avance à partir de laquelle un adversaire passe devant leur jungler
const HITS = 1; // une participation à ta mort compte comme une élimination d'avance
/** Garde l'état actuel et 3 min d'historique, en mémoire seulement. */
function update(rec, j, me) {
  if (!rec.board) Object.defineProperty(rec, 'board', { value: { t: 0, mates: [], foes: [], hist: [] }, enumerable: false, writable: true });
  if (!me.team) return;
  const b = rec.board; const t = j.gameData.gameTime;
  const { canon } = require('./items');
const map = (p) => ({ name: p.championName, pos: p.position || '', k: p.scores?.kills || 0, d: p.scores?.deaths || 0, a: p.scores?.assists || 0, dead: !!p.isDead, items: (p.items || []).map((i) => canon(i.itemID)) });
  const was = Object.fromEntries((b.foes || []).map((p) => [p.name, p.k + p.a])); const died = me.scores?.deaths || 0;
  b.t = t; b.mates = j.allPlayers.filter((p) => p.team === me.team && p !== me).map(map); b.foes = j.allPlayers.filter((p) => p.team !== me.team).map(map);
  // Qui participe à tes morts : les adversaires dont le score monte au même relevé, comme dans le fil des éliminations.
  b.died ||= []; if (b.deaths != null && died > b.deaths) { const by = b.foes.filter((p) => p.name in was && p.k + p.a > was[p.name]).map((p) => p.name); if (by.length) b.died.push({ t, by }); }
  b.deaths = died;
  b.me = me.championName; b.myKills = me.scores?.kills || 0; b.mine = force({ k: b.myKills, d: me.scores?.deaths || 0, a: me.scores?.assists || 0 }); b.meDead = !!me.isDead; b.role = me.position || ''; b.side = { ORDER: 'blue', CHAOS: 'red' }[me.team] || null;
  b.hist.push({ t, f: Object.fromEntries([...b.mates.map((p) => ['m' + p.name, force(p)]), ...b.foes.map((p) => ['f' + p.name, force(p)])]) });
  while (b.hist.length > 2 && t - b.hist[1].t >= RECENT) b.hist.shift();
}

/** Lignes de tes alliés : écart = force de l'allié (ou du duo) moins celle d'en face. */
function lanes(b) {
  return ['TOP', 'MIDDLE', 'BOTTOM'].map((pos) => {
    const at = (l) => l.filter((p) => LANE[p.pos] === LANE[pos]); const us = at(b.mates); const them = at(b.foes);
    if (!us.length || !them.length) return null;
    const sum = (l) => l.reduce((x, p) => x + force(p), 0);
    return { lane: LANE[pos], us, them, gap: sum(us) - sum(them), foe: [...them].sort((x, y) => force(y) - force(x))[0] };
  }).filter(Boolean);
}

/**
 * Lecture du moment : { now, help, avoid }, chaque champ étant { text, c } ou null.
 * now : avantage ou désavantage du nombre ; help : où ton aide compte ; avoid : où elle coûte cher.
 */
function read(rec, role) {
  const b = rec?.board; if (!b?.mates.length || !b.foes.length || b.t < 120) return null;
  role = b.role || role; // ton rôle réel dans cette partie
  const out = { now: null, help: null, avoid: null };
  const foesDown = b.foes.filter((p) => p.dead).length; const usDown = b.mates.filter((p) => p.dead).length + (b.meDead ? 1 : 0);
  if (!b.meDead) {
    if (foesDown - usDown >= 2) out.now = { edge: foesDown - usDown, text: `${foesDown} adversaires à terre${usDown ? ` contre ${usDown} chez vous` : ''} : moment favorable pour une tourelle ou un objectif.`, c: 'ok' };
    else if (usDown - foesDown >= 2) out.now = { edge: foesDown - usDown, text: `${usDown} alliés à terre${foesDown ? ` contre ${foesDown} en face` : ''} : évite le combat, farm en sécurité.`, c: 'bad' };
  }
  const old = b.hist[0]?.f || {}; const rise = (tag, p) => force(p) - (old[tag + p.name] ?? force(p));
  // Un allié en forme maintenant passe devant un allié qui l'était il y a dix minutes.
  const score = (tag, p) => force(p) + 0.5 * rise(tag, p);
  const fear = (p) => score('f', p) + HITS * hits(b, p.name); const threat = [...b.foes].sort((x, y) => fear(y) - fear(x))[0];
  // Garde le même allié tant qu'un autre ne le dépasse pas nettement : un nom qui change sans cesse ne sert à rien.
  const keep = (p) => score('m', p) + (b.keep === p.name ? 2 : 0);
  const best = [...b.mates].sort((x, y) => keep(y) - keep(x))[0];
  // Le jungler adverse est l'adversaire le plus souvent impliqué dans tes morts avant 14 min. Il s'efface devant un adversaire qui domine nettement.
  // Sur 41 parties rejouées, le lien avec tes morts ne change pas (36 sur 76, contre 37), mais le nom affiché est moins souvent celui d'un adversaire qui pèse peu (32 % du temps, contre 38 %).
  const big = threat.k >= 3 && fear(threat) >= 3 ? threat : null; const active = role === 'JUNGLE' && b.t < LANE_END ? b.foes.find((p) => p.pos === 'JUNGLE' && p.k + 0.5 * p.a >= 1) : null;
  const over = active && big && big !== active && fear(big) - fear(active) >= LEAD; const hunter = over ? null : active;

  const laning = b.t < LANE_END && LANE[role] && role !== 'JUNGLE';
  // En lane, l'adversaire direct est impliqué dans 78 à 92 % des morts avant 14 min, le jungler dans 27 à 39 % seulement.
  // Nommé quand il a pris l'avantage sur toi : c'est là que rejouer le même échange coûte le plus.
  const rival = laning ? b.foes.filter((p) => LANE[p.pos] === LANE[role]).sort((x, y) => force(y) - force(x))[0] : null;

  if (laning) {
    // Mid et support peuvent se déplacer vers une autre lane en avance ; top et ADC restent sur la leur.
    const good = role === 'MIDDLE' || role === 'UTILITY' ? lanes(b).filter((l) => l.lane !== LANE[role] && l.gap >= 1).sort((x, y) => y.gap - x.gap)[0] : null;
    if (good) out.help = { who: good.us, text: `À aider : ${good.lane} (${good.us.map((p) => p.name).join(' et ')}), en avance`, c: 'ok' };
    if (rival && force(rival) - (b.mine || 0) >= 2) out.avoid = { who: [rival], text: `En avance sur ta lane : ${rival.name} (${kda(rival)})`, c: 'bad' };
  } else if (b.t < LANE_END && role === 'JUNGLE') {
    const ls = lanes(b).sort((x, y) => y.gap - x.gap); const lost = [...ls].reverse().find((l) => l.gap <= -3);
    // Une ligne en avance se convertit mieux. Sans avance nulle part, pas de conseil.
    const good = ls.find((l) => l.gap >= 1);
    if (good) out.help = { who: good.us, text: `À aider : ${good.lane} (${good.us.map((p) => p.name).join(' et ')}), en avance`, c: 'ok' };
    if (hunter) out.avoid = { who: [hunter], text: `Jungler adverse actif : ${hunter.name} (${kda(hunter)})`, c: 'bad' };
    else if (lost && !over) out.avoid = { who: [lost.foe], text: `Risqué : ${lost.lane}, ${lost.foe.name} est à ${kda(lost.foe)}`, c: 'bad' };
  } else {
    b.keep = score('m', best) >= 2 ? best.name : null;
    if (b.keep) out.help = { who: [best], text: `À aider : ${best.name} (${kda(best)})${rise('m', best) >= 2 ? ', en pleine forme' : ', ton allié le plus fort'}`, c: 'ok' };
    else if (b.t >= LANE_END) out.help = { text: 'Aucun allié en avance : restez groupés plutôt que seuls', c: 'warn' };
  }
  // Au bot, l'adversaire le plus fort de la carte n'est presque jamais celui qui te tue avant 14 min.
  if (!out.avoid && !(laning && LANE[role] === 'bot') && big) out.avoid = { who: [threat], text: `À éviter seul : ${threat.name} (${kda(threat)})`, c: 'bad' };
  // Morts rapprochées : les deux adversaires les plus présents dans tes morts, et l'allié auprès de qui rester.
  const near = (b.died || []).filter((x) => b.t - x.t <= DANGER);
  if (near.length >= 2) {
    const n = (p) => hits(b, p.name) + near.filter((x) => x.by.includes(p.name)).length;
    const who = [...b.foes].filter((p) => hits(b, p.name) >= 2).sort((x, y) => n(y) - n(x) || score('f', y) - score('f', x)).slice(0, 2);
    if (who.length) {
      const many = near.reduce((s, x) => s + x.by.length, 0) / near.length;
      out.danger = { many: many >= 2.5 }; out.avoid = { who, text: `Te tuent le plus : ${who.map((p) => `${p.name} (${hits(b, p.name)} fois)`).join(' et ')}`, c: 'bad' };
      if (b.keep && !best.dead && b.t >= LANE_END) out.help = { who: [best], stay: true, text: `Reste avec ${best.name} (${kda(best)})`, c: 'ok' }; // même allié que d'habitude : le nom ne saute pas
    }
  }
  return out;
}

module.exports = { hits, update, read, lanes, kda, force };
