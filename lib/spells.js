// Sorts d'invocateur : la paire la plus adaptée, et son import dans le client si le joueur l'a validé.
// Seuls les deux sorts du joueur changent, jamais son champion. S'il les modifie ensuite, l'application n'y touche plus.
const lcu = require('./lcu');

const ICONS = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/data/spells/icons2d/';
const SPELL = {
  1: ['Purge', 'summoner_boost'], 3: ['Fatigue', 'summoner_exhaust'], 4: ['Saut éclair', 'summoner_flash'], 6: ['Fantôme', 'summoner_haste'], 7: ['Soins', 'summoner_heal'], 11: ['Châtiment', 'summoner_smite'],
  12: ['Téléportation', 'summoner_teleport_new'], 13: ['Clarté', 'summonermana'], 14: ['Embrasement', 'summonerignite'], 21: ['Barrière', 'summonerbarrier'], 32: ['Boule de neige', 'summoner_mark'],
};
const FLASH = 4; const SMITE = 11;
const CHECK = 5000; // délai avant un nouvel essai après un refus
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((x) => b.includes(x));
const show = (ids) => ids.map((id) => ({ id, name: SPELL[id][0], icon: `${ICONS}${SPELL[id][1]}.png` }));

/** Deux sorts connus et différents ; le Châtiment en jungle, et seulement là. */
const fits = (ids, role) => ids?.length === 2 && ids[0] !== ids[1] && ids.every((x) => SPELL[x]) && (!role || (role === 'JUNGLE') === ids.includes(SMITE));

/**
 * Une ou deux paires, la meilleure d'abord : [{ ids, spells, n, share, win }] ; n est absent pour le choix de Riot.
 * world : paires mesurées à ce rôle, déjà classées (stats.spells). riot : paire de la page de runes recommandée.
 */
function choose({ role, riot, world }) {
  const out = (world || []).filter((x) => fits(x.ids, role)).slice(0, 2).map((x) => ({ ids: x.ids, spells: show(x.ids), n: x.n, share: x.share, win: x.win }));
  const base = fits(riot, role) ? riot : role === 'JUNGLE' ? [FLASH, SMITE] : null;
  if (!out.length && base) out.push({ ids: base, spells: show(base) });
  return out;
}

/** Garde chaque sort déjà choisi à sa touche (D ou F) et ne change que l'autre. */
function place(now, want) {
  const [d, f] = now || []; const other = (x) => want.find((y) => y !== x);
  return want.includes(f) ? [other(f), f] : want.includes(d) ? [d, other(d)] : [...want];
}

const start = () => ({ champion: null, choice: null, force: false, last: null, checkAt: 0, status: 'idle', error: null });
/** Paire suivie : celle que le joueur a choisie pour ce champion, sinon la première. */
const chosen = (s, list) => list.find((x) => x.ids.join('-') === s.choice) || list[0];

/** Les deux sorts du joueur dans une sélection, dans l'ordre des touches D et F. */
function mine(session) {
  const p = session?.myTeam?.find((x) => x.cellId === session.localPlayerCellId); const l = [Number(p?.spell1Id), Number(p?.spell2Id)];
  return l.every((x) => x > 0) ? l : null;
}

/** À appeler à chaque relevé de la sélection. now : sorts actuels ; ready : champion verrouillé et rôle connu ; auto : import validé pour toutes les parties. */
async function follow(conn, s, { champion, list, now, ready, auto }, at = Date.now()) {
  if (s.champion !== champion) { Object.assign(s, { champion, choice: null, force: false, last: null }); if (s.status !== 'edited') s.status = 'idle'; }
  if (!list?.length || !(s.force || (auto && ready))) { if (s.status !== 'edited') s.status = 'idle'; return s; }
  if (s.status === 'edited') return s;
  if (s.last && now && !same(now, s.last)) { s.status = 'edited'; return s; }
  const want = chosen(s, list).ids;
  if (same(now, want)) { Object.assign(s, { status: 'ok', last: want, error: null }); return s; }
  if (s.status === 'error' && at - s.checkAt < CHECK) return s;
  s.checkAt = at;
  try {
    await lcu.writeSpells(conn, place(now, want));
    if (!same(mine(await lcu.get(conn, '/lol-champ-select/v1/session', 3000)), want)) throw new Error('League n’a pas gardé les sorts');
    Object.assign(s, { status: 'ok', last: want, error: null });
  } catch (e) { s.status = 'error'; s.error = e.message; }
  return s;
}

module.exports = { SPELL, choose, place, start, follow, mine };
