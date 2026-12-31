// node --test test/   (utilise les données de champions en cache de la démo, ou les télécharge)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const champions = require('../lib/champions');
const { buildProfile, readSession, recommend } = require('../lib/recommend');
const { analyzeGame, zoneOf, asBlue } = require('../lib/analyze');
const { advise, adviseField, profile } = require('../lib/coach');
const itemData = require('../lib/items');
const live = require('../lib/live');
const goals = require('../lib/goals');
const runes = require('../lib/runes');
const overlay = require('../lib/overlay');
const missions = require('../lib/missions');
const board = require('../lib/board');
const buy = require('../lib/buy');
const band = require('../lib/band');
const review = require('../lib/review');
const gank = require('../lib/gank');
const clear = require('../lib/clear');
const roles = require('../lib/roles');
const modes = require('../lib/modes');
const { FADE, fadeLevel, fadeOff } = require('../public/fade');
const { makeGame, rng } = require('../demo/mock-client');

const dir = path.join(__dirname, '..', 'data-demo');
let data; let items; const id = (n) => data.champs.find((c) => c.name === n).id;
test.before(async () => { fs.mkdirSync(dir, { recursive: true }); data = await champions.load(dir); items = await itemData.load(dir, data.version); });

const session = (o = {}) => ({
  localPlayerCellId: 0, timer: { phase: 'BAN_PICK' }, bans: { myTeamBans: [], theirTeamBans: [] },
  myTeam: [{ cellId: 0, assignedPosition: 'middle', championId: 0 }], theirTeam: [],
  actions: [[{ actorCellId: 0, type: 'pick', isInProgress: true, completed: false }]], ...o,
});
const game = (championId, opponentId, win) => ({ mapId: 11, championId, opponentId, win, role: 'MIDDLE' });

test('rôles : une composition classique est bien répartie', () => {
  const c = ['Jinx', 'Garen', 'Thresh', 'Ahri', 'Lee Sin'].map((n) => data.byId.get(id(n)));
  assert.deepEqual(champions.assignRoles(c), ['BOTTOM', 'TOP', 'UTILITY', 'MIDDLE', 'JUNGLE']);
});

test('recommandation : jamais un champion banni, pris ou indisponible', () => {
  const s = session({ bans: { myTeamBans: [id('Ahri')], theirTeamBans: [] }, theirTeam: [{ cellId: 5, championId: id('Zed') }] });
  const mastery = ['Ahri', 'Zed', 'Syndra', 'Orianna', 'Lux', 'Annie'].map((n) => ({ championId: id(n), championPoints: 100000 }));
  const r = recommend(readSession(s, data), { profile: buildProfile([], mastery), data, pickable: data.champs.map((c) => c.id).filter((x) => x !== id('Lux')) });
  const names = r.picks.map((p) => p.name);
  assert.equal(r.opponent.name, 'Zed');
  for (const n of ['Ahri', 'Zed', 'Lux']) assert.ok(!names.includes(n), n);
  assert.ok(names.includes('Syndra'));
});

test('recommandation : tes résultats et ton matchup changent le classement', () => {
  const games = [];
  for (let i = 0; i < 12; i++) { games.push(game(id('Syndra'), id('Zed'), i < 3), game(id('Orianna'), id('Zed'), i < 9)); }
  const mastery = ['Syndra', 'Orianna', 'Lux'].map((n) => ({ championId: id(n), championPoints: 50000 }));
  const p = buildProfile(games, mastery);
  const r = recommend(readSession(session(), data), { profile: p, data });
  const pos = (n) => r.picks.findIndex((x) => x.name === n);
  assert.ok(pos('Orianna') < pos('Syndra') || pos('Syndra') === -1);
});

test('sélection : état verrouillé, ban et ARAM', () => {
  const act = (type, done) => [[{ actorCellId: 0, type, isInProgress: !done, completed: done }]];
  assert.equal(readSession(session({ actions: act('ban', false) }), data).step, 'ban');
  assert.equal(readSession(session({ actions: act('pick', true) }), data).step, 'locked');
  const st = readSession(session({ benchEnabled: true, benchChampions: [{ championId: id('Lux') }], myTeam: [{ cellId: 0, assignedPosition: '', championId: id('Garen') }] }), data);
  const r = recommend(st, { profile: buildProfile([], [], 12), data });
  assert.deepEqual(r.picks.map((p) => p.name).sort(), ['Garen', 'Lux']);
});

test('décompte : corrigé du retard de la session', () => {
  const t = readSession(session({ timer: { phase: 'BAN_PICK', adjustedTimeLeftInPhase: 20000, internalNowInEpochMs: Date.now() - 5000 } }), data).timer;
  assert.ok(Math.abs(t.left - 15000) < 200);
});

test('analyse : chiffres exacts, rôle détecté, aucun nom de joueur', () => {
  const { g, tl } = makeGame(data, 1, Date.now(), { name: 'Ahri', wr: 0.5 }, 'Zed', rng(7), { win: false });
  const a = analyzeGame(g, tl, 3, data); const s = g.participants[2].stats;
  assert.equal(a.role, 'MIDDLE'); assert.equal(a.opponentId, id('Zed'));
  assert.equal(a.d, tl.frames.flatMap((f) => f.events).filter((e) => e.type === 'CHAMPION_KILL' && e.victimId === 3).length);
  assert.equal(a.m.gd10, tl.frames[10].participantFrames[3].totalGold - tl.frames[10].participantFrames[8].totalGold);
  const tk = g.participants.slice(0, 5).reduce((t, p) => t + p.stats.kills, 0);
  assert.equal(a.m.kp, Math.round(100 * (s.kills + s.assists) / tk));
  assert.ok(!JSON.stringify(a).includes('puuid'));
  assert.ok(advise(a, []).bad.every((x) => x.title && x.fact && x.tip));
  assert.equal(a.opp.cs10, tl.frames[10].participantFrames[8].minionsKilled);
});

test('conseils : adaptés à la jungle', () => {
  const base = { csMin: 6, kp: 55, visionMin: 1, dmgShare: 20, earlyTake: 4, earlyDeaths: 1, deaths: 4, controlWards: 2, heldHigh: 5 };
  const death = (t, zone) => ({ t, zone, foes: 1, deep: false });
  const g = { build: {}, role: 'JUNGLE', win: false, d: 8, duration: 1800, deaths: [death(300000, 'river'), death(420000, 'top')], opp: base, worst: { from: 5, to: 9, loss: -1200, deaths: 1, obj: [] },
    m: { csMin: 4, gd10: -900, csd10: -20, xpd10: -500, earlyTake: 0, earlyDeaths: 2, solo: 2, kp: 20, visionMin: 0.4, controlWards: 0, wards: 3, wardsKilled: 0, heldHigh: 40, dmgShare: 5, goldShare: 18, deathsMin: 0.27, epicTeam: 0, epicMe: 0, epicLost: 4, epicSeen: 0, epicRate: 0 } };
  const { bad } = advise(g, []);
  assert.ok(bad.some((x) => x.title === 'Aucune balise de contrôle'));
  for (const b of bad) assert.doesNotMatch(b.tip, /ta tourelle|ta vague|ta lane\.|perds la lane/, b.title);
  // Présence en combat : la période nommée est vraiment la plus faible, chiffres à l'appui.
  const kp = (early, late, o = {}) => advise({ ...g, m: { ...g.m, earlyTake: early }, toll: { me: 8, team: 25, foe: 30, early: { me: 2, team: 8, foe: 15 } }, takes: [...Array(early).fill({ t: 300000 }), ...Array(late).fill({ t: 1200000 })], ...o }, []).bad.find((x) => x.id === 'kp');
  assert.match(kp(2, 6).tip, /surtout en début de partie/); assert.match(kp(2, 6).fact, /Avant 14 min : 13 % ; ensuite : 40 %\./); assert.match(kp(6, 1).tip, /surtout après 14 min/); assert.doesNotMatch(kp(3, 4).tip, /surtout/); assert.match(kp(3, 4).fact, /20 % ; ensuite : 27 %/);
  for (const o of [{ toll: undefined }, { takes: undefined }, { toll: { me: 8, team: 25, foe: 17, early: { me: 2, team: 8, foe: 15 } } }]) { assert.doesNotMatch(kp(2, 1, o).tip, /surtout/); assert.doesNotMatch(kp(2, 1, o).fact, /Avant 14 min|NaN/); } // trop peu d'éliminations pour comparer
});

test('carte : zones et changement de côté', () => {
  assert.equal(zoneOf({ x: 1500, y: 9000 }, 100), 'top'); assert.equal(zoneOf({ x: 10200, y: 4800 }, 100), 'river');
  assert.equal(zoneOf({ x: 4800, y: 7600 }, 100), 'ownJungle'); assert.equal(zoneOf({ x: 4800, y: 7600 }, 200), 'enemyJungle');
  assert.equal(zoneOf({ x: 500, y: 500 }, 200), 'enemyBase');
  const [x, y] = asBlue({ x: 2300, y: 12800 }, 200); assert.equal(zoneOf({ x, y }, 100), 'top');
});

test('profil : écart net seulement s’il est régulier et sur assez de parties', () => {
  const mk = (a, b) => ({ role: 'JUNGLE', championId: 1, win: true, duration: 1800, d: 1, deaths: [], build: {}, m: { controlWards: a, kp: 50 }, opp: { controlWards: b, kp: 50 } });
  const weak = (l) => profile(l).weak.map((r) => r.key);
  assert.deepEqual(weak(Array.from({ length: 12 }, (_, i) => mk(0, 1 + (i % 3)))), ['controlWards']);
  assert.deepEqual(weak(Array.from({ length: 12 }, (_, i) => mk(i % 2 ? 0 : 4, 2))), []);
  assert.deepEqual(weak(Array.from({ length: 4 }, () => mk(0, 3))), []);
  assert.equal(profile([]), null);
});

test('relevés en partie : achats, or gardé, temps mort', () => {
  const rec = live.newRecord();
  const at = (t, gold, ids, dead) => ({ activePlayer: { riotId: 'A#1', currentGold: gold, level: 3 }, gameData: { gameTime: t }, allPlayers: [{ riotId: 'B#1', items: [{ itemID: 3047 }] }, { riotId: 'A#1', isDead: dead, items: ids.map((itemID) => ({ itemID, count: 1 })), scores: { creepScore: 1 } }] });
  for (let t = 10; t <= 600; t += 10) live.addSample(rec, at(t, t < 300 ? t * 5 : 50, t < 300 ? [2055] : [2055, 3157], t > 500));
  const s = live.summarize(rec, items);
  assert.equal(s.firstItem, 300); assert.equal(s.deadSec, 100);
  assert.deepEqual(s.shops.map((x) => [x.t, x.held]), [[10, null], [300, 1450]]);
  assert.ok(!JSON.stringify(rec).includes('3047') && !JSON.stringify(rec).includes('#1'));
  assert.equal(live.addSample(live.newRecord(), { errorCode: 'RESOURCE_NOT_FOUND' }), false);
});

test('objectif : choisi, compté après son choix, validé après 3 réussites de suite', () => {
  const mk = (i, early, wards = 0, o = {}) => ({ gameId: i, date: i, role: 'JUNGLE', duration: 1800, m: { earlyDeaths: early, controlWards: wards }, ...o });
  const prof = () => ({ role: 'JUNGLE', trends: { items: [{ id: 'early', tip: 'x' }, { id: 'earlyDeaths', tip: 'a' }, { id: 'control', tip: 'b' }] } });
  let games = Array.from({ length: 8 }, (_, i) => mk(8 - i, 3));
  const add = (g) => { games = [g, ...games]; goals.update(st, games, prof); };
  const st = goals.update(goals.empty(), games, prof);
  assert.equal(st.goal.id, 'earlyDeaths'); assert.equal(st.goal.target, 1); assert.equal(st.log.length, 0);
  add(mk(9, 1)); add(mk(10, 0)); add(mk(11, 2)); assert.equal(goals.view(st, games).current.streak, 0);
  add(mk(12, 0)); add(mk(13, 0, 0, { role: 'TOP' })); add(mk(14, 1)); assert.equal(goals.view(st, games).current.streak, 2);
  goals.update(st, games, prof); assert.equal(st.log.length, 5); // rejouer la mise à jour ne compte rien deux fois
  add(mk(15, 1)); assert.equal(st.done.length, 1); assert.equal(st.goal.id, 'control'); assert.equal(goals.view(st, games).current.played, 0);
  assert.equal(goals.resultOf(st, 15).ok, true); assert.equal(goals.resultOf(st, 13), null);
  add(mk(16, 5, 1, { duration: 900 })); assert.equal(goals.view(st, games).current.played, 0); // partie trop courte pour juger
  goals.skip(st, games, prof()); assert.notEqual(st.goal?.id, 'control');
});

test('objectif : les libellés existent pour chaque palier', () => {
  for (const d of Object.values(goals.GOALS)) for (const l of [].concat(...Object.values(Array.isArray(d.levels) ? { a: d.levels } : d.levels))) for (const v of [0, 1, 2]) assert.doesNotMatch(d.title(l) + d.val(v) + d.tip, /undefined|NaN/);
});

test('mise à jour : vérifiée, liste fermée, version comparée', async () => {
  const up = require('../lib/update'); const zlib = require('zlib'); const os = require('os'); const http = require('http'); const sha = (b) => 'sha256:' + require('crypto').createHash('sha256').update(b).digest('hex');
  assert.ok(up.newer('v1.10.0', '1.9.9')); assert.ok(!up.newer('1.0.0', '1.0.0')); assert.ok(!up.newer('v0.9.0', '1.0.0')); assert.ok(!up.newer('beta', '1.0.0'));
  const need = { 'server.js': 'YQ==', 'superviseur.js': 'YQ==', 'package.json': 'e30=', 'public/index.html': 'YQ==', 'public/app.js': 'YQ==', 'lib/x.js': 'YQ==' };
  const mk = (files, version = '1.1.0', engine = process.version) => zlib.gzipSync(JSON.stringify({ version, engine, files })); const ok = mk(need);
  assert.equal(up.unpack(ok, sha(ok), 'v1.1.0').version, '1.1.0'); assert.throws(() => up.unpack(ok, sha(Buffer.from('x')), '1.1.0'), /empreinte/); assert.throws(() => up.unpack(ok, undefined, '1.1.0'), /empreinte/); assert.throws(() => up.unpack(ok, sha(ok), '1.2.0'), /version/);
  for (const n of ['../x.js', 'data/parties.json', 'lib/../../x.js', 'lib\\\\x.js', 'moteur/node.exe', 'lib/a/b.js', 'C:/x.js']) { const b = mk({ ...need, [n]: 'YQ==' }); assert.throws(() => up.unpack(b, sha(b), '1.1.0'), /refusé/, n); }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lolcoach-')); let body = ok; let tag = 'v1.1.0'; let base;
  const srv = http.createServer((q, r) => { if (q.url === '/f') return r.end(body); r.end(JSON.stringify({ tag_name: tag, assets: [{ name: up.FILE, digest: sha(body), browser_download_url: base + '/f' }] })); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${srv.address().port}`; const go = (version, skip) => up.check({ dir, repo: 'a/b', version, skip, api: base });
  try {
    assert.equal((await go('1.1.0')).status, 'current'); assert.equal((await go('1.0.0', '1.1.0')).status, 'failed'); assert.ok(!fs.existsSync(path.join(dir, 'maj')));
    assert.equal((await go('1.0.0')).status, 'ready'); assert.equal(fs.readFileSync(path.join(dir, 'maj/pret'), 'utf8'), '1.1.0'); assert.equal(fs.readFileSync(path.join(dir, 'maj/fichiers/lib/x.js'), 'utf8'), 'a');
    body = mk(need, '1.1.0', 'v99.0.0'); assert.equal((await go('1.0.0')).status, 'manual');
  } finally { srv.close(); srv.closeAllConnections?.(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('page de runes : créée après validation, suivie, jamais imposée', async () => {
  const http = require('http'); const rp = require('../lib/runepage'); const lcu = require('../lib/lcu');
  let pages = [{ id: 1, name: 'Ma page', current: true, isEditable: true, isValid: true, selectedPerkIds: [1, 2] }]; let room = true; const calls = [];
  const srv = http.createServer((q, r) => { let b = ''; q.on('data', (x) => { b += x; }); q.on('end', () => { calls.push(q.method); const out = (o, c = 200) => { r.writeHead(c); r.end(JSON.stringify(o)); };
    if (q.url.endsWith('inventory')) return out({ canAddCustomPage: room });
    if (q.method === 'GET') return out(pages);
    const o = JSON.parse(b); pages.forEach((p) => { p.current = false; }); if (q.method === 'POST') pages.push({ id: 7, isEditable: true, isValid: true, ...o }); else Object.assign(pages.find((p) => p.id === Number(q.url.split('/').pop())), o); return out({}, 201); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const conn = { protocol: 'http', port: srv.address().port, password: 'x' };
  const A = { id: 'a', ids: [10, 11], primary: 1, secondary: 2 }; const B = { id: 'b', ids: [20, 21], primary: 3, secondary: 4 }; const s = rp.start(); const go = (o, at) => rp.follow(conn, s, { champion: 5, pages: [A, B], ready: true, auto: true, ...o }, at);
  try {
    await go({ auto: false }, 1); assert.equal(calls.length, 0); await go({ ready: false }, 2); assert.equal(calls.length, 0); // rien sans validation ni champion verrouillé
    await go({}, 1000); assert.equal(s.status, 'ok'); assert.deepEqual(pages[1].selectedPerkIds, [10, 11]); assert.equal(pages[1].name, 'LoL Coach'); assert.deepEqual(pages[0].selectedPerkIds, [1, 2]);
    await go({ pages: [B, A] }, 2000); assert.deepEqual(pages[1].selectedPerkIds, [10, 11]); await go({ pages: [B, A] }, 4000); assert.deepEqual(pages[1].selectedPerkIds, [20, 21]); assert.equal(pages.length, 2);
    pages[1].selectedPerkIds = [20, 99]; await go({ pages: [A, B] }, 5000); await go({ pages: [A, B] }, 9000); assert.equal(s.status, 'edited'); assert.deepEqual(pages[1].selectedPerkIds, [20, 99]); // retouchée par le joueur
    Object.assign(s, { force: true, last: null, wish: null, status: 'idle', choice: 'b' }); await go({ auto: false }, 10000); assert.deepEqual(pages[1].selectedPerkIds, [20, 21]);
    pages.pop(); room = false; const f = rp.start(); await rp.follow(conn, f, { champion: 5, pages: [A], ready: true, auto: true }, 1); assert.equal(f.status, 'full'); assert.equal(pages.length, 1);
    await assert.rejects(lcu.writeRunes(conn, 'POST', '/lol-champ-select/v1/session', {})); await assert.rejects(lcu.writeRunes(conn, 'DELETE', '/lol-perks/v1/pages/1', {}));
  } finally { srv.close(); srv.closeAllConnections?.(); }
});

test('phrase clé : une priorité claire, stable, sans contradiction', () => {
  const phrase = require('../lib/phrase'); const P = (name, pos, k = 0, d = 0, dead = false) => ({ name, pos, k, d, a: 0, dead });
  const mk = (t, o = {}) => { const c = { ...bandCtx({ t, level: 6, gold: 300, hp: 1, ...o.now }), role: o.role || 'JUNGLE', champs: data.champs, items, games: [], level: o.level }; c.rec.board = { t, hist: [], me: 'Sejuani', role: o.role || 'JUNGLE', myKills: 1, mates: [P('Garen', 'TOP'), P('Ahri', 'MIDDLE'), P('Jinx', 'BOTTOM', o.adc || 0), P('Leona', 'UTILITY')], foes: [P('Malphite', 'TOP'), P('Zed', 'MIDDLE', o.zed || 0), P('Ashe', 'BOTTOM', o.kills || 0, o.ashe || 0, o.down), P('Lux', 'UTILITY', o.lux || 0, o.lux ? 4 : 0), P('Vi', 'JUNGLE', 0, 0, o.down)] }; return c; };
  const text = (c) => band.cells(c)[0].groups[0].cells.find((x) => x.t).t;
  assert.equal(text(mk(400, { ashe: 3 })), 'Bot en avance face à Ashe'); assert.equal(text(mk(400)), 'Camps, vision ou gank'); assert.match(text(mk(400, { now: { gold: 1500 } })), /^1\s500 or à dépenser$/);
  assert.equal(text(mk(1200, { down: true })), 'Plus nombreux : tourelle ou objectif'); assert.equal(text(mk(400, { role: 'TOP' })), 'Vague, échange ou vision'); assert.equal(text(mk(400, { role: 'UTILITY' })), 'Avec Jinx : échange ou vision');
  const late = mk(1200, { ashe: 4, kills: 3 }); assert.equal(text(late), 'Ashe : fragile, 3/4/0'); late.rec.now.t = 1203; late.rec.now.gold = 1500; assert.equal(text(late), 'Ashe : fragile, 3/4/0'); late.rec.now.t = 1210; assert.match(text(late), /or à dépenser$/); assert.equal(late.rec.keys.length, 2);
  // Jamais X signalé comme fragile et comme dangereux en même temps ; rien d'offensif quand les aides sont retirées par le rang.
  const z = mk(1200, { zed: 9 }); assert.doesNotMatch(text(z), /Zed/); assert.doesNotMatch(text(mk(400, { ashe: 3, level: 1 })), /en avance/); assert.equal(phrase.prey({ foes: [] }, data.champs), null);
  // Une cible fragile qui ne pèse rien n'est jamais nommée, même morte souvent ; celle qui a vraiment des éliminations passe devant.
  assert.doesNotMatch(text(mk(1200, { ashe: 8 })), /Ashe|fragile/); assert.match(text(mk(1200, { ashe: 8, lux: 5 })), /^Lux : fragile, 5\/4\/0$/); assert.match(text(mk(1200, { ashe: 9, kills: 1, lux: 4 })), /^Lux/);
  // Déjà nommée, elle le reste à valeur proche.
  const [x, y] = data.champs.filter((c) => c.tank === 1 && c.damage === 3).map((c) => c.name); const two = (prey, k = 4) => phrase.prey({ prey, foes: [{ ...P(x, 'BOTTOM', 4), a: 1 }, P(y, 'MIDDLE', k), P('Malphite', 'TOP')] }, data.champs)?.name;
  assert.equal(two(null), x); assert.equal(two(y), y); assert.equal(two(x, 7), y); // un écart net fait changer de nom
});

// Riot refuse les applications qui dictent les décisions : la phrase donne un fait ou plusieurs choix, jamais un ordre.
test('phrase clé : aucun ordre, dans toutes les situations', () => {
  const phrase = require('../lib/phrase'); const { MODES } = require('../lib/modes'); const { fadeOff } = require('../public/fade'); const seen = new Map();
  const ORDER = /(^|[,:]\s)(ganke?|tue|prends|évite|reste|reviens|rentre|farme|va|vas|joue|protège|finis|avance pas|n’avance|recule|attaque|achète|pose|aide|suis|rejoins|cherche)(?=[\s,.]|$)/i;
  const M = { name: 'Jax', pos: 'TOP', k: 5, d: 1, a: 2 }; const F = { name: 'Zed', pos: 'MIDDLE', k: 6, d: 0, a: 1 }; const A = { name: 'Ashe', pos: 'BOTTOM', k: 1, d: 4, a: 0 };
  const helps = [undefined, { who: [M] }, { who: [M], stay: true }, { text: 'x' }]; const threats = [[undefined, undefined], [{ who: [F] }, undefined], [{ who: [F] }, { many: true }], [{ who: [F] }, { many: false }]]; const nows = [undefined, { edge: 2 }, { edge: -2 }];
  const cases = [{ gold: 200, foes: [] }, { rich: true, gold: 1500 }, { way: {} }, { gank: { lane: 'bot', target: A } }, { advice: { s: ['bolt', 'Ultime prêt'] } }, {}];
  for (const mode of Object.values(MODES)) for (const role of ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY', '']) for (const t of [100, 400, 1200]) for (const dead of [false, true]) for (const level of [0, 1, 2, 3]) {
    const off = fadeOff(level);
    for (const help of helps) for (const [avoid, danger] of threats) for (const now of nows) for (const { gold = 400, foes = [A], rich = false, way = null, gank = null, advice = null } of cases) {
      const rec = { now: { t, dead, gold }, board: { role, myKills: 0, mates: [M], foes, died: [{ t, by: ['Zed'] }, { t, by: ['Zed'] }] } };
      const x = phrase.choose({ rec, champs: data.champs, role, mode }, { b: { now, help, avoid, danger }, off, way, gank, advice, rich });
      if (seen.has(x.text)) continue; seen.set(x.text, x.key); assert.doesNotMatch(x.text, ORDER); assert.doesNotMatch(x.text, /undefined|NaN|null/); assert.ok(x.text.length <= 42, x.text);
    }
  }
  const keys = new Set([...seen.values()].map((k) => k.split(':')[0])); assert.ok(keys.size >= 16, [...keys].join(' '));
  for (const old of ['Gank bot, tue Ashe', 'Évite Zed', 'Reste avec Jax', 'N’avance pas seul', 'Va aider bot']) assert.match(old, ORDER);
});

test('sélection réelle : support joué bot, champion hors suggestions et runes', () => {
  // Cas vu en vraie partie : Séraphine (bot) passait top tant que Sett n'était pas connu.
  const roles = champions.assignRoles(['Séraphine', 'Alistar', 'Evelynn'].map((n) => data.byId.get(id(n))));
  assert.deepEqual(roles, ['BOTTOM', 'UTILITY', 'JUNGLE']);
  const mastery = ['Lux', 'Annie', 'Syndra'].map((n) => ({ championId: id(n), championPoints: 90000 }));
  const s = session({ myTeam: [{ cellId: 0, assignedPosition: 'middle', championId: id('Garen') }], actions: [[{ actorCellId: 0, type: 'pick', completed: true }]] });
  const r = recommend(readSession(s, data), { profile: buildProfile([], mastery), data });
  assert.equal(r.mine.name, 'Garen');
  const k = (kid, styleId) => ({ id: kid, name: String(kid), styleId, slotType: 'kKeyStone', iconPath: '/lol-game-data/assets/v1/perk-images/X.png' });
  const raw = [8369, 8010].map((x) => ({ recommendationId: x, keystone: k(x, 1), perks: [k(x, 1)], primaryPerkStyleId: 1, secondaryPerkStyleId: 2, summonerSpellIds: [4, 11] }));
  const ctx = (n) => ({ champion: 1, role: 'JUNGLE', games: [], enemies: n.map((x) => data.byId.get(id(x))) });
  assert.equal(runes.rank(raw, ctx([]))[0].id, 8369); // sans information, l'ordre de Riot
  assert.equal(runes.rank(raw, ctx(['Malphite', 'Ornn', 'Alistar']))[0].id, 8010);
  assert.deepEqual(runes.rank(null, ctx([])), []);
});

test('runes : elles s’adaptent aux alliés et aux adversaires', () => {
  const src = require('../demo/perks.json'); const perks = { styles: src.styles, byId: new Map(src.perks.map((p) => [p.id, p])) };
  const slot = (i) => { for (const s of src.styles) for (const x of s.slots) if (x.perks.includes(i)) return { styleId: x.type === 'kStatMod' ? 0 : s.id, slotType: x.type }; };
  const page = (id, a, b, ids) => { const l = ids.map((i) => ({ ...perks.byId.get(i), ...slot(i) })); return { recommendationId: id, keystone: l[0], perks: l, primaryPerkStyleId: a, secondaryPerkStyleId: b, summonerSpellIds: [4, 12] }; };
  const vi = [page('a', 8000, 8100, [8010, 9111, 9104, 8014, 8143, 8106, 5005, 5008, 5001])]; const leona = [page('l', 8400, 8300, [8439, 8463, 8473, 8242, 8345, 8347, 5007, 5001, 5001])];
  const C = (n) => n.map((x) => { const c = data.byId.get(id(x)); assert.ok(c, x); return c; });
  const go = (raw, me, role, allies, enemies, opp) => runes.rank(raw, { champion: id(me), mine: C([me])[0], role, games: [], allies: C(allies), enemies: C(enemies), opponent: opp ? C([opp])[0] : null, perks })[0];
  const names = (p) => p.swaps.map((x) => x.name);
  assert.deepEqual(names(go(vi, 'Vi', 'JUNGLE', [], [])), []); // rien de connu : la page de Riot
  assert.ok(names(go(vi, 'Vi', 'JUNGLE', [], ['Malphite', 'Ornn', 'Alistar'])).includes('Abattage'));
  assert.ok(!names(go(vi, 'Vi', 'JUNGLE', [], ['Lux', 'Jinx', 'Zed', 'Ahri'])).includes('Abattage'));
  assert.ok(names(go(vi, 'Vi', 'JUNGLE', ['Leona', 'Malphite', 'Morgana'], [])).includes('Coup bas')); // les alliés seuls suffisent
  assert.ok(names(go(vi, 'Vi', 'JUNGLE', [], ['Leona', 'Morgana', 'Malphite'])).some((x) => /Ténacité/.test(x)));
  assert.ok(names(go(leona, 'Leona', 'UTILITY', ['Jinx'], ['Lux', 'Caitlyn'], 'Lux')).includes('Second souffle'));
  // Toute combinaison reste une page valide : un choix par emplacement, trois remplacements au plus.
  const r = rng(9); const any = () => data.champs[Math.floor(r() * data.champs.length)].name; const five = (n) => Array.from({ length: n }, any);
  for (let n = 0; n < 600; n++) { const e = five(n % 6); const p = go(n % 2 ? vi : leona, n % 2 ? 'Vi' : 'Leona', n % 2 ? 'JUNGLE' : 'UTILITY', five(n % 5), e, e[0]);
    assert.ok(p.swaps.length <= 3); assert.equal(p.main.length, 3); assert.equal(p.sub.length, 2); assert.equal(p.shards.length, 3); assert.doesNotMatch(JSON.stringify(p), /undefined|NaN/);
    for (const x of p.swaps) { const q = src.perks.find((y) => y.name === x.name); const o = src.perks.filter((y) => y.name === x.was); assert.ok(src.styles.some((s) => s.slots.some((z) => z.perks.includes(q.id) && o.some((y) => z.perks.includes(y.id)))), x.name + ' / ' + x.was); } }
});

test('bilan du pick : juge avec le recul, sans inventer de certitude', () => {
  const pk = require('../lib/pick'); const me = id('Vi'); const P = (c, team, role, o = {}) => ({ c: id(c), team, role, win: team === 200, ka: 5, kills: 2, deaths: 4, phys: 10000, magic: 0, dmg: 10000, gold15: 5000, ...o });
  const mk = (o = {}) => ({ gameId: 9, date: 100, mapId: 11, queueId: 420, gameMode: 'CLASSIC', side: 100, championId: me, role: 'JUNGLE', opponentId: id('Zyra'), win: false, m: { gd15: -500 }, draft: { bans: [], players: [
    P('Vi', 100, 'JUNGLE'), P('Yasuo', 100, 'TOP'), P('Zed', 100, 'MIDDLE'), P('Jinx', 100, 'BOTTOM'), P('Pyke', 100, 'UTILITY'),
    P('Garen', 200, 'TOP'), P('Zyra', 200, 'JUNGLE'), P('Ahri', 200, 'MIDDLE'), P('Caitlyn', 200, 'BOTTOM'), P('Lux', 200, 'UTILITY')] }, ...o });
  const mastery = [{ championId: me, championPoints: 60000 }, { championId: id('Cho\'Gath'), championPoints: 60000 }]; const g = mk(); const ctx = { games: [g], mastery, data };
  for (let n = 0; n < 3; n++) ctx.games.push(mk({ gameId: n, date: n, win: n > 0, championId: id('Cho\'Gath'), draft: null }));
  const r = pk.reviewPick(g, ctx); assert.equal(r.verdict, 'better'); assert.equal(r.best.name, 'Cho\'Gath'); // dégâts magiques et ligne de front manquaient
  assert.doesNotMatch(JSON.stringify(r), /undefined|NaN/);
  const banned = mk(); banned.draft.bans = [id('Cho\'Gath')]; assert.equal(pk.reviewPick(banned, ctx).verdict, 'good'); // indisponible : pas proposé
  assert.equal(pk.reviewPick(mk({ draft: null }), ctx), null);
  assert.equal(pk.reviewPick(mk({ live: { suggested: [me] } }), ctx).recommended, true); assert.equal(pk.reviewPick(mk({ live: { suggested: [1] } }), ctx).recommended, false);
  assert.equal(pk.summary([g], ctx).better, 1);
  // Un poids ne bouge pas sur peu de parties, et bouge quand l'effet est net et répété.
  assert.deepEqual(pk.learn([g], data).factors, {});
  const many = pk.learn(Array.from({ length: 60 }, () => g), data); assert.ok(Object.values(many.factors).every((x) => x === 0 || x === 1.5)); assert.ok(Object.keys(many.factors).length > 0);
});

test('morts mises en perspective avec les deux équipes', () => {
  const co = require('../lib/coach'); const p = (me, team, foe, role = 'JUNGLE') => co.perspective({ me, team, foe }, role);
  assert.equal(p(8, 25, 20).you, 'more'); assert.equal(p(7, 42, 23).you, 'even'); assert.equal(p(7, 42, 23).side, 'behind'); // toute l'équipe subit
  assert.equal(p(4, 40, 19).you, 'less'); assert.equal(p(2, 5, 19).you, 'even'); assert.equal(p(0, 0, 10).share, 0); assert.equal(co.perspective(null, 'TOP'), null);
  const g = [...Array(6)].map((_, i) => { const { g: q, tl } = makeGame(data, 1, Date.now(), { name: 'Ahri', wr: 0.5 }, 'Zed', rng(20 + i), { win: i % 2 === 0 }); return analyzeGame(q, tl, 3, data); }).filter(Boolean); assert.ok(g.length);
  for (const x of g) { assert.equal(x.toll.me, x.d); assert.ok(x.toll.team >= x.toll.me && x.toll.early.me <= x.toll.me); assert.equal(x.toll.early.me, x.m.earlyDeaths); }
  // Mêmes morts, reproche plus léger quand l'équipe entière meurt.
  const a = g.find((x) => x.role && x.opp); const sev = (team) => { const y = { ...a, d: 9, m: { ...a.m, deaths: 9, deathsMin: 0.4 }, toll: { me: 9, team, foe: 20 } }; return co.advise(y, [], null).bad.find((b) => b.id === 'deaths')?.sev || 0; };
  assert.ok(sev(25) > sev(50)); assert.equal(sev(100), 0);
});

const bandCtx = (now, o = {}) => ({ goal: { id: 'earlyDeaths', target: 1, title: 'G', tip: 'T' }, role: 'JUNGLE', trends: [{ id: 'earlyDeaths', tip: 'T' }, { id: 'kp', tip: 'K' }], avg: { csMin: 6, deaths: 6.8, kp: 38 },
  rec: { samples: [[10, 500, 1, 0, 0], [20, 500, 1, 0, 0]], buys: [], have: {}, now: { gold: 100, cs: 40, deaths: 0, ka: 1, team: 5, level: 5, dead: false, ...now }, ...o } });

test('bandeau : objectif principal et conseils selon la partie', () => {
  const pr = (now, o) => { const c = bandCtx(now, o); return overlay.progress(c.goal, c.rec); };
  assert.equal(pr({ t: 400, deaths: 0 }).c, 'ok'); assert.equal(pr({ t: 400, deaths: 1 }).c, 'warn'); assert.equal(pr({ t: 400, deaths: 2 }).c, 'bad');
  assert.match(pr({ t: 1000 }, { d14: 1 }).text, /réussi/); assert.match(pr({ t: 1000 }, { d14: 2 }).text, /manqué/);
  const ad = (now, o) => overlay.advice(bandCtx(now, o)).text;
  assert.match(ad({ t: 400, gold: 2500 }), /retour à la base/);
  assert.match(ad({ t: 410 }, { samples: [[10, 0, 1, 0, 0], [390, 0, 5, 30, 1], [400, 0, 5, 30, 0]] }), /De retour/);
  assert.match(ad({ t: 700, cs: 45 }, { samples: [[10, 0, 1, 0, 0], [440, 0, 7, 40, 0], [700, 0, 7, 45, 0]] }), /ralenti/);
  assert.equal(overlay.rows(bandCtx({ t: 600 })).find((x) => x.text.startsWith('G')).time, '4:00');
  assert.doesNotThrow(() => overlay.rows({ goal: null, rec: null }));
});

test('missions : la suivante démarre dès la réussite, avec son délai', () => {
  const c = { ...bandCtx({ t: 200 }), role: null }; const go = (now) => { Object.assign(c.rec.now, now); missions.step(c); };
  const cur = () => c.rec.mission.cur;
  go({}); assert.equal(cur().id, 'control');
  assert.equal(overlay.rows(c)[0].time, '3:00');
  c.rec.buys.push([210, 2055]); c.rec.have = { 2055: 1 }; go({ t: 210 });
  assert.equal(c.rec.mission.done[0].ok, true); assert.notEqual(cur().id, 'control');
  const r = overlay.rows(c); assert.match(r[0].text, /^Réussi/); assert.ok(r[1].time); assert.ok(r.some((x) => x.text.startsWith('Ensuite')));
  // Survie : manquée à la mort, puis nouvelle mission seulement au retour en vie.
  assert.equal(cur().id, 'survive'); go({ t: 230, deaths: 1, dead: true });
  assert.equal(c.rec.mission.done[1].ok, false); assert.equal(cur(), null); assert.doesNotThrow(() => overlay.rows(c));
  go({ t: 250, dead: false }); assert.equal(cur().id, 'kp');
  // Délai suspendu pendant la mort.
  const end = cur().end; go({ t: 260, dead: true }); go({ t: 280 }); assert.equal(cur().end, end + 30); go({ t: 282, dead: false });
  go({ t: 290, ka: 2 }); assert.equal(c.rec.mission.done[2].ok, true); assert.equal(cur().id, 'farm');
  assert.equal(cur().target, 60); go({ t: 295, cs: 50 }); assert.equal(cur().id, 'farm'); go({ t: 300, cs: 60 }); assert.equal(c.rec.mission.done[3].ok, true);
  // L'or passe devant la mission en cours, sans la compter comme manquée, et une seule fois par retour.
  go({ t: 302, gold: 1500 }); assert.equal(cur().id, 'spend'); assert.equal(c.rec.mission.done.length, 4); go({ t: 312, gold: 100 }); assert.equal(c.rec.mission.done.at(-1).ok, true);
  go({ t: 380, gold: 1299 }); assert.notEqual(cur().id, 'spend'); go({ t: 382, gold: 1300, dead: true }); assert.notEqual(cur()?.id, 'spend'); go({ t: 384, dead: false }); assert.equal(cur().id, 'spend');
  const e2 = cur().end; go({ t: e2 }); assert.equal(c.rec.mission.done.at(-1).ok, false); const other = cur().id; assert.notEqual(other, 'spend'); go({ t: e2 + 70 }); assert.equal(cur().id, other);
});

test('tableau des scores : qui aider, qui éviter, rien sur disque', () => {
  const POS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
  const game = (t, us, them, dead = []) => ({ activePlayer: { riotId: 'A1', level: 5, currentGold: 100 }, gameData: { gameTime: t }, allPlayers: [us, them].flatMap((l, i) => l.map(([k, d, a], n) => ({ riotId: 'AB'[i] + n, team: i ? 'X' : 'O', championName: 'AB'[i] + n, position: POS[n], isDead: dead.includes('AB'[i] + n), respawnTimer: 33, items: [{ itemID: 3031, count: 1 }], scores: { kills: k, deaths: d, assists: a } }))) });
  const z = [0, 0, 0]; const even = [z, z, z, z, z]; const run = (...a) => { const r = live.newRecord(); assert.ok(live.addSample(r, game(...a))); return r; };
  assert.equal(board.read(run(60, even, even), 'JUNGLE'), null);
  const quiet = board.read(run(300, even, even), 'JUNGLE'); assert.deepEqual(quiet, { now: null, help: null, avoid: null });
  const early = run(500, [[0, 4, 0], z, [3, 0, 0], z, z], [[4, 0, 0], z, [0, 3, 0], z, z]); const e = board.read(early, 'JUNGLE');
  assert.match(e.help.text, /mid \(A2\), en avance/); assert.match(e.avoid.text, /top, B0 est à 4\/0\/0/);
  // Les scores réels de la partie du 27/12, à 32 min.
  const late = run(1941, [[9, 3, 4], [0, 8, 3], [8, 12, 5], [1, 11, 6], [5, 7, 5]], [[4, 6, 5], [18, 3, 4], [9, 5, 8], [7, 6, 6], [3, 3, 16]]); const l = board.read(late, 'JUNGLE');
  assert.match(l.help.text, /A0 \(9\/3\/4\)/); assert.match(l.avoid.text, /B1 \(18\/3\/4\)/);
  assert.match(board.read(run(900, even, even, ['B0', 'B1', 'B2', 'A0']), 'JUNGLE').now.text, /3 adversaires à terre contre 1/);
  assert.match(board.read(run(900, even, even, ['A0', 'A2']), 'JUNGLE').now.text, /évite le combat/);
  assert.equal(board.read(run(900, even, even, ['A1', 'B0', 'B2', 'B3']), 'JUNGLE').now, null); // toi-même mort
  assert.ok(!/"A0"|"B1"|respawn|:33[,}]|"foes"/.test(JSON.stringify(late)));
  // Un allié qui vient d'enchaîner passe devant.
  const r = live.newRecord(); live.addSample(r, game(900, [[4, 0, 0], z, [1, 0, 0], z, z], even)); live.addSample(r, game(1000, [[4, 0, 0], z, [4, 0, 0], z, z], even)); assert.match(board.read(r, 'JUNGLE').help.text, /A2.*en pleine forme/);
  assert.ok(overlay.rows({ goal: null, role: 'JUNGLE', trends: [], avg: {}, rec: late }).some((x) => x.text.startsWith('À aider')));
});

test('corrections : morts rapprochées, dégâts mixtes, palier manqué et or dépensé', () => {
  // Deux morts rapprochées : ceux qui y participent sont nommés, avec l'allié auprès de qui rester.
  const POS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']; const z = [0, 0, 0];
  const game = (t, us, them) => ({ activePlayer: { riotId: 'A1', level: 11, currentGold: 100 }, gameData: { gameTime: t }, allPlayers: [us, them].flatMap((l, i) => l.map(([k, d, a], n) => ({ riotId: 'AB'[i] + n, team: i ? 'X' : 'O', championName: 'AB'[i] + n, position: POS[n], isDead: false, items: [], scores: { kills: k, deaths: d, assists: a } }))) });
  const r = live.newRecord(); const us = (d) => [[6, 0, 0], [0, d, 0], z, z, z];
  live.addSample(r, game(1000, us(0), [z, z, z, z, z])); live.addSample(r, game(1003, us(1), [z, [0, 0, 1], z, [0, 0, 1], [1, 0, 0]])); assert.equal(board.read(r, 'JUNGLE').danger, undefined);
  live.addSample(r, game(1100, us(2), [[0, 0, 1], [0, 0, 2], z, [0, 0, 1], [2, 0, 0]])); const x = board.read(r, 'JUNGLE');
  assert.deepEqual(x.avoid.who.map((p) => p.name).sort(), ['B1', 'B4']); assert.equal(x.help.who[0].name, 'A0'); assert.ok(x.help.stay && x.danger.many); assert.ok(!JSON.stringify(r).includes('died'));
  live.addSample(r, game(1500, us(2), [[0, 0, 1], [0, 0, 2], z, [0, 0, 1], [2, 0, 0]])); assert.equal(board.read(r, 'JUNGLE').danger, undefined);
  // Dégâts mixtes appris sur les parties, sans toucher aux champions jamais vus.
  const voli = id('Volibear'); const mix = buy.mixOf([{ draft: { players: [{ c: voli, phys: 9000, magic: 11000 }, { c: id('Zed'), phys: 100, magic: 0 }] } }, {}], data.champs); assert.ok(mix.get(voli) > 0.3 && mix.get(voli) < 0.5); assert.equal(mix.get(id('Zed')), 0); assert.equal(mix.get(id('Lux')), 1);
  // Palier manqué : pas redemandé tant que le total n'est pas atteint.
  const c = { ...bandCtx({ t: 200, cs: 20 }), role: 'JUNGLE', games: [] }; const go = (now) => { Object.assign(c.rec.now, now); missions.step(c); }; const cur = () => c.rec.mission.cur;
  go({}); assert.equal(cur().id, 'pace'); const goal = cur().target; go({ t: cur().end }); assert.equal(c.rec.mission.done.at(-1).ok, false); assert.ok(!['pace', 'farm'].includes(cur().id));
  const nx = cur(); go({ t: nx.end, cs: goal, ka: 9, deaths: 0 }); if (c.rec.now.t < 570) assert.equal(cur().id, 'pace');
  // Or : la dépense se mesure depuis le maximum atteint.
  const s = { ...bandCtx({ t: 700, gold: 1360 }), role: 'JUNGLE', games: [] }; missions.step(s); assert.equal(s.rec.mission.cur.id, 'spend'); Object.assign(s.rec.now, { t: 840, gold: 2323 }); missions.step(s); Object.assign(s.rec.now, { t: 845, gold: 1383 }); missions.step(s); assert.equal(s.rec.mission.done.at(-1).ok, true);
});

test('achats : objets valides, or, adversaires et habitudes', () => {
  for (const l of [...Object.values(buy.POOL), Object.values(buy.BOOTS)]) for (const i of l) { assert.ok(items.byId.get(i)?.buy, 'objet ' + i); assert.ok(!l.length || items.byId.get(i).boots || items.byId.get(i).cost >= 1900); }
  const P = (name, k, d, a) => ({ name, k, d, a, dead: false });
  const go = ({ me = 'Ekko', role = 'JUNGLE', gold = 1000, t = 1500, have = {}, foes = [], mates = [], games = [], plan }) => { const rec = { now: { t, gold }, have, plan, board: { me, role, foes, mates, myKills: 0 } }; const r = buy.next({ rec, champs: data.champs, items, games }); return r; };
  const AD = [P('Zed', 9, 1, 2), P('Sett', 3, 3, 3), P('Jinx', 5, 2, 2), P('Vi', 3, 2, 5), P('Thresh', 0, 2, 9)]; const AP = [P('Evelynn', 18, 3, 4), P('Zoé', 9, 5, 8), P('Séraphine', 7, 6, 6), P('Alistar', 3, 3, 16), P('Sett', 4, 6, 5)];
  const base = { 3100: 1, 3020: 1 };
  const vsAd = go({ have: base, foes: AD }); assert.equal(vsAd.target, 'Sablier de Zhonya'); assert.match(vsAd.why, /Zed \(9\/1\/2\) fait des dégâts physiques/);
  const vsAp = go({ have: base, foes: AP }); assert.equal(vsAp.target, 'Voile de la banshee'); assert.match(vsAp.why, /Evelynn/);
  // Or : composant abordable, puis objet entier, puis montant manquant.
  assert.equal(go({ have: base, foes: AD, gold: 1250 }).item, 'Baguette trop grosse'); assert.equal(go({ have: base, foes: AD, gold: 3300 }).item, 'Sablier de Zhonya');
  const poor = go({ have: base, foes: AD, gold: 50 }); assert.equal(poor.ready, false); assert.ok(poor.missing > 0);
  assert.equal(buy.remaining(3157, { 1058: 1 }, items.byId).cost, 3250 - 1200); assert.equal(buy.remaining(3089, { 1058: 1 }, items.byId).cost, 3500 - 1200);
  // Bottes après le premier objet ; habitudes du joueur respectées.
  assert.ok(items.byId.get([...items.byId.values()].find((i) => i.name === go({ have: { 3100: 1 }, foes: AP }).target).id).boots);
  const cho = Array.from({ length: 5 }, () => ({ championId: id("Cho'Gath"), build: { items: [3152, 3009, 3742] } }));
  assert.equal(go({ me: "Cho'Gath", have: { 3152: 1 }, games: cho, foes: [] }).target, 'Bottes de célérité');
  // Pas d'objet de soutien hors support, même entamé.
  const vow = go({ me: 'Dr. Mundo', have: { 3067: 1, 1031: 1, 3084: 1, 3047: 1 }, t: 1900, gold: 2500 }); assert.ok(!['Vœu du chevalier', 'Médaillon de l’Iron Solari'].includes(vow?.target));
  // Les bottes offertes par la rune comptent comme des Bottes.
  assert.equal(buy.remaining(3047, { 2422: 1 }, items.byId).cost, buy.remaining(3047, { 1001: 1 }, items.byId).cost); assert.notEqual(go({ have: { 3100: 1, 2422: 1 }, gold: 300, foes: AP }).item, 'Bottes');
  assert.equal(review.build({ tips: [[10, 3047, 1001]] }, [{ t: 300, ids: [2422] }], items), null);
  // Un objet bien entamé passe avant les bottes et avant un objet mieux classé.
  const nashor = go({ have: { 3108: 1, 1026: 1, 1043: 1 }, t: 700, gold: 400, foes: AP }); assert.equal(nashor.target, 'Dent de Nashor');
  // Un tireur garde ses dégâts en deuxième objet, puis se protège.
  assert.equal(go({ me: 'Jinx', role: 'BOTTOM', have: { 6672: 1, 3006: 1 }, foes: AD }).target, 'Lame d\'infini');
  // Objets des autres : armure achetée, dégâts réellement construits, aura déjà prise par un allié.
  const it = (p, ...items) => ({ ...p, items });
  const two = { 3142: 1, 6697: 1, 3158: 1 };
  const plate = go({ me: 'Zed', role: 'MIDDLE', have: two, foes: [it(P('Sett', 2, 2, 2), 3075), it(P('Lux', 2, 2, 2), 3157), it(P('Jinx', 2, 2, 2), 3031)] });
  assert.equal(plate.target, 'Rancune de Serylda'); assert.match(plate.why, /Sett, Lux ont acheté de l’armure/);
  assert.notEqual(go({ me: 'Zed', role: 'MIDDLE', have: two, foes: [it(P('Lux', 2, 2, 2), 3089), it(P('Jinx', 2, 2, 2), 3031)] }).target, 'Rancune de Serylda');
  const kai = P("Kai'Sa", 9, 1, 2); assert.match(go({ have: base, foes: [it(kai, 3115, 3089, 3157)] }).why, /magiques/); assert.match(go({ have: base, foes: [it(kai, 3031, 6672)] }).why, /physiques/);
  const loc = (items) => go({ me: 'Leona', role: 'UTILITY', have: { 3158: 1, 3109: 1 }, foes: [P('Lux', 1, 1, 1), P('Zed', 1, 1, 1)], mates: [it(P('Jinx', 1, 1, 1), ...items)] }).target;
  assert.equal(loc([]), 'Médaillon de l\'Iron Solari'); assert.notEqual(loc([3190]), 'Médaillon de l\'Iron Solari');
  // Soins adverses, et équipement complet.
  assert.match(go({ me: 'Garen', role: 'TOP', have: { 3078: 1, 3047: 1 }, foes: [P('Soraka', 0, 1, 20), P('Aatrox', 9, 2, 3), P('Jinx', 2, 2, 2)] }).why + '', /soins|physiques/);
  assert.equal(go({ have: { 3100: 1, 3020: 1, 3157: 1, 3089: 1, 3135: 1, 4645: 1 } }), null);
  // Tous les champions, à tous les stades : jamais d'erreur ni de texte cassé.
  for (const c of data.champs) for (const [gold, have, t] of [[500, {}, 100], [1300, { 1001: 1 }, 700], [4000, base, 1800]]) for (const foes of [AD, AP, []]) {
    const r = go({ me: c.name, role: c.classes.includes('support') ? 'UTILITY' : 'TOP', gold, have, t, foes }); assert.ok(r, c.name); assert.doesNotMatch(buy.lines(r, true).map((x) => x.text).join(), /undefined|NaN|null|Infinity|false/);
  }
});

test('bandeau en icônes : tracés valides, peu de texte, jamais de valeur cassée', () => {
  for (const [k, p] of Object.entries(band.PATHS)) { assert.match(p, /^M /, k); assert.doesNotMatch(p, /\d\.\d+\.\d/, k); }
  const mk = (gold, dead, t) => ({ activePlayer: { riotId: 'e', level: 9, currentGold: gold }, gameData: { gameTime: t }, allPlayers: [['Ekko', 'A', 'JUNGLE', 1, 1, 2], ['Yorick', 'A', 'TOP', 5, 1, 1], ['Evelynn', 'B', 'JUNGLE', 8, 1, 4], ['Sett', 'B', 'TOP', 1, 5, 1], ['Inconnu', 'B', 'MIDDLE', 0, 0, 0]].map(([n, team, position, k, d, a]) => ({ riotId: n === 'Ekko' ? 'e' : n, championName: n, team, position, isDead: n === 'Ekko' && dead, items: [], scores: { kills: k, deaths: d, assists: a, creepScore: Math.round(t / 10) } })) });
  const rec = live.newRecord(); const ctx = { goal: { id: 'earlyDeaths', target: 1, title: 'G', tip: 'T' }, role: 'JUNGLE', trends: [], avg: { csMin: 6 }, rec, champs: data.champs, items, games: [] };
  assert.doesNotThrow(() => band.cells({ goal: null, rec: null }));
  for (let t = 5; t < 1800; t += 5) {
    live.addSample(rec, mk((t * 7) % 2600, t % 400 < 30, t)); missions.step(ctx); const rows = band.cells(ctx); const all = rows.flatMap((r) => r.groups.flatMap((x) => x.cells));
    assert.ok(rows.length <= 2, 'rangées'); assert.ok(rows.every((r) => r.groups.length <= 3), 'groupes'); assert.doesNotMatch(JSON.stringify(rows), /undefined|NaN|null/);
    for (const c of all) assert.ok(c.g || c.i || c.t); assert.ok(all.filter((c) => c.t).map((c) => c.t).join('').length <= 75, all.map((c) => c.t).join('|'));
  }
});

test('paliers de farm : repères personnels, délais atteignables, relais après 10 min', () => {
  const G = (a, b, c, d) => ({ role: 'JUNGLE', m: { cs5: a, cs10: b }, opp: { cs5: c, cs10: d } });
  const games = [G(28, 57, 32, 65), G(29, 56, 31, 66), G(32, 64, 33, 64), G(27, 50, 30, 70), G(40, 76, 35, 71)];
  const ref = missions.paceRef(games, 'JUNGLE'); assert.deepEqual(ref, { cs5: 32, cs10: 64 });
  assert.deepEqual(missions.paceRef(games, 'TOP'), { cs5: 28, cs10: 65 }); assert.equal(missions.paceRef(games, 'UTILITY'), null);
  assert.equal(missions.paceEnd(ref, 0, 32, 60), 300); assert.equal(missions.paceEnd(ref, 40, 64, 300), 600); assert.ok(missions.paceEnd(ref, 10, 30, 400) >= 400 + 120);
  const c = { ...bandCtx({ t: 62, cs: 0 }), games, stats: {} }; const go = (now) => { Object.assign(c.rec.now, now); missions.step(c); }; const cur = () => c.rec.mission.cur;
  go({}); assert.equal(cur().id, 'pace'); assert.equal(cur().target, 20); assert.equal(missions.view(c, 62).label, '20 sbires');
  go({ t: 200, cs: 20 }); assert.equal(c.rec.mission.done[0].ok, true); assert.equal(cur().target, 40);
  go({ t: 210, gold: 1500 }); assert.equal(cur().id, 'spend'); assert.equal(c.rec.mission.done.length, 1); go({ t: 220, gold: 100 }); assert.equal(c.rec.mission.done[1].ok, true); assert.equal(cur().id, 'pace');
  go({ t: cur().end }); assert.equal(c.rec.mission.done[2].ok, false);
   // Palier manqué : autre mission, puis les paliers reprennent (par 10) une fois ce total atteint.
  assert.ok(!['pace', 'farm'].includes(cur().id)); c.rec.mission.cur = null; go({ t: 400, cs: 40 }); assert.equal(cur().id, 'pace'); assert.equal(cur().target, 50); assert.ok(cur().sec >= 60 && cur().sec <= 200); go({ t: 700, cs: 50 }); assert.notEqual(cur().id, 'pace');
});

test('rôles et classes : chaque lane a ses conseils', () => {
  const POS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']; const US = ['Garen', 'Vi', 'Ahri', 'Jinx', 'Leona']; const THEM = ['Darius', 'Lee Sin', 'Zed', 'Caitlyn', 'Lux'];
  const mk = (me, t, o = {}) => ({ activePlayer: { riotId: 'A' + me, level: 6, currentGold: o.gold ?? 200 }, gameData: { gameTime: t }, allPlayers: [US, THEM].flatMap((l, i) => l.map((championName, n) => ({ riotId: 'AB'[i] + n, team: i ? 'CHAOS' : 'ORDER', championName: (!i && n === me && o.champ) || championName, position: o.aram ? '' : POS[n], isDead: false, items: [], scores: { kills: o.k?.['AB'[i] + n] || 0, deaths: 0, assists: 0, creepScore: 30, wardScore: o.ward || 0 } }))) });
  const rec = (...a) => { const r = live.newRecord(); live.addSample(r, mk(...a)); return r; };
  for (const [i, role] of POS.entries()) {
    assert.equal(roles.roleOf(rec(i, 400), 'JUNGLE'), role); if (role === 'JUNGLE') continue;
    // L'adversaire de lane en avance est nommé, pas le jungler adverse.
    const a = board.read(rec(i, 500, { k: { ['B' + i]: 2, B1: 2 } }), role).avoid; assert.equal(a.who[0].name, THEM[i], role);
    assert.equal(board.read(rec(i, 500, { k: { B1: 2 } }), role).avoid, null, role);
    // Seuls mid et support sont envoyés aider une autre lane.
    const h = board.read(rec(i, 500, { k: { A0: 4 } }), role).help; assert.equal(!!h, role === 'MIDDLE' || role === 'UTILITY', role);
  }
  assert.equal(roles.roleOf(rec(2, 400, { aram: true }), 'JUNGLE'), null); assert.equal(roles.roleOf({ now: {} }, 'JUNGLE'), 'JUNGLE');
  const ids = (me, o = {}) => { const role = POS[me]; const c = { goal: null, role, trends: [], avg: { csMin: 6 }, games: [], stats: {}, champs: data.champs, items, rec: live.newRecord() }; const seen = new Set();
    for (let t = 62; t < 1500; t += 4) { live.addSample(c.rec, mk(me, t, { ...o, ward: o.ward ? t / 35 : 0 })); missions.step(c); seen.add(`${t < 840 ? 'tôt' : 'tard'} ${c.rec.mission.cur.id}`); assert.doesNotMatch(JSON.stringify(band.cells(c)), /undefined|NaN|null/); assert.doesNotThrow(() => overlay.rows(c)); } return seen; };
  const sup = ids(4, { ward: 1 }); assert.ok(sup.has('tôt vision')); assert.ok(![...sup].some((x) => /farm|pace/.test(x))); assert.ok(![...ids(4)].some((x) => /vision/.test(x)));
  const top = ids(0); assert.ok(top.has('tôt pace') && !top.has('tôt kp') && top.has('tard kp')); assert.ok(!ids(2).has('tôt kp')); assert.ok(ids(2, { champ: 'Zed' }).has('tôt kp'));
  assert.ok([...ids(4, { gold: 1000 })].some((x) => x.endsWith('spend'))); assert.ok(![...ids(3, { gold: 1000 })].some((x) => x.endsWith('spend')));
  // Tous les champions, à tous les rôles : un plan de lane et un achat lisibles.
  for (const c of data.champs) for (const [i, role] of POS.entries()) {
    const p = roles.lanePlan({ mine: c, role, foe: data.champs.find((x) => x.name === THEM[i]), ref: missions.paceRef([], role) });
    if (role === 'JUNGLE') assert.equal(p, null); else assert.ok(p.why.length >= 2 && !/undefined|NaN/.test(JSON.stringify(p)));
    assert.ok(buy.next({ rec: rec(i, 700, { champ: c.name, gold: 1500 }), champs: data.champs, items, games: [], role }), c.name + role);
  }
  assert.equal(roles.lanePlan({ mine: data.champs[0], role: 'TOP', foe: null }).style, 'Adversaire inconnu');
});

test('objets : les numéros propres à un mode sont reconnus comme le même objet', () => {
  const { canon } = require('../lib/items'); const swift = items.on(11, 32);
  assert.equal(canon(323075), 3075); assert.equal(canon(3075), 3075); assert.equal(canon(220007), 220007);
  assert.equal(swift.byId.get(3075).cost, 2650); assert.equal(items.byId.get(3075).cost, 2450); assert.ok(swift.byId.get(3075).buy);
  const at = (rec, t, ids) => live.addSample(rec, { activePlayer: { riotId: 'A', level: 11, currentGold: 3000 }, gameData: { gameTime: t, gameMode: 'SWIFTPLAY', mapNumber: 11 }, allPlayers: [{ riotId: 'A', team: 'ORDER', championName: 'Shyvana', position: 'JUNGLE', items: ids.map((itemID) => ({ itemID, count: 1 })), scores: {} }, { riotId: 'B', team: 'CHAOS', championName: 'Aatrox', position: 'TOP', items: [{ itemID: 323075, count: 1 }], scores: { kills: 5 } }] });
  const rec = live.newRecord(); const go = () => buy.next({ rec, champs: data.champs, items: swift, role: 'JUNGLE' });
  at(rec, 700, [3047, 3078, 3742, 1031, 1028]); rec.plan = 3075; assert.equal(go().targetId, 3075);
  at(rec, 721, [3047, 3078, 3742, 323075]); assert.notEqual(go().targetId, 3075); assert.deepEqual(rec.buys.at(-1), [721, 3075]); assert.deepEqual(rec.board.foes[0].items, [3075]);
  for (const i of items.byId.values()) if (Math.floor(i.id / 10000) === 32) { const r2 = live.newRecord(); at(r2, 700, [i.id]); assert.equal(r2.have[i.id % 10000], 1, i.name); }
});

test('modes : chacun garde seulement les conseils qui ont un sens', () => {
  const k = (gameMode, queueId, mapId) => modes.of({ gameMode, queueId, mapId }).key;
  assert.deepEqual([k('CLASSIC', 420, 11), k('PRACTICETOOL', 3140, 11), k('SWIFTPLAY', 480, 11), k('ARAM', 450, 12), k('KIWI', 2400, 12), k('CHERRY', 1750, 30), k('URF', 1900, 11), k('NOUVEAU', 9999, 11), k('JADE', 3260, 453), k(undefined, 480, 11), k()], ['SR', 'SR', 'SWIFT', 'ARAM', 'CHAOS', 'ARENA', 'URF', 'OTHER', 'OTHER', 'SWIFT', 'SR']);
  assert.equal(modes.of({ gameMode: 'JADE', mapId: 453 }).map, 453);
  assert.equal(items.byId.get(3026).buy, true); assert.equal(items.on(12).byId.get(3026).buy, false); assert.equal(items.on(12).byId.get(2055).buy, false); assert.equal(items.on(11).byId, items.byId);
  const US = ['Garen', 'Vi', 'Ahri', 'Jinx', 'Leona']; const THEM = ['Darius', 'Lee Sin', 'Zed', 'Caitlyn', 'Lux']; const POS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
  const run = (gameMode, mapNumber, me, pos) => { const rec = live.newRecord(); const seen = new Set(); let ctx;
    for (let t = 5; t < 1500; t += 5) { const dead = t % 200 < 25;
      live.addSample(rec, { activePlayer: { riotId: 'A' + me, level: 6, currentGold: (t * 9) % 2600 }, gameData: { gameTime: t, gameMode, mapNumber }, allPlayers: [US, THEM].flatMap((l, i) => l.map((championName, n) => ({ riotId: 'AB'[i] + n, team: i ? 'CHAOS' : 'ORDER', championName, position: pos ? POS[n] : '', isDead: !i && n === me && dead, items: [], scores: { kills: Math.floor(t / (100 + 30 * n)), deaths: Math.floor(t / 200), assists: 0, creepScore: Math.floor(t / 90) * 10, wardScore: 0 } }))) });
      const mode = modes.get(rec.mode, rec.map); const role = mode.roles ? roles.roleOf(rec, 'JUNGLE') : null; ctx = { goal: null, role, mode, trends: [], avg: {}, games: [], stats: {}, champs: data.champs, items: items.on(mode.map), rec };
      missions.step(ctx); if (rec.mission?.cur) seen.add(rec.mission.cur.id); const b = buy.next(ctx); if (b) assert.ok(ctx.items.byId.get(b.targetId).buy, gameMode + b.target);
      const s = JSON.stringify(band.cells(ctx)); assert.doesNotMatch(s, /undefined|NaN|null|Groupez/); review.seen(rec, ctx); } return { seen: [...seen].sort(), rec, ctx }; };
  const a = run('ARAM', 12, 1); assert.deepEqual(a.seen, ['kp', 'survive']); assert.equal(a.rec.mode, 'ARAM'); assert.ok(a.rec.shown.every((x) => !x[1] && !x[4])); assert.ok(a.rec.mission.done.some((x) => x.title === 'Reste en vie 1 min 30'));
  const s = run('SWIFTPLAY', 11, 1, true); assert.ok(s.seen.includes('pace') && s.seen.includes('spend')); assert.ok(s.rec.shown.some((x) => x[4])); assert.equal(s.ctx.mode.rank, false);
  const u = run('URF', 11, 1, true); assert.ok(u.seen.includes('spend') && !u.seen.some((x) => ['pace', 'farm', 'control'].includes(x))); assert.ok(u.rec.shown.every((x) => !x[4]));
  assert.ok(!run('NOUVEAU', 453, 0, true).seen.includes('pace')); run('KIWI', 12, 4);
  for (const c of data.champs) { const rec = { now: { t: 700, gold: 1500 }, have: {}, board: { me: c.name, role: '', mates: [], foes: [{ name: 'Zed', k: 5, d: 1, a: 1, items: [] }], myKills: 1 } }; const b = buy.next({ rec, champs: data.champs, items: items.on(12), role: null }); assert.ok(b && items.on(12).byId.get(b.itemId).buy, c.name); }
  // Bilan d'une ARAM : comparé aux autres joueurs, sans rôle ni adversaire direct.
  const { g } = makeGame(data, 1, Date.now(), { name: 'Ahri', wr: 0.5 }, 'Zed', rng(3), { win: false }); const me = g.participants.find((p) => p.championId === id('Ahri')); Object.assign(me.stats, { deaths: 20, kills: 0, assists: 1 });
  const x = analyzeGame({ ...g, mapId: 12, queueId: 450, gameMode: 'ARAM' }, null, me.participantId, data, items); assert.equal(x.role, null); assert.ok(x.field.deaths >= 0);
  const bad = adviseField(x, data.byId.get(x.championId), modes.of(x)).bad.map((y) => y.id); assert.ok(bad.includes('deaths') && bad.includes('kp')); assert.deepEqual(adviseField(x, null, modes.MODES.ARENA), { bad: [], good: [] });
});

test('bilan des conseils : missions, achats suivis, difficulté adaptée', () => {
  const rec = live.newRecord(); rec.now = { t: 100 }; review.note(rec, { targetId: 3157, itemId: 1058 }); rec.now.t = 105; review.note(rec, { targetId: 3157, itemId: 1058 }); assert.equal(rec.tips.length, 1); review.note(rec, null);
  rec.mission = { done: [{ id: 'farm', title: 'x', ok: true, t: 200, extra: 1 }] };
  const r = review.build(rec, [{ t: 50, ids: [1058] }, { t: 300, ids: [1058, 2003] }, { t: 500, ids: [3031] }, { t: 600, ids: [2055] }], items);
  assert.deepEqual(r.buys.map((b) => [b.t, b.ok]), [[300, true], [500, false]]); assert.deepEqual(r.missions, [{ id: 'farm', title: 'x', ok: true, t: 200 }]);
  assert.equal(review.build(live.newRecord(), [], items), null);
  const games = [0, 1].map(() => ({ live: { review: { missions: [{ id: 'survive', ok: false }, { id: 'survive', ok: false }, { id: 'kp', ok: true }] } } }));
  const s = review.stats([{}, { live: null }, ...games]); assert.equal(s.survive.rate, 0); assert.equal(s.kp.rate, null);
  const c = { ...bandCtx({ t: 700, deaths: 2 }, { have: { 2055: 1 }, samples: [[10, 0, 1, 0, 0], [650, 0, 1, 0, 1], [660, 0, 1, 0, 0], [690, 0, 1, 0, 1], [695, 0, 1, 0, 0]] }), stats: s }; missions.step(c);
  assert.equal(c.rec.mission.cur.id, 'survive'); assert.equal(c.rec.mission.cur.sec, 120); assert.equal(c.rec.mission.cur.title, 'Reste en vie 2 min');
});

test('ganks : seulement en jungle, quand c’est faisable, la cible attrapable d’abord', () => {
  const P = (name, pos, k = 0, d = 0, a = 0, dead = false) => ({ name, pos, k, d, a, dead });
  const mk = (now = {}, o = {}) => ({ role: 'JUNGLE', champs: data.champs, rec: { now: { t: 400, level: 5, hp: 0.9, deaths: 0, ka: 1, dead: false, ...now }, board: { t: 400, me: 'Sejuani', role: 'JUNGLE', myKills: 1,
    mates: [P('Garen', 'TOP'), P('Ahri', 'MIDDLE'), P('Jinx', 'BOTTOM'), P('Leona', 'UTILITY')], foes: [P('Malphite', 'TOP'), P('Zed', 'MIDDLE'), P('Ashe', 'BOTTOM'), P('Thresh', 'UTILITY'), P('Vi', 'JUNGLE')], ...o } } });
  assert.deepEqual(gank.options(mk()), []); // aucune lane ne se détache
  const up = { mates: [P('Garen', 'TOP'), P('Ahri', 'MIDDLE'), P('Jinx', 'BOTTOM', 3), P('Leona', 'UTILITY', 0, 0, 2)] };
  const beaten = [P('Malphite', 'TOP'), P('Zed', 'MIDDLE'), P('Ashe', 'BOTTOM', 0, 2), P('Thresh', 'UTILITY'), P('Vi', 'JUNGLE')];
  const l = gank.options(mk({}, { ...up, foes: beaten })); assert.equal(l.length, 1); assert.equal(l[0].target.name, 'Ashe');
  assert.deepEqual(gank.options(mk({}, up)), []); const even = { mates: mk().rec.board.mates.map((p) => (p.name === 'Jinx' ? { ...p, d: 2 } : p)), foes: beaten };
  assert.deepEqual(gank.options(mk({}, even)), []); // cible fragilisée mais lane à égalité
  const fast = data.champs.filter((c) => c.mobility > 1); const quick = beaten.map((p) => (p.name === 'Ashe' ? { ...p, name: fast[0].name } : p.name === 'Thresh' ? { ...p, name: fast[1].name } : p));
  assert.deepEqual(gank.options(mk({}, { ...up, foes: quick })), []); // lane en avance mais cibles trop mobiles
  // À avance égale, la lane où tes ganks réussissent le mieux.
  const two = { mates: [P('Garen', 'TOP', 3), P('Ahri', 'MIDDLE'), P('Jinx', 'BOTTOM', 3), P('Leona', 'UTILITY')], foes: beaten.map((p) => ({ ...p, d: 1 })) };
  for (const lane of ['top', 'bot']) assert.equal(gank.options({ ...mk({}, two), gankLanes: { [lane]: 0.1 } })[0].lane, lane);
  up.foes = beaten;
  for (const bad of [{ level: 2 }, { hp: 0.4 }, { dead: true }, { t: 100 }, { t: 900 }]) assert.deepEqual(gank.options(mk(bad, up)), []);
  assert.deepEqual(gank.options(mk({}, { ...up, role: 'TOP' })), []); assert.ok(gank.options(mk({ hp: undefined }, up)).length);
  // Nom stable : gardé tant qu'il est valable, remplacé seulement après 10 s.
  const c = mk({}, up); const sh = (t, foes) => { c.rec.now.t = t; if (foes) c.rec.board.foes = foes; const a = gank.pick(c)[0]?.target.name; assert.equal(gank.pick(c)[0]?.target.name, a); return a; };
  const f = (ashe, thresh, dead) => beaten.map((p) => (p.name === 'Ashe' ? { ...p, d: ashe, dead } : p.name === 'Thresh' ? { ...p, d: thresh } : p));
  assert.equal(sh(400), 'Ashe'); assert.equal(sh(402, f(2, 3)), 'Ashe'); assert.equal(sh(404, f(3, 3, true)), undefined); assert.equal(sh(412), undefined); assert.equal(sh(414), 'Thresh');
  assert.equal(sh(416, f(4, 3)), 'Thresh'); assert.equal(sh(418, f(0, 0)), undefined);
  // Le jungler adverse actif passe devant les autres dangers avant 14 min.
  const bd = (o) => ({ board: { t: 500, hist: [], me: 'Sejuani', role: 'JUNGLE', mates: up.mates, foes: [P('Malphite', 'TOP', 4), P('Vi', 'JUNGLE', 1, 0, 1)], ...o } });
  assert.equal(require('../lib/board').read(bd()).avoid.who[0].name, 'Vi'); assert.equal(require('../lib/board').read(bd({ foes: [P('Malphite', 'TOP', 4), P('Vi', 'JUNGLE')] })).avoid.who[0].name, 'Malphite');
  // Sauf quand un autre adversaire domine nettement.
  assert.equal(require('../lib/board').read(bd({ foes: [P('Malphite', 'TOP', 7, 1), P('Vi', 'JUNGLE', 1, 0, 1)] })).avoid.who[0].name, 'Malphite'); assert.equal(require('../lib/board').read(bd({ foes: [P('Malphite', 'TOP', 7, 1), P('Vi', 'JUNGLE', 5)] })).avoid.who[0].name, 'Vi');
  const foes = mk().rec.board.foes; const down = foes.map((p) => (p.pos === 'BOTTOM' || p.pos === 'UTILITY' ? { ...p, dead: true } : p));
  assert.ok(gank.options(mk({}, { foes: down })).every((x) => x.lane !== 'bot'));
  const lost = foes.map((p) => (p.pos === 'BOTTOM' ? { ...p, k: 6 } : p)); assert.ok(gank.options(mk({}, { foes: lost })).every((x) => x.lane !== 'bot'));
});

test('ganks reconstitués : réussite, mort, passage sans résultat et combat manqué', () => {
  const G = require('../lib/ganks'); const { zoneOf } = require('../lib/analyze');
  const roles = { 1: 'TOP', 2: 'JUNGLE', 3: 'MIDDLE', 4: 'BOTTOM', 5: 'UTILITY', 6: 'TOP', 7: 'JUNGLE', 8: 'MIDDLE', 9: 'BOTTOM', 10: 'UTILITY' }; const teamOf = Object.fromEntries(Object.keys(roles).map((i) => [i, i <= 5 ? 100 : 200]));
  const top = { x: 1500, y: 12000 }; const mid = { x: 7400, y: 7400 }; const bot = { x: 12500, y: 1500 }; const camp = { x: 4000, y: 8000 };
  const at = (j) => Object.fromEntries(Object.keys(roles).map((i) => [i, { totalGold: 1000, position: i === '2' ? j : { 1: top, 6: top, 3: mid, 8: mid }[i] || bot }]));
  const frames = [camp, camp, camp, camp, camp, camp, mid, camp, camp, camp, camp, camp, camp, camp, camp].map((p) => ({ participantFrames: at(p) }));
  const kill = (t, killerId, victimId, a, position) => ({ type: 'CHAMPION_KILL', timestamp: t * 1000, killerId, victimId, assistingParticipantIds: a, position });
  const ev = [kill(200, 1, 6, [2], top), kill(500, 9, 4, [], { x: 5000, y: 7000 }), kill(502, 9, 2, [10, 7], bot), kill(700, 8, 3, [], { x: 7000, y: 7600 })];
  const r = G.ganksOf(2, { ev, frames, teamOf, roles, zone: zoneOf });
  assert.deepEqual(r.list.map((x) => [x.t / 1000, x.lane, x.res]), [[200, 'top', 'win'], [360, 'mid', 'none'], [502, 'bot', 'lost']]); assert.equal(r.list[2].them, 3); assert.equal(r.list[2].us, 1);
  assert.deepEqual(r.missed.map((x) => [x.t / 1000, x.lane, x.got, x.lost]).at(-1), [700, 'mid', 0, 1]); assert.equal(G.laneState('top', 100, 300000, { ev, frames, teamOf, roles }).gap, 2);
  const s = G.summary([...Array(4)].map(() => ({ ganks: { me: r.list, opp: [], missed: r.missed } }))); assert.equal(s.me.n, 12); assert.equal(s.me.win, 4); assert.equal(s.fewer.n, 4); assert.equal(s.fewer.win, 0); assert.ok(s.lanes[0].rate > s.lanes[2].rate); assert.equal(G.summary([]), null);
});

test('allègement : complet jusqu’à Or, puis une aide de moins par rang', () => {
  for (const x of [undefined, 'NONE', 'IRON', 'BRONZE', 'SILVER', 'GOLD']) assert.equal(fadeLevel(x), 0);
  assert.deepEqual(['PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'].map(fadeLevel), [1, 2, 3, 4, 4, 4]);
  assert.equal(fadeOff(undefined).size, 0); assert.ok(FADE.every((x, i) => !i || fadeOff(i).size > fadeOff(i - 1).size));
  const P = (name, pos, k = 0, d = 0) => ({ name, pos, k, d, a: 0, dead: false });
  const board = { t: 400, hist: [], me: 'Sejuani', role: 'JUNGLE', myKills: 1, mates: [P('Garen', 'TOP'), P('Ahri', 'MIDDLE'), P('Jinx', 'BOTTOM'), P('Leona', 'UTILITY')], foes: [P('Malphite', 'TOP'), P('Zed', 'MIDDLE', 6), P('Ashe', 'BOTTOM', 0, 3), P('Thresh', 'UTILITY'), P('Vi', 'JUNGLE')] };
  const show = (level, goal) => { const c = { ...bandCtx({ t: 400, level: 5, gold: 900, hp: 1 }), level, champs: data.champs, items, games: [] }; if (goal) c.goal = goal; c.rec.board = { ...board }; missions.step(c); return band.cells(c).flatMap((r) => r.groups.map((x) => x.cells)); };
  const has = (l, k) => l.some((c) => c.some((x) => x.g === band.PATHS[k])); const n = [0, 1, 2, 3, 4].map((i) => show(i));
  assert.ok(has(n[0], 'gank') && has(n[0], 'alert')); assert.ok(!has(n[1], 'gank') && !has(n[1], 'help') && has(n[1], 'alert')); assert.ok(!has(n[2], 'alert') && n[2].some((c) => c.some((x) => x.i)));
  assert.ok(!n[3].some((c) => c.some((x) => x.i)) && has(n[3], 'next')); assert.equal(n[4].length, 1); assert.ok(has(n[4], 'flag'));
  assert.ok(n.every((l, i) => !i || l.length <= n[i - 1].length)); assert.equal(show(4, { id: 'deaths', target: 5, title: '5 morts maximum' }).length, 1);
});

test('premier clear : champion, côté de la carte et lane visée', () => {
  const by = (n) => data.champs.find((c) => c.name === n); const ids = (p) => p.camps.map((x) => x.id);
  const L = (o) => Object.entries(o).map(([role, n]) => ({ role, champ: by(n) }));
  const easyBot = { allies: L({ TOP: 'Garen', BOTTOM: 'Jinx', UTILITY: 'Leona' }), enemies: L({ TOP: 'Malphite', BOTTOM: 'Ashe', UTILITY: 'Thresh' }) };
  const a = clear.plan({ mine: by('Hecarim'), side: 'blue', ...easyBot }); assert.equal(a.lane, 'bot'); assert.equal(ids(a)[0], 'blue'); assert.equal(new Set(ids(a)).size, 6);
  const b = clear.plan({ mine: by('Hecarim'), side: 'red', ...easyBot }); assert.equal(b.lane, 'bot'); assert.equal(ids(b)[0], 'red');
  assert.deepEqual(ids(clear.plan({ mine: by('Lee Sin'), side: 'blue', ...easyBot })), ['blue', 'gromp', 'red']);
  assert.equal(ids(clear.plan({ mine: by('Talon'), side: 'blue', ...easyBot }))[0], 'raptors'); assert.equal(ids(clear.plan({ mine: by('Amumu'), side: 'blue' }))[0], 'blue');
  assert.equal(clear.plan({ mine: by('Ivern'), side: 'blue' }), null); assert.equal(clear.plan({ mine: null, side: 'blue' }), null); assert.equal(clear.plan({ mine: by('Vi'), side: null }), null);
  for (const c of data.champs.filter((x) => x.share.JUNGLE > 0.05)) for (const side of ['blue', 'red']) {
    const p = clear.plan({ mine: c, side, ...easyBot }); if (!p) continue;
    const last = ids(p).at(-1); const half = ['blue', 'gromp', 'wolves'].includes(last) ? 'blue' : 'red';
    assert.equal(p.lane, (half === 'blue') === (side === 'blue') ? 'top' : 'bot', c.name); assert.ok(p.camps.every((x) => x.name));
  }
  const P = (name, pos) => ({ name, pos, k: 0, d: 0, a: 0, dead: false, items: [] });
  const ctx = bandCtx({ t: 90, level: 1, gold: 0, cs: 0 }); Object.assign(ctx, { champs: data.champs, items, games: [] });
  ctx.rec.board = { t: 90, hist: [], me: 'Hecarim', role: 'JUNGLE', side: 'blue', mates: [P('Garen', 'TOP')], foes: [P('Malphite', 'TOP')] };
  const txt = () => band.cells(ctx).flatMap((r) => r.groups.flatMap((x) => x.cells)).map((x) => x.t).filter(Boolean);
  review.seen(ctx.rec, ctx); review.seen(ctx.rec, ctx); assert.equal(ctx.rec.shown.length, 1); assert.match(ctx.rec.shown[0][4], /krugs/);
  assert.ok(txt().includes('Krugs') && band.cells(ctx).length <= 2); ctx.level = 1; assert.ok(!txt().includes('Krugs'));
  ctx.level = 0; ctx.rec.now.t = 215; assert.ok(!txt().includes('Krugs')); ctx.rec.now.t = 90; ctx.rec.board.role = 'TOP'; assert.ok(!txt().includes('Krugs'));
});

test('ancien format : ignoré sans planter', () => {
  const old = { role: 'JUNGLE', win: true, d: 1, duration: 1800, championId: 1, m: { csMin: 4, kp: 20 }, opp: { csMin: 6 }, curve: [], events: [] };
  assert.equal(profile([old, old]), null);
  assert.deepEqual(advise(old, [old]), { bad: [], good: [] });
});

test('analyse : remake et partie contre l’IA ignorés, timeline absente tolérée', () => {
  const mk = () => makeGame(data, 1, Date.now(), { name: 'Ahri', wr: 0.5 }, 'Zed', rng(9)).g;
  assert.equal(analyzeGame({ ...mk(), gameDuration: 200 }, null, 3, data), null);
  assert.equal(analyzeGame({ ...mk(), queueId: 850 }, null, 3, data), null);
  const a = analyzeGame(mk(), null, 3, data);
  assert.ok(a.m.csMin > 0); advise(a, []);
});

test('fenêtre : fichiers vérifiés, remplacée d’un seul coup', () => {
  const u = require('../lib/update'); const os = require('os'); const zlib = require('zlib'); const fs = require('fs'); const path = require('path');
  const pack = (o) => { const b = zlib.gzipSync(JSON.stringify(o)); return [b, `sha256:${require('crypto').createHash('sha256').update(b).digest('hex')}`]; };
  const files = Object.fromEntries(u.WINDOW_FILES.map((n) => [n, Buffer.from('x').toString('base64')]));
  const ok = pack({ fenetre: '2', files });
  assert.throws(() => u.unpackWindow(ok[0], 'sha256:0', '2')); assert.throws(() => u.unpackWindow(...ok, '1'));
  assert.throws(() => u.unpackWindow(...pack({ fenetre: '2', files: { ...files, '../node.exe': '' } }), '2'));
  assert.throws(() => u.unpackWindow(...pack({ fenetre: '2', files: { 'LoL Coach.exe': '' } }), '2'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lolcoach-')); fs.mkdirSync(u.windowDir(dir), { recursive: true }); fs.writeFileSync(path.join(u.windowDir(dir), 'ancien'), '');
  assert.equal(u.windowVersion(dir), null); u.placeWindow(dir, u.unpackWindow(...ok, '2'));
  assert.equal(u.windowVersion(dir), '2'); assert.deepEqual(fs.readdirSync(path.join(dir, 'moteur')), ['fenetre']); assert.ok(!fs.existsSync(path.join(u.windowDir(dir), 'ancien')));
  fs.rmSync(dir, { recursive: true });
});
