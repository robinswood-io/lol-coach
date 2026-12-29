// Fausse API Riot pour les tests et la démonstration : parties inventées, aucune clé réelle.
const http = require('http');
const { ROLES } = require('../lib/stats');
const { rng } = require('./mock-client');

/** Une partie au format de Riot. Les noms et identifiants valent SECRET : ils ne doivent se retrouver nulle part. */
function riotMatch(n, { version = '16.24.712.3344', queueId = 420, gameDuration = 1800, early = false, noRole = false } = {}) {
  const r = rng(n + 1); const win = r() < 0.5;
  return { metadata: { matchId: `EUW1_${n}` }, info: { gameVersion: version, queueId, gameDuration, teams: [{ bans: [{ championId: 11 }] }, { bans: [{ championId: -1 }] }],
    participants: Array.from({ length: 10 }, (_, i) => ({ puuid: `SECRET-${n}-${i}`, riotIdGameName: 'SECRET', championId: 1 + (i % 5) * 10 + Math.floor(r() * 3) + (i > 4 ? 3 : 0), teamPosition: noRole && i === 3 ? '' : ROLES[i % 5], teamId: i < 5 ? 100 : 200, win: i < 5 === win, gameEndedInEarlySurrender: early,
      perks: { styles: [{ style: 8000, selections: [{ perk: 8010 }] }, { style: 8400, selections: [] }] }, summoner1Id: 11, summoner2Id: 4, item0: 3071, item1: 0, item2: 0, item3: 0, item4: 0, item5: 0, item6: 3340, kills: 1, deaths: 2, assists: 3, totalMinionsKilled: 10, neutralMinionsKilled: 100, goldEarned: 9000, visionScore: 12, totalDamageDealtToChampions: 8000 })) } };
}

/** 3 pages de 30 joueurs ; joueurs voisins : parties en commun. hook(url, numéro, clé) peut répondre à la place. */
async function start({ hook = () => null, limits = '20:1,100:120', version } = {}) {
  const calls = []; const srv = http.createServer((q, r) => {
    const [, host, ...rest] = q.url.split('/'); const url = `/${rest.join('/')}`; const key = q.headers['x-riot-token']; calls.push({ host, url, key });
    const out = (o, code = 200, h = {}) => { r.writeHead(code, { 'Content-Type': 'application/json', 'X-App-Rate-Limit': limits, ...h }); r.end(JSON.stringify(o)); };
    const h = hook(url, calls.length, key); if (h) return out(h.body ?? {}, h.code || 200, h.headers);
    let m = /entries\/RANKED_SOLO_5x5\/(\w+)\/(\w+)\?page=(\d+)/.exec(url);
    if (m) { const p = Number(m[3]); const off = ROLES.length * 1000 * ['I', 'II', 'III', 'IV'].indexOf(m[2]); return out(p > 3 ? [] : Array.from({ length: 30 }, (_, i) => ({ puuid: `P${off + p * 100 + i}`, inactive: i === 0 }))); }
    m = /by-puuid\/P(\d+)\/ids\?.*count=(\d+)/.exec(url); if (m) return out(Array.from({ length: Number(m[2]) }, (_, i) => `EUW1_${Number(m[1]) * 4 + i}`));
    m = /matches\/EUW1_(\d+)$/.exec(url); return m ? out(riotMatch(Number(m[1]), { version })) : out({}, 404);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { calls, base: `http://127.0.0.1:${srv.address().port}`, close: () => { srv.close(); srv.closeAllConnections?.(); } };
}

module.exports = { start, riotMatch };
