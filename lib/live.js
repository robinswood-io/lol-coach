// Enregistre TES données pendant la partie (API officielle du jeu, port 2999) pour l'analyse d'après-partie.
// Les scores des autres joueurs servent au bandeau pendant la partie et ne sont jamais enregistrés.
const fs = require('fs');
const path = require('path');
const lcu = require('./lcu');
const board = require('./board');
const review = require('./review');
const modes = require('./modes');
const { canon } = require('./items');

const conn = () => {
  const [protocol, port] = (process.env.LOL_LIVE || 'https:2999').split(':');
  return { protocol, port: Number(port), password: '' };
};
const file = (dir, id) => path.join(dir, `direct-${Number(id)}.json`);

function read(dir, id) {
  try { return JSON.parse(fs.readFileSync(file(dir, id), 'utf8')); } catch { return null; }
}

/** Ajoute un relevé à l'enregistrement `rec`. Renvoie false si le jeu n'est pas prêt. */
function addSample(rec, j) {
  const a = j?.activePlayer; const t = Math.round(j?.gameData?.gameTime || 0);
  if (!a || a.error || t <= 0) return false;
  const me = (j.allPlayers || []).find((p) => (a.riotId && p.riotId === a.riotId) || (a.summonerName && p.summonerName === a.summonerName));
  if (!me) return false;
  const last = rec.samples[rec.samples.length - 1];
  if (last && t <= last[0]) return false; // pause ou relevé en double
  const have = {};
  for (const i of me.items || []) { const id = canon(i.itemID); have[id] = (have[id] || 0) + (i.count || 1); }
  // Application ouverte en cours de partie : les objets déjà présents ne sont pas des achats datés.
  if (rec.have || t < 120) {
    for (const [id, n] of Object.entries(have)) if (n > (rec.have?.[id] || 0)) rec.buys.push([t, Number(id)]);
  }
  rec.have = have; if (!rec.mode) { const m = modes.of({ gameMode: j.gameData.gameMode, mapId: j.gameData.mapNumber }); rec.mode = m.key; rec.map = m.map; }
  const deaths = me.scores?.deaths || 0;
  if (t <= 840) rec.d14 = deaths; // morts avant 14 min
  // Éliminations de ton équipe : seul le total est lu, comme sur le tableau des scores.
  const team = me.team ? j.allPlayers.filter((p) => p.team === me.team).reduce((x, p) => x + (p.scores?.kills || 0), 0) : 0;
  board.update(rec, j, me);
  rec.clock = { t: j.gameData.gameTime, at: Date.now() }; // pour un compte à rebours fluide entre deux relevés
  const st = a.championStats; const hp = st?.maxHealth > 0 ? Math.round((100 * st.currentHealth) / st.maxHealth) / 100 : 1;
  rec.now = { t, hp, level: a.level || me.level, ka: (me.scores?.kills || 0) + (me.scores?.assists || 0), team, ward: Math.floor(me.scores?.wardScore || 0), gold: Math.round(a.currentGold || 0), cs: me.scores?.creepScore || 0, deaths, dead: !!me.isDead };
  rec.samples.push([t, Math.round(a.currentGold || 0), a.level || me.level, me.scores?.creepScore || 0, me.isDead ? 1 : 0]);
  return true;
}

function newRecord() { return { samples: [], buys: [], have: null }; }

async function sample(dir, id, rec) {
  const j = await lcu.get(conn(), '/liveclientdata/allgamedata', 3000);
  const ok = addSample(rec, j);
  if (ok && rec.samples.length % 6 === 0) save(dir, id, rec);
  return ok;
}
function save(dir, id, rec) { if (rec.samples.length) fs.writeFileSync(file(dir, id), JSON.stringify(rec)); }

/** Résumé utile à l'analyse, ou null si trop peu de relevés. */
function summarize(rec, items) {
  if (!rec || rec.samples.length < 20) return null;
  const s = rec.samples;
  const first = s[0][0]; const end = s[s.length - 1][0];
  let dead = 0;
  for (let i = 1; i < s.length; i++) if (s[i][4]) dead += Math.min(30, s[i][0] - s[i - 1][0]);
  const paid = rec.buys.map(([t, id]) => [t, canon(id)]).filter(([, id]) => (items.byId.get(id)?.cost || 0) > 0);
  const shops = [];
  for (const [t, id] of paid) {
    const cur = shops[shops.length - 1];
    if (cur && t - cur.end <= 40) { cur.end = t; cur.ids.push(id); continue; }
    const before = s.filter((x) => x[0] < t && x[0] >= t - 40).map((x) => x[1]);
    shops.push({ t, end: t, ids: [id], held: before.length ? Math.max(...before) : null });
  }
  const done = paid.find(([, id]) => items.byId.get(id)?.done);
  return {
    suggested: rec.suggested || null, // champions suggérés à la sélection
    from: first, deadSec: dead, deadPct: Math.round((1000 * dead) / Math.max(1, end - first)) / 10,
    firstItem: first < 120 && done ? done[0] : null,
    shops: shops.map(({ t, ids, held }) => ({ t, ids, held })),
    review: review.build(rec, shops, items),
  };
}

module.exports = { read, save, sample, addSample, newRecord, summarize };
