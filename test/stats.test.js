// Statistiques mondiales et collecte : fausse API Riot, fausse horloge, aucune clé réelle.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const champions = require('../lib/champions');
const stats = require('../lib/stats');
const { buildProfile, recommend, score } = require('../lib/recommend');
const runes = require('../lib/runes');
const { client, KeyError, parseLimits } = require('../collecte/riot');
const { compact, store, collect, verify, readKey } = require('../collecte/collecte');
const { peers } = require('../lib/peers');
const { rng } = require('../demo/mock-client');

const KEY = 'RGAPI-00000000-0000-0000-0000-000000000000';
const demo = path.join(__dirname, '..', 'data-demo');
let data; const id = (n) => data.champs.find((c) => c.name === n).id;
test.before(async () => { fs.mkdirSync(demo, { recursive: true }); data = await champions.load(demo); });
const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lolcoach-stats-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

/** Partie réduite où seul le rôle étudié varie. */
const small = (i, a, b, win, { role = 1, key = 8010, v = '16.24', tier = 'BRONZE' } = {}) => ({ i: `T_${i}`, v, b: tier, d: 1800, x: [], p: [[a, role, 0, win ? 1 : 0, key], [b, role, 1, win ? 0 : 1, 8112]] });
/** n parties a contre b, dont w gagnées par a. */
const duel = (a, b, n, w, o) => Array.from({ length: n }, (_, i) => small(`${a}-${b}-${i}`, a, b, i < w, o));
const make = (list, patch = '16.24') => stats.aggregate(list, { patch });

test('patchs : ancienneté, y compris d’une saison à l’autre', () => {
  assert.equal(stats.age('16.23', '16.24.1'), 1); assert.equal(stats.age('16.24', '16.24.712.99'), 0); assert.equal(stats.age('16.24', '16.23'), -1);
  assert.equal(stats.age('16.24', '17.1'), 1); assert.equal(stats.age('16.9', '16.10'), 1); assert.ok(Number.isNaN(stats.age('?', '16.1')));
});

test('statistiques : comptes exacts, duel symétrique, petits échantillons retenus', () => {
  const raw = make([...duel(1, 2, 400, 240), ...duel(1, 3, 400, 200), ...duel(4, 5, 10, 9)]); const s = stats.open(raw, '16.24.1');
  assert.equal(raw.matches, 810); assert.deepEqual([raw.champs[1].JUNGLE.n, raw.champs[1].JUNGLE.w], [800, 440]);
  const c = s.champ(1, 'JUNGLE'); assert.equal(c.win, 0.55); assert.ok(c.rate > 0.5 && c.rate < 0.55);
  const a = s.duel(1, 2, 'JUNGLE'); const b = s.duel(2, 1, 'JUNGLE'); assert.equal(a.win, 0.6); assert.ok(Math.abs(a.win + b.win - 1) < 1e-9); assert.ok(Math.abs(a.rate + b.rate - 1) < 1e-9);
  assert.equal(s.champ(4, 'JUNGLE'), null); assert.equal(s.duel(4, 5, 'JUNGLE'), null); assert.equal(s.champ(1, 'TOP'), null); assert.equal(s.champ(999, 'JUNGLE'), null);
  // Un champion plus fort gagne ses duels sans que ce soit un « counter ».
  const even = stats.open(make([...duel(1, 2, 3000, 1650), ...duel(1, 3, 3000, 1650), ...duel(2, 3, 3000, 1500)])); assert.ok(Math.abs(even.duel(1, 2, 'JUNGLE').delta) < 0.03);
});

test('statistiques : ignorées si absentes, trop peu nombreuses, trop anciennes ou d’un autre format', (t) => {
  const raw = make(duel(1, 2, 600, 300)); const dir = tmp(t);
  assert.ok(stats.open(raw, '16.24.1')); assert.ok(stats.open(raw, '17.2.1')); assert.equal(stats.open(raw, '17.3.1'), null); assert.equal(stats.open({ ...raw, format: 99 }, '16.24.1'), null);
  assert.equal(stats.open(make(duel(1, 2, 499, 200)), '16.24.1'), null); assert.equal(stats.open(null), null); assert.equal(stats.load(dir, '16.24.1'), null);
  fs.writeFileSync(path.join(dir, stats.FILE), '{"format":1,'); assert.equal(stats.load(dir, '16.24.1'), null);
});

const pickState = (o = {}) => ({ step: 'pick', role: 'JUNGLE', bans: [], allies: [], enemies: [], bench: null, me: { championId: 0, intent: 0 }, ...o });
test('sélection : les statistiques changent l’ordre, avec leur raison, sans écraser ton historique', () => {
  const [udyr, amumu, vi] = ['Udyr', 'Amumu', 'Vi'].map(id); const mastery = [udyr, amumu, vi].map((championId) => ({ championId, championPoints: 30000 })); const profile = buildProfile([], mastery);
  const s = stats.open(make([...duel(udyr, vi, 3000, 1400), ...duel(amumu, vi, 3000, 1680)])); const go = (st, o) => recommend(st, { profile, data, ...o });
  assert.equal(go(pickState(), { stats: s }).picks[0].name, 'Amumu');
  assert.deepEqual(go(pickState(), { stats: null }), go(pickState(), {})); // sans fichier : comme avant
  assert.match(go(pickState(), { stats: s }).picks[0].parts.map((p) => p.t).join(), /56 % de victoires à ce rôle \(3\s000 parties classées\)/);
  // Duel assez mesuré : le chiffre remplace les règles de profil.
  const st = pickState({ enemies: [{ championId: vi, role: 'JUNGLE' }] }); const r = go(st, { stats: s }); assert.equal(r.opponent.name, 'Vi');
  assert.ok(['Udyr', 'Amumu'].every((n) => r.picks.find((p) => p.name === n).parts.every((x) => !/Plus de dégâts|Moins de dégâts|fragile/i.test(x.t))));
  // Aucun poids mondial ne dépasse 4 points : un champion que tu gagnes et maîtrises reste devant.
  const extreme = stats.open(make(duel(udyr, vi, 5000, 5000))); const parts = score(data.byId.get(udyr), st, { profile, data, opponent: data.byId.get(vi), stats: extreme }).parts; assert.ok(parts.filter((x) => /parties classées/.test(x.t)).every((x) => Math.abs(x.v) <= 4));
  assert.doesNotMatch(JSON.stringify(r), /undefined|NaN/);
});

test('bans : ton historique d’abord, puis ce qui coûte le plus à ton champion', () => {
  const [udyr, amumu, vi, lee, ahri] = ['Udyr', 'Amumu', 'Vi', 'Lee Sin', 'Ahri'].map(id);
  const s = stats.open(make([...duel(udyr, vi, 1000, 380), ...duel(udyr, amumu, 1000, 600), ...duel(udyr, lee, 200, 90)]));
  const tips = (st, games = []) => recommend(st, { profile: buildProfile(games, [{ championId: udyr, championPoints: 50000 }]), data, stats: s }).banTips;
  const l = tips(pickState({ step: 'ban', me: { championId: 0, intent: udyr } })); assert.equal(l[0].name, 'Vi'); assert.match(l[0].reason, /Udyr gagne 38 % contre lui/); assert.ok(!l.some((x) => x.name === 'Amumu' || x.name === 'Udyr'));
  assert.ok(!tips(pickState({ step: 'ban', bans: [vi], me: { championId: 0, intent: udyr } })).some((x) => x.name === 'Vi'));
  const games = Array.from({ length: 4 }, () => ({ mapId: 11, championId: udyr, opponentId: ahri, win: false, role: 'JUNGLE' })).concat(Array.from({ length: 6 }, () => ({ mapId: 11, championId: udyr, opponentId: amumu, win: true, role: 'JUNGLE' })));
  const own = tips(pickState({ step: 'ban', me: { championId: 0, intent: udyr } }), games); assert.equal(own[0].name, 'Ahri'); assert.equal(own[1].name, 'Vi'); assert.ok(own.length <= 3);
});

test('runes : la rune principale qui gagne le plus passe devant', () => {
  const vi = id('Vi'); const udyr = id('Udyr'); const s = stats.open(make([...duel(udyr, vi, 1500, 660, { key: 8010 }), ...duel(udyr, vi, 1500, 900, { key: 8230 })]));
  const page = (k, name) => ({ recommendationId: name, primaryPerkStyleId: 1, secondaryPerkStyleId: 2, keystone: { id: k, name, iconPath: '' }, perks: [{ id: k, name, slotType: 'kKeyStone', styleId: 1 }], summonerSpellIds: [] });
  const go = (x) => runes.rank([page(8010, 'Conquérant'), page(8230, 'Ruée de phase')], { champion: udyr, role: 'JUNGLE', games: [], enemies: [], allies: [], mine: data.byId.get(udyr), stats: x });
  assert.equal(go(null)[0].id, 'Conquérant'); assert.equal(go(s)[0].id, 'Ruée de phase'); assert.match(go(s)[0].why[0].t, /60 % de victoires avec cette rune principale/);
});

test('rôles mesurés : remplacent les anciens taux, puis se retirent', () => {
  const [udyr, ahri] = ['Udyr', 'Ahri'].map(id); const champs = [udyr, ahri].map((x) => ({ ...data.byId.get(x) })); const before = JSON.stringify(champs.map((c) => [c.roles, c.share]));
  const s = stats.open(make([...duel(udyr, 9, 300, 150, { role: 0 }), ...duel(udyr, 9, 300, 150, { role: 1 })]));
  stats.applyRoles(champs, s); assert.equal(champs[0].share.TOP, 0.5); assert.equal(champs[0].share.JUNGLE, 0.5); assert.equal(champs[1].share.MIDDLE, data.byId.get(ahri).share.MIDDLE); // Ahri jamais vue : inchangée
  stats.applyRoles(champs, s); assert.equal(champs[0].share.TOP, 0.5); stats.applyRoles(champs, null); assert.equal(JSON.stringify(champs.map((c) => [c.roles, c.share])), before);
});

test('prudence : le frein déduit des données se trompe moins que les taux bruts', () => {
  const r = rng(11); const gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  // Vrais écarts connus : 2,5 points d'écart type, sur 40 à 340 parties.
  const l = Array.from({ length: 1500 }, () => { const p = 0.5 + 0.025 * gauss(); const n = 40 + Math.floor(r() * 300); let w = 0; for (let i = 0; i < n; i++) if (r() < p) w++; return { p, n, w }; });
  const k = stats.prior(l.map((x) => [x.n, x.w, 0.5])); assert.ok(k > 250 && k < 650, `frein ${Math.round(k)}, idéal 400`);
  const miss = (f) => Math.sqrt(l.reduce((s, x) => s + (f(x) - x.p) ** 2, 0) / l.length); assert.ok(miss((x) => (x.w + k / 2) / (x.n + k)) < 0.6 * miss((x) => x.w / x.n));
  assert.ok(stats.prior(l.map((x) => { let w = 0; for (let i = 0; i < x.n; i++) if (r() < 0.5) w++; return [x.n, w, 0.5]; })) > 1500); // hasard pur : frein fort
  assert.equal(stats.prior([]), 5000);
});

/** Partie complète de deux junglers : a (tank) contre b (assassin). Le tank inflige moins, et tout baisse dans une défaite. */
const full = (i, a, b, win, d = 1800) => { const min = d / 60; const line = (c, team, w, dmg) => [c, 1, team, w, 8010, 0, [4, 11], [], w ? 6 : 2, w ? 4 : 8, 4, 6 * min, (w ? 460 : 400) * min, 0.8 * min, (w ? dmg : dmg * 0.8) * min]; return { i: `F_${i}`, v: '16.24', b: 'BRONZE', d, x: [], p: [line(a, 0, win ? 1 : 0, 500), line(b, 1, win ? 0 : 1, 1000)] }; };
const mineOf = (champ, n, f = {}) => Array.from({ length: n }, (_, i) => { const win = i % 3 === 0; const wob = i % 2 ? 1 : -1; return { queueId: 420, role: 'JUNGLE', duration: 1800, championId: champ, win, d: (win ? 4 : 8) + wob, m: { kp: 100 + wob, csMin: 6 + wob / 10, goldMin: (win ? 460 : 400) + 5 * wob, visionMin: 0.8 + wob / 50, dmgMin: (win ? 500 : 400) + 10 * wob, ...f } }; });

test('repères : moyennes exactes par champion et par résultat, parties courtes et incomplètes écartées', () => {
  const raw = make([...Array.from({ length: 600 }, (_, i) => full(i, 1, 2, i % 2 === 0)), full('court', 1, 2, true, 600), ...duel(1, 2, 50, 25)]); const s = stats.open(JSON.parse(JSON.stringify(raw)), '16.24.1');
  assert.equal(raw.norms.champs[1].JUNGLE[1][0], 300); assert.equal(raw.norms.roles.JUNGLE[0][0], 600);
  const w = s.norm(1, 'JUNGLE', true); const l = s.norm(1, 'JUNGLE', false); assert.equal(w.n, 300); assert.ok(Math.abs(w.goldMin - 460) < 1 && Math.abs(l.goldMin - 400) < 1); assert.ok(Math.abs(w.deaths30 - 4) < 0.1 && Math.abs(l.deaths30 - 8) < 0.1); assert.ok(Math.abs(w.kp - (100 * 10) / 6) < 1);
  // Champion jamais vu : moyenne du rôle. Rôle jamais vu, ou fichier d'avant les repères : rien.
  const u = s.norm(77, 'JUNGLE', true); assert.equal(u.n, 0); assert.ok(Math.abs(u.dmgMin - 750) < 1); assert.equal(s.norm(1, 'TOP', true), null);
  const old = { ...raw }; delete old.norms; const o = stats.open(old, '16.24.1'); assert.ok(o); assert.equal(o.norm(1, 'JUNGLE', true), null); assert.equal(peers(mineOf(1, 27), 'JUNGLE', o), null);
});

test('repères : un tank ou une série de défaites ne passent pas pour des défauts, un vrai écart ressort', () => {
  const s = stats.open(make(Array.from({ length: 600 }, (_, i) => full(i, 1, 2, i % 2 === 0)))); const row = (r, k) => r.rows.find((x) => x.key === k);
  const fair = peers(mineOf(1, 27), 'JUNGLE', s); assert.equal(fair.n, 27); assert.equal(fair.w, 9); assert.deepEqual(fair.tiers, ['BRONZE']);
  for (const k of ['goldMin', 'csMin', 'visionMin', 'deaths30']) assert.equal(row(fair, k).clear, false, k); assert.ok(Math.abs(row(fair, 'dmgMin').ref - row(fair, 'dmgMin').me) < 20); // loin des 750 du rôle
  const poor = peers(mineOf(1, 27, { goldMin: 360 }), 'JUNGLE', s); assert.ok(row(poor, 'goldMin').clear && row(poor, 'goldMin').score < 0);
  const calm = peers(mineOf(1, 27).map((g) => ({ ...g, d: 1 })), 'JUNGLE', s); assert.ok(row(calm, 'deaths30').clear && row(calm, 'deaths30').score > 0); // mourir moins est favorable
  assert.equal(peers(mineOf(1, 7), 'JUNGLE', s), null); assert.equal(peers(mineOf(1, 27).map((g) => ({ ...g, queueId: 400 })), 'JUNGLE', s), null); assert.equal(peers(mineOf(1, 27), 'JUNGLE', null), null); assert.equal(peers(mineOf(1, 50), 'JUNGLE', s).n, 30);
  assert.doesNotMatch(JSON.stringify(peers(mineOf(1, 27, { kp: undefined }), 'JUNGLE', s)), /null|NaN/);
});

// ---------- fausse API Riot ----------
const POS = stats.ROLES;
function riotMatch(n, { version = '16.24.712.3344', queueId = 420, gameDuration = 1800, early = false, noRole = false } = {}) {
  const r = rng(n + 1); const win = r() < 0.5;
  return { metadata: { matchId: `EUW1_${n}` }, info: { gameVersion: version, queueId, gameDuration, teams: [{ bans: [{ championId: 11 }] }, { bans: [{ championId: -1 }] }],
    participants: Array.from({ length: 10 }, (_, i) => ({ puuid: `SECRET-${n}-${i}`, riotIdGameName: 'SECRET', championId: 1 + (i % 5) * 10 + Math.floor(r() * 3) + (i > 4 ? 3 : 0), teamPosition: noRole && i === 3 ? '' : POS[i % 5], teamId: i < 5 ? 100 : 200, win: i < 5 === win, gameEndedInEarlySurrender: early,
      perks: { styles: [{ style: 8000, selections: [{ perk: 8010 }] }, { style: 8400, selections: [] }] }, summoner1Id: 11, summoner2Id: 4, item0: 3071, item1: 0, item2: 0, item3: 0, item4: 0, item5: 0, item6: 3340, kills: 1, deaths: 2, assists: 3, totalMinionsKilled: 10, neutralMinionsKilled: 100, goldEarned: 9000, visionScore: 12, totalDamageDealtToChampions: 8000 })) } };
}
/** 3 pages de 30 joueurs ; joueurs voisins : parties en commun. hook peut répondre à la place. */
async function fakeRiot(t, hook = () => null) {
  const calls = []; const srv = http.createServer((q, r) => {
    const [, host, ...rest] = q.url.split('/'); const url = `/${rest.join('/')}`; calls.push({ host, url, key: q.headers['x-riot-token'] });
    const out = (o, code = 200, h = {}) => { r.writeHead(code, { 'Content-Type': 'application/json', 'X-App-Rate-Limit': '20:1,100:120', ...h }); r.end(JSON.stringify(o)); };
    const h = hook(url, calls.length); if (h) return out(h.body ?? {}, h.code || 200, h.headers);
    let m = /entries\/RANKED_SOLO_5x5\/(\w+)\/(\w+)\?page=(\d+)/.exec(url);
    if (m) { const p = Number(m[3]); const off = POS.length * 1000 * ['I', 'II', 'III', 'IV'].indexOf(m[2]); return out(p > 3 ? [] : Array.from({ length: 30 }, (_, i) => ({ puuid: `P${off + p * 100 + i}`, inactive: i === 0 }))); }
    m = /by-puuid\/P(\d+)\/ids\?.*count=(\d+)/.exec(url); if (m) return out(Array.from({ length: Number(m[2]) }, (_, i) => `EUW1_${Number(m[1]) * 4 + i}`));
    m = /matches\/EUW1_(\d+)$/.exec(url); return m ? out(riotMatch(Number(m[1]))) : out({}, 404);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); t.after(() => { srv.close(); srv.closeAllConnections?.(); });
  // Horloge simulée : les attentes sont instantanées, mais comptées.
  const clock = { t: 1e12, slept: 0 }; const now = () => clock.t; const sleep = async (ms) => { clock.t += ms; clock.slept += ms; };
  const api = client({ key: KEY, base: (host) => `http://127.0.0.1:${srv.address().port}/${host}`, now: () => { clock.t += 1; return clock.t; }, sleep });
  return { api, calls, clock, now, sleep };
}

test('collecte : réduit une partie sans garder de joueur, écarte ce qui fausserait les chiffres', () => {
  const g = compact(riotMatch(5), 'BRONZE'); assert.equal(g.v, '16.24'); assert.equal(g.p.length, 10); assert.deepEqual(g.x, [11]); assert.equal(g.p[1][11], 110); assert.deepEqual(g.p[0][6], [4, 11]); assert.doesNotMatch(JSON.stringify(g), /SECRET/);
  for (const o of [{ queueId: 440 }, { gameDuration: 200 }, { early: true }, { noRole: true }, { version: '' }]) assert.equal(compact(riotMatch(5, o), 'BRONZE'), null, JSON.stringify(o));
  assert.equal(compact(null, 'BRONZE'), null); const odd = riotMatch(5); odd.info.participants.forEach((p) => { p.win = false; }); assert.equal(compact(odd, 'BRONZE'), null);
});

test('collecte : atteint l’objectif, reprend sans doublon, n’écrit ni joueur ni clé', async (t) => {
  const f = await fakeRiot(t); const dir = tmp(t); const o = { api: f.api, dir, patch: '16.24', tiers: ['BRONZE', 'SILVER'], random: rng(3), now: f.now, sleep: f.sleep };
  const a = await collect({ ...o, target: 520 }); assert.equal(a.end, 'objectif'); assert.equal(a.matches, 520); assert.ok(f.calls.every((c) => c.key === KEY));
  assert.ok(f.calls.some((c) => c.host === 'euw1' && c.url.includes('/league/'))); assert.ok(f.calls.filter((c) => c.url.includes('/match/')).every((c) => c.host === 'europe'));
  const s = stats.load(dir, '16.24.1'); assert.equal(s.matches, 520); assert.deepEqual(Object.keys(s.tiers).sort(), ['BRONZE', 'SILVER']);
  const file = path.join(dir, 'monde', '16.24.jsonl'); fs.appendFileSync(file, '{"i":"EUW1_coupé'); // panne pendant une écriture
  const n = f.calls.length; const b = await collect({ ...o, target: 600, random: rng(4) }); assert.equal(b.matches, 600); assert.ok(f.calls.length > n);
  const ids = store(dir).read('16.24').map((g) => g.i); assert.equal(ids.length, 600); assert.equal(new Set(ids).size, 600);
  const all = fs.readFileSync(file, 'utf8') + fs.readFileSync(path.join(dir, stats.FILE), 'utf8'); assert.doesNotMatch(all, /SECRET|RGAPI|puuid|"P\d/);
  // Relance : les statistiques sont recalculées tout de suite, sans attendre 500 nouvelles parties.
  fs.rmSync(path.join(dir, stats.FILE)); let ready = false; await collect({ ...o, target: 900, stop: () => { ready ||= fs.existsSync(path.join(dir, stats.FILE)); return true; } }); assert.ok(ready); assert.ok(Math.abs(stats.load(dir, '16.24.1').norm(1, 'JUNGLE', true).kp - 80) < 0.5);
  const c = await collect({ ...o, target: 900, stop: () => true }); assert.equal(c.end, 'arrêt'); assert.equal(c.matches, 600);
});

test('collecte : le patch précédent complète un nouveau patch, les plus anciens sont laissés', async (t) => {
  const f = await fakeRiot(t, (url) => { const m = /matches\/EUW1_(\d+)$/.exec(url); if (!m) return null; const k = Number(m[1]) % 4; return { body: riotMatch(Number(m[1]), { version: ['17.1.1.1', '17.1.1.1', '16.24.9.9', '16.22.1.1'][k] }) }; });
  const dir = tmp(t); await collect({ api: f.api, dir, patch: '17.1', tiers: ['BRONZE'], target: 120, random: rng(5), now: f.now, sleep: f.sleep });
  const db = store(dir); assert.equal(db.count['17.1'], 120); assert.ok(db.count['16.24'] > 20); assert.equal(db.count['16.22'], undefined);
  const raw = JSON.parse(fs.readFileSync(path.join(dir, stats.FILE), 'utf8')); assert.deepEqual(raw.patches, ['17.1', '16.24']); assert.equal(raw.matches, db.count['17.1'] + db.count['16.24']);
});

test('collecte : s’arrête d’elle-même quand il n’y a plus rien de neuf', async (t) => {
  const f = await fakeRiot(t, (url) => (url.includes('/ids?') ? { body: [] } : null));
  const r = await collect({ api: f.api, dir: tmp(t), patch: '16.24', tiers: ['BRONZE'], target: 10, random: rng(6), now: f.now, sleep: f.sleep }); assert.equal(r.end, 'épuisé'); assert.equal(r.stats, null);
});

test('quota : jamais plus de 100 requêtes en 2 minutes ni 20 par seconde', async (t) => {
  const f = await fakeRiot(t); const at = []; const stamp = async () => { await f.api.region('/lol/match/v5/matches/EUW1_1'); at.push(f.clock.t); };
  for (let i = 0; i < 350; i++) await stamp();
  for (const [n, s] of [[20, 1], [100, 120]]) for (let i = 0; i + n < at.length; i++) assert.ok(at[i + n] - at[i] >= s * 1000, `${n} en ${s} s, requête ${i}`);
  assert.ok(f.clock.slept < 500000); // sans attendre inutilement : 350 requêtes tiennent en moins de 8 min 20
  const before = f.clock.slept; await f.api.platform('/x'); assert.equal(f.clock.slept, before); // autre région, autre quota
  assert.deepEqual(parseLimits('500:10,30000:600'), [[500, 10], [30000, 600]]); assert.equal(parseLimits(null), null); assert.equal(parseLimits('abc'), null);
});

test('erreurs : pause demandée respectée, panne passagère réessayée, clé refusée sans être révélée', async (t) => {
  let step = 0; const f = await fakeRiot(t, () => { step++; return step === 1 ? { code: 429, headers: { 'Retry-After': '30' } } : step === 2 ? { code: 503 } : step === 3 ? { body: { ok: 1 } } : { code: 403 }; });
  assert.deepEqual(await f.api.region('/x'), { ok: 1 }); assert.ok(f.clock.slept >= 31000);
  await assert.rejects(f.api.region('/x'), (e) => e instanceof KeyError && !e.message.includes('RGAPI'));
  const dir = tmp(t); await assert.rejects(collect({ api: f.api, dir, patch: '16.24', tiers: ['BRONZE'], target: 10, now: f.now, sleep: f.sleep }), KeyError);
  assert.throws(() => client({ key: KEY, platform: 'xx1' }), /Serveur inconnu/);
});

test('clé : lue malgré du texte autour, vérifiée en quelques appels, jamais publiée avec l’application', async (t) => {
  const dir = tmp(t); const f = path.join(dir, 'cle-riot.txt'); assert.equal(readKey(dir), null);
  for (const b of [`\uFEFF ma clé : ${KEY}\r\n`, Buffer.from(`\uFEFF${KEY}`, 'utf16le')]) { fs.writeFileSync(f, b); assert.equal(readKey(dir), KEY); }
  fs.writeFileSync(f, 'RGAPI-1234'); assert.equal(readKey(dir), null);
  const r = await fakeRiot(t); assert.equal((await verify({ api: r.api, tier: 'BRONZE', now: r.now })).patch, '16.24'); assert.ok(r.calls.length <= 4);
  const { ALLOWED } = require('../lib/update'); assert.ok(ALLOWED.test('lib/stats.js')); assert.ok(!ALLOWED.test('collecte/collecte.js'));
  const root = path.join(__dirname, '..'); assert.doesNotMatch(fs.readFileSync(path.join(root, 'installeur', 'paquet.ps1'), 'utf8'), /collecte/); assert.match(fs.readFileSync(path.join(root, '.gitignore'), 'utf8'), /^data\/$/m);
  for (const d of ['lib', 'public', 'collecte']) for (const e of fs.readdirSync(path.join(root, d))) if (/\.(js|cmd)$/.test(e)) assert.doesNotMatch(fs.readFileSync(path.join(root, d, e), 'utf8'), /RGAPI-[0-9a-f]{8}-/i, e);
});
