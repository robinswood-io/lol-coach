// Faux client LoL pour la démo et les tests : mêmes adresses et mêmes formats que le vrai, données inventées.
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROLES = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
const LANE = { TOP: [2000, 12500], JUNGLE: [6000, 4000], MIDDLE: [7400, 7400], BOTTOM: [12500, 2000], UTILITY: [12300, 1900] };
const CSM = { TOP: 6.6, JUNGLE: 5.4, MIDDLE: 6.8, BOTTOM: 7.2, UTILITY: 1 };

function rng(seed) { let s = seed; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; }

function makeGame(data, id, date, mine, opp, r, force) {
  const by = (n) => data.champs.find((c) => c.name === n).id;
  const fill = { TOP: ['Ornn', 'Garen'], JUNGLE: ['Lee Sin', 'Vi'], BOTTOM: ['Jinx', 'Caitlyn'], UTILITY: ['Thresh', 'Lulu'] };
  const win = force ? force.win : r() < mine.wr;
  const dur = 1500 + Math.floor(r() * 700);
  const mins = Math.floor(dur / 60);
  const parts = []; const pf = {}; const ME = 3;
  for (let i = 0; i < 10; i++) {
    const role = ROLES[i % 5]; const blue = i < 5; const pid = i + 1;
    const champ = role === 'MIDDLE' ? by(blue ? mine.name : opp) : by(fill[role][blue ? 0 : 1]);
    const up = blue === win;
    const csm = CSM[role] * (0.88 + r() * 0.24) * (pid === ME && !win ? 0.82 : 1);
    pf[pid] = { role, csm, gpm: (role === 'UTILITY' ? 270 : 390) * (up ? 1.08 : 0.95) * (0.95 + r() * 0.1) };
    parts.push({ participantId: pid, teamId: blue ? 100 : 200, championId: champ, spell1Id: 4, spell2Id: role === 'JUNGLE' ? 11 : 14,
      stats: { win: up, perk0: r() < 0.6 ? 8112 : 8229, perkPrimaryStyle: 8100, perkSubStyle: 8000, kills: 0, deaths: 0, assists: 0, totalMinionsKilled: Math.round(role === 'JUNGLE' ? 25 : csm * mins), neutralMinionsKilled: Math.round(role === 'JUNGLE' ? csm * mins - 25 : 4),
        goldEarned: Math.round(pf[pid].gpm * mins), totalDamageDealtToChampions: Math.round((role === 'UTILITY' ? 250 : 620) * mins * (0.7 + r() * 0.6)),
        visionScore: Math.round((role === 'UTILITY' ? 2 : 0.65) * mins * (0.7 + r() * 0.5)), visionWardsBoughtInGame: Math.floor(r() * 3), physicalDamageTaken: 16000, magicalDamageTaken: 7000, trueDamageTaken: 900, totalDamageTaken: 23900, damageSelfMitigated: 15000, timeCCingOthers: Math.round(r() * 30), wardsPlaced: 8, wardsKilled: Math.floor(r() * 4), damageDealtToObjectives: 9000, item0: 3157, item1: 3115, item2: 3047, damageDealtToTurrets: Math.round(r() * 5000), gameEndedInEarlySurrender: false },
      timeline: { lane: 'NONE', role: 'NONE' } });
  }
  const events = [];
  const kill = (t, killer, victim, assists) => {
    const z = [[2000, 12000], [7400, 7400], [12000, 2200], [5000, 9800], [10000, 5000], [9800, 10800], [4200, 6800]][Math.floor(r() * 7)];
    events.push({ type: 'CHAMPION_KILL', timestamp: t, killerId: killer, victimId: victim, assistingParticipantIds: assists, position: { x: Math.round(z[0] + r() * 900), y: Math.round(z[1] + r() * 900) } });
    parts[killer - 1].stats.kills++; parts[victim - 1].stats.deaths++; assists.forEach((a) => parts[a - 1].stats.assists++);
  };
  for (let k = 0; k < 34; k++) {
    const blueKills = r() < (win ? 0.62 : 0.38); const t = Math.floor((180 + r() * (dur - 240)) * 1000);
    const a = 1 + Math.floor(r() * 5); const v = 1 + Math.floor(r() * 5); const as = (a % 5) + 1;
    kill(t, blueKills ? a : a + 5, blueKills ? v + 5 : v, r() < 0.65 ? [blueKills ? as : as + 5] : []);
  }
  for (const [t, type] of [[420, 'DRAGON'], [560, 'HORDE'], [800, 'DRAGON'], [960, 'RIFTHERALD'], [1180, 'DRAGON'], [1420, 'BARON_NASHOR']]) {
    const blue = r() < (win ? 0.7 : 0.3);
    events.push({ type: 'ELITE_MONSTER_KILL', timestamp: t * 1000, monsterType: type, killerId: blue ? 2 : 7, assistingParticipantIds: blue && r() < 0.5 ? [3, 4, 8] : [] });
    if (!blue && r() < 0.4) kill((t - 35) * 1000, 7, ME, [8]);
  }
  const frames = [];
  for (let m = 0; m <= mins; m++) {
    const participantFrames = {};
    for (let i = 1; i <= 10; i++) {
      const c = pf[i]; const [x, y] = LANE[c.role]; const j = c.role === 'JUNGLE';
      const n = Math.round(Math.max(0, m - 1.3) * c.csm);
      participantFrames[i] = { participantId: i, position: { x: x + r() * 400, y: y + r() * 400 }, currentGold: Math.round(((m * 370) % 1700) + r() * 200), totalGold: 500 + Math.round(c.gpm * Math.max(0, m - 1) * (0.94 + r() * 0.12)), xp: m * 520 + Math.round(r() * 300), level: Math.min(18, 1 + Math.floor(m * 0.7)), minionsKilled: j ? 0 : n, jungleMinionsKilled: j ? n : 0 };
    }
    frames.push({ timestamp: m * 60000, participantFrames, events: events.filter((e) => Math.floor(e.timestamp / 60000) === m) });
  }
  const g = { gameId: id, gameCreation: date, gameDuration: dur, mapId: 11, queueId: 420, gameMode: 'CLASSIC', gameType: 'MATCHED_GAME', participants: parts,
    participantIdentities: parts.map((p) => ({ participantId: p.participantId, player: { puuid: p.participantId === ME ? 'demo-puuid' : `x${p.participantId}` } })) };
  return { g, tl: { frames } };
}

const perk = (id, name, file, styleId, slotType = 'kMixedRegularSplashable') => ({ id, name, styleId, slotType, iconPath: `/lol-game-data/assets/v1/perk-images/${file}.png` });
const D = 'Styles/Domination/'; const SHARDS = [perk(5008, 'Force adaptative', 'StatMods/StatModsAdaptiveForceIcon', 5000, 'kStatMod'), perk(5001, 'PV croissants', 'StatMods/StatModsHealthScalingIcon', 5000, 'kStatMod')];
const MINOR = [perk(8143, 'Ruée offensive', `${D}SuddenImpact/SuddenImpact`, 8100), perk(8140, 'Souvenirs épouvantables', `${D}GrislyMementos/GrislyMementos`, 8100), perk(8135, 'Chasseur de trésors', `${D}TreasureHunter/TreasureHunter`, 8100), perk(9111, 'Triomphe', 'Styles/Precision/Triumph', 8000), perk(8014, 'Coup de grâce', 'Styles/Precision/CoupDeGrace/CoupDeGrace', 8000)];
const PAGES = [perk(8128, 'Moisson noire', `${D}DarkHarvest/DarkHarvest`, 8100, 'kKeyStone'), perk(8112, 'Électrocution', `${D}Electrocute/Electrocute`, 8100, 'kKeyStone')].map((k) => ({ keystone: k, perks: [k, ...MINOR, ...SHARDS], primaryPerkStyleId: 8100, secondaryPerkStyleId: 8000, summonerSpellIds: [4, 14] }));

async function start(data, dir) {
  const r = rng(42);
  const by = (n) => data.champs.find((c) => c.name === n).id;
  const mine = [{ name: 'Ahri', wr: 0.62 }, { name: 'Ahri', wr: 0.62 }, { name: 'Syndra', wr: 0.48 }, { name: 'Orianna', wr: 0.55 }, { name: 'Yasuo', wr: 0.38 }, { name: 'Malzahar', wr: 0.58 }];
  const opps = ['Zed', 'Lux', 'Sylas', 'Viktor', 'Zed', 'Annie'];
  const games = new Map();
  const mk = (id, date, force) => games.set(id, makeGame(data, id, date, mine[Math.floor(r() * mine.length)], opps[Math.floor(r() * opps.length)], r, force));
  for (let i = 0; i < 45; i++) mk(1000 + i, Date.now() - (46 - i) * 9 * 3600e3);
  let lad = 1236; let [won, lost] = [66, 61]; const DIV = ['IV', 'III', 'II', 'I']; // place dans la ligue Or, puis bilan
  const rank = () => ({ tier: 'GOLD', division: DIV[Math.floor((lad - 1200) / 100)], leaguePoints: lad % 100, wins: won, losses: lost });
  const move = (win) => { lad = Math.max(1200, Math.min(1599, lad + (win ? 24 : -17))); if (win) won++; else lost++; };
  const lpPoint = (at) => { const x = rank(); return { at, tier: x.tier, division: x.division, lp: x.leaguePoints, w: won, l: lost }; };
  const first = Math.min(...[...games.values()].map((x) => x.g.gameCreation)); const lps = [lpPoint(first - 3600e3)];
  for (const { g } of games.values()) { move(g.participants[2].stats.win); lps.push(lpPoint(g.gameCreation + 1000 * g.gameDuration + 90e3)); }
  let nextId = 2000; const ARAM = process.env.DEMO_MODE === 'ARAM';
  if (ARAM) for (const x of [...games.values()].slice(-12)) Object.assign(x.g, { mapId: 12, queueId: 450, gameMode: 'ARAM' });

  // Déroulé de la sélection : [seconde, action]
  const seq = [
    [0, 'PLANNING', 'intent'], [6, 'BAN_PICK', 'ban'], [14, 'BAN_PICK', 'bans'], [17, 'BAN_PICK', 'e', 'BOTTOM', 'Caitlyn'], [21, 'BAN_PICK', 'a', 'JUNGLE', 'Lee Sin'], [23, 'BAN_PICK', 'a', 'BOTTOM', 'Jinx'],
    [27, 'BAN_PICK', 'e', 'MIDDLE', 'Zed'], [29, 'BAN_PICK', 'e', 'JUNGLE', 'Vi'], [32, 'BAN_PICK', 'a', 'TOP', 'Garen'], [34, 'BAN_PICK', 'pick'], [54, 'BAN_PICK', 'lock'],
    [58, 'FINALIZATION', 'e', 'TOP', 'Ornn'], [60, 'FINALIZATION', 'e', 'UTILITY', 'Lulu'],
  ];
  const T = { select: 68, game: 76, end: 100 };
  let t0 = Date.now();
  let phase = 'ChampSelect';
  let playing = null; let duo = [12, 4]; // sorts du joueur : Téléportation sur D, Saut éclair sur F
  function clockTick() {
    const t = (Date.now() - t0) / 1000;
    if (t < T.select) phase = 'ChampSelect';
    else if (t < T.game) { phase = 'InProgress'; playing ||= nextId++; }
    else if (t < T.end) {
      phase = t < T.game + 3 ? 'WaitingForStats' : 'EndOfGame';
      if (t > T.game + 4 && playing && !games.has(playing)) { mk(playing, Date.now() - 1800e3, { win: false }); if (!ARAM) move(false); if (ARAM) Object.assign(games.get(playing).g, { mapId: 12, queueId: 450, gameMode: 'ARAM' }); }
    } else { t0 = Date.now(); playing = null; phase = 'ChampSelect'; }
    return t;
  }
  function session() {
    const t = clockTick(); const past = seq.filter((s) => s[0] <= t); const did = (k) => past.some((s) => s[2] === k);
    const pos = { TOP: 'top', JUNGLE: 'jungle', MIDDLE: 'middle', BOTTOM: 'bottom', UTILITY: 'utility' };
    const slot = (k, role) => { const s = past.find((x) => x[2] === k && x[3] === role); return s ? by(s[4]) : 0; };
    const cur = past[past.length - 1]; const nextStep = [14, 34, 54, T.select].find((x) => x > t) || T.select;
    return {
      localPlayerCellId: 2, benchEnabled: ARAM, benchChampions: ARAM ? ['Lux', 'Garen', 'Ziggs', 'Jinx'].map((n) => ({ championId: by(n) })) : [],
      myTeam: ROLES.map((role, i) => ({ cellId: i, assignedPosition: ARAM ? '' : pos[role], championId: role === 'MIDDLE' ? (did('lock') ? by('Ahri') : 0) : slot('a', role), championPickIntent: role === 'MIDDLE' ? by('Yasuo') : 0, ...(role === 'MIDDLE' ? { spell1Id: duo[0], spell2Id: duo[1] } : {}) })),
      theirTeam: ROLES.map((role, i) => ({ cellId: i + 5, assignedPosition: '', championId: slot('e', role) })),
      bans: did('bans') ? { myTeamBans: [by('Yone'), by('Darius')], theirTeamBans: [by('Orianna'), by('Katarina')] } : { myTeamBans: [], theirTeamBans: [] },
      actions: [[{ actorCellId: 2, type: 'ban', championId: did('bans') ? by('Yone') : 0, completed: did('bans'), isInProgress: did('ban') && !did('bans') }],
        [{ actorCellId: 2, type: 'pick', championId: 0, completed: did('lock'), isInProgress: did('pick') && !did('lock') }]],
      timer: { phase: cur[1], adjustedTimeLeftInPhase: Math.max(0, (nextStep - t) * 1000), totalTimeInPhase: 30000, isInfinite: false },
    };
  }
  const routes = [
    [/current-summoner$/, () => ({ puuid: 'demo-puuid', gameName: 'Invocateur Démo', summonerLevel: 214 })],
    [/champion-mastery$/, () => [['Ahri', 412000], ['Syndra', 96000], ['Orianna', 88000], ['Yasuo', 150000], ['Malzahar', 41000], ['Lux', 60000], ['Annie', 12000]].map(([n, p]) => ({ championId: by(n), championPoints: p }))],
    [/current-ranked-stats$/, () => ({ queueMap: { RANKED_SOLO_5x5: rank() } })],
    [/region-locale$/, () => ({ region: 'EUW' })],
    [/gameflow-phase$/, () => { clockTick(); return phase; }],
    [/lol-gameflow\/v1\/session$/, () => ({ map: ARAM ? { id: 12, gameMode: 'ARAM' } : { id: 11, gameMode: 'CLASSIC' }, gameData: { gameId: playing, playerChampionSelections: [{ puuid: 'demo-puuid', championId: by('Ahri') }] } })],
    [/recommended-pages\/champion\/(\d+)\//, (m) => PAGES.map((x, i) => ({ ...x, recommendationId: `demo-${m[1]}-${i}`, recommendationChampionId: +m[1] }))],
    [/lol-perks\/v1\/(styles|perks)$/, (m) => require('./perks.json')[m[1]]],
    [/champ-select\/v1\/session$/, session],
    [/pickable-champion-ids$/, () => data.champs.map((c) => c.id)],
    [/matches\?begIndex=(\d+)&endIndex=(\d+)$/, (m) => ({ games: { games: [...games.values()].map((x) => x.g).sort((a, b) => b.gameCreation - a.gameCreation).slice(+m[1], +m[2] + 1).map((g) => ({ gameId: g.gameId })) } })],
    [/v1\/games\/(\d+)$/, (m) => games.get(+m[1])?.g],
    [/game-timelines\/(\d+)$/, (m) => games.get(+m[1])?.tl],
  ];
  // Données en jeu : même format que l'API locale du jeu, temps accéléré.
  routes.push([/liveclientdata\/allgamedata$/, () => {
    const t = ((Date.now() - t0) / 1000 - T.select) * 90;
    if (t <= 0 || phase !== 'InProgress') return undefined;
    const itemsNow = [[60, 1056], [320, 3802], [560, 3157]].filter((x) => t > x[0]).map((x) => ({ itemID: x[1], count: 1 }));
    return { activePlayer: { riotId: 'Demo#1', currentGold: Math.round((t * 6) % 1500), level: 5 }, gameData: ARAM ? { gameTime: t, gameMode: 'ARAM', mapNumber: 12 } : { gameTime: t }, allPlayers: [['Zed', 'MIDDLE', 6], ['Vi', 'JUNGLE', 2], ['Caitlyn', 'BOTTOM', 1]].map(([championName, position, kills]) => ({ riotId: championName, championName, position, team: 'CHAOS', scores: { kills, deaths: 1, assists: 1 } })).concat([['Garen', 'TOP', 1], ['Lee Sin', 'JUNGLE', 3]].map(([championName, position, kills]) => ({ riotId: championName, championName, position, team: 'ORDER', scores: { kills, deaths: 1, assists: 1 } })), [{ riotId: 'Demo#1', championName: 'Ahri', position: 'MIDDLE', team: 'ORDER', isDead: t % 300 < 40, items: itemsNow, scores: { creepScore: Math.round(t / 9), deaths: t > 300 ? 1 : 0 } }]) };
  }]);
  const srv = http.createServer((req, res) => {
    if (req.method === 'PATCH' && /session\/my-selection$/.test(req.url)) { let b = ''; req.on('data', (x) => { b += x; }); req.on('end', () => { const o = JSON.parse(b); duo = [o.spell1Id, o.spell2Id]; res.writeHead(204); res.end(); }); return; }
    for (const [re, fn] of routes) {
      const m = req.url.match(re); if (!m) continue;
      const o = fn(m); if (o === undefined) break;
      res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(o));
    }
    res.writeHead(404); return res.end('{}');
  });
  await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); });
  process.env.LOL_LIVE = `http:${srv.address().port}`;
  const file = path.join(dir, 'lockfile');
  fs.writeFileSync(file, `LeagueClient:1:${srv.address().port}:demo:http`);
  // Repart d'un historique propre à chaque démo.
  for (const f of ['parties', 'objectif']) fs.rmSync(path.join(dir, `${f}-demo-puuid.json`), { force: true });
  for (const f of fs.readdirSync(dir)) if (/^direct-\d+\.json$/.test(f)) fs.rmSync(path.join(dir, f));
  fs.writeFileSync(path.join(dir, 'lp-demo-puuid.json'), JSON.stringify({ version: 1, points: lps }));
  return file;
}

module.exports = { start, makeGame, rng };
