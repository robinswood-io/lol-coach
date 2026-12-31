// Champions adaptés au style : parties inventées où l'on sait de quoi dépendent les victoires de chaque champion.
const test = require('node:test');
const assert = require('node:assert');
const style = require('../lib/style');
const stats = require('../lib/stats');
const { recommend } = require('../lib/recommend');

function rng(seed) { let s = seed; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; }
const NEEDY = 1; const CALM = 2; const PLAIN = 3; // gagne seulement avec des dégâts ; gagne sans en faire ; entre les deux
/** Jungle : la victoire dépend de la part de dégâts, plus ou moins selon le champion. */
function world(n) {
  const r = rng(7); const list = [];
  for (let i = 0; i < n; i++) {
    const c = [[NEEDY, CALM, PLAIN][i % 3], [NEEDY, CALM, PLAIN][Math.floor(i / 3) % 3]]; const x = [r(), r()]; const need = { [NEEDY]: 0.9, [CALM]: 0, [PLAIN]: 0.45 };
    const edge = need[c[0]] * (x[0] - 0.5) - need[c[1]] * (x[1] - 0.5); const win = r() < 0.5 + edge ? 1 : 0;
    const p = []; for (const t of [0, 1]) for (let k = 0; k < 5; k++) p.push([k === 1 ? c[t] : 100 + k, k, t, t === 0 ? win : 1 - win, 8010, 8400, [4, 14], [], 3 + Math.floor(r() * 5), 3 + Math.floor(r() * 5), 4 + Math.floor(r() * 6), 150 + Math.floor(r() * 40), 11000, 20, k === 1 ? 6000 + 24000 * x[t] : 18000]);
    list.push({ i: `g${i}`, v: '16.24', b: 'SILVER', d: 1800, x: [], p });
  }
  return list;
}
const raw = JSON.parse(JSON.stringify(stats.aggregate(world(3000), { patch: '16.24' }))); const st = stats.open(raw, '16.24.1');
/** Parties du joueur avec un champion donné. low : part de dégâts nettement sous la moyenne. */
const mine = (n, o = {}) => Array.from({ length: n }, (_, i) => ({ gameId: i, date: 1e6 - i, queueId: 420, role: 'JUNGLE', championId: PLAIN, duration: 1800, win: i % 2 === 0, k: 5, d: 5, a: 6 + (i % 3), m: { kp: 44 + (i % 5), csMin: 5.6 + (i % 3) / 10, dmgShare: 9 + (i % 4) }, ...o }));

test('style : chaque champion est jugé sur ce dont dépendent ses victoires', () => {
  const s = st.style('JUNGLE'); const i = style.KEYS.indexOf('dmg'); assert.ok(s.champs[NEEDY].b[i] > 0.05, `${s.champs[NEEDY].b}`); assert.ok(s.champs[CALM].b[i] < -0.05); assert.ok(Math.abs(s.champs[PLAIN].b[i]) < 0.04);
  assert.ok(s.sd.every((x) => x > 0)); assert.ok(s.champs[PLAIN].norm[1][0] > 300); assert.equal(st.style('XYZ'), null);
});

test('style : peu de dégâts oriente vers le champion qui s’en passe, et l’inverse', () => {
  const low = style.profile(mine(20), 'JUNGLE', st); const t = low.traits.find((x) => x.key === 'dmg'); assert.ok(t.clear && t.z < 0); assert.match(t.text, /plus petite part/);
  assert.ok(low.fit(CALM).v > 1); assert.ok(low.fit(NEEDY).v < -1); assert.match(low.fit(CALM).parts[0].t, /sans faire beaucoup de dégâts/); assert.match(low.fit(NEEDY).parts[0].t, /Demande plus de dégâts/);
  const high = style.profile(mine(20).map((g) => ({ ...g, m: { ...g.m, dmgShare: 26 + (g.gameId % 4) } })), 'JUNGLE', st); assert.ok(high.fit(CALM).v < 0 && high.fit(NEEDY).v > 0); assert.match(high.fit(NEEDY).parts[0].t, /Profite de tes gros dégâts/); assert.equal(low.fit(999), null);
});

test('style : rien sans assez de parties, ni avec un fichier d’une version précédente', () => {
  assert.equal(style.profile(mine(9), 'JUNGLE', st), null); assert.equal(style.profile(mine(20, { queueId: 400 }), 'JUNGLE', st), null); assert.equal(style.profile(mine(20, { duration: 600 }), 'JUNGLE', st), null); assert.equal(style.profile(mine(20), 'TOP', st), null); assert.equal(style.profile(mine(20), 'JUNGLE', null), null);
  const old = JSON.parse(JSON.stringify(raw)); delete old.styles; assert.equal(style.profile(mine(20), 'JUNGLE', stats.open(old, '16.24.1')), null);
  assert.deepEqual(style.finish({}), {}); const few = {}; for (const g of world(100)) style.add(few, g, stats.ROLES); assert.deepEqual(style.finish(few), {});
  // Un trait qui change sans cesse d'une partie à l'autre, autour de la moyenne, ne pèse rien.
  const wild = style.profile(mine(20).map((g) => ({ ...g, m: { ...g.m, dmgShare: g.gameId % 4 < 2 ? 8 : 31 } })), 'JUNGLE', st).traits.find((x) => x.key === 'dmg'); assert.equal(wild.clear, false); assert.ok(Math.abs(wild.use) < 0.02);
  // Un écart régulier mais infime n'est pas annoncé comme un trait.
  const tiny = style.profile(mine(20), 'JUNGLE', st).traits.find((x) => x.key === 'deaths'); assert.ok(Math.abs(tiny.z) < 0.2); assert.equal(tiny.clear, false);
});

const champ = (id, name) => ({ id, name, icon: '', classes: ['tank'], damage: 2, tank: 2, cc: 2, mobility: 2, utility: 1, magic: false, ranged: false, hard: 1, roles: { JUNGLE: 5 }, share: { JUNGLE: 1 } });
const champs = [champ(NEEDY, 'Exigeant'), champ(CALM, 'Tranquille'), champ(PLAIN, 'Moyen')]; const data = { champs, byId: new Map(champs.map((c) => [c.id, c])) };

test('style : liste affichée, champions connus, à essayer et à éviter', () => {
  const p = style.profile(mine(20), 'JUNGLE', st); const o = { stats: st, data, games: [...mine(20), ...mine(3, { championId: NEEDY })], mastery: [] }; const v = style.view(p, o);
  assert.deepEqual(v.learn.map((x) => x.name), ['Tranquille']); assert.deepEqual(v.avoid.map((x) => x.name), ['Exigeant', 'Moyen']); assert.ok(v.avoid[0].total < v.avoid[1].total); assert.equal(v.avoid[0].played.n, 3); assert.equal(v.learn[0].played, null); assert.ok(v.learn[0].parts.every((x) => Number.isFinite(x.v)));
  assert.deepEqual(style.view(p, { ...o, mastery: [{ championId: CALM, championPoints: 50000 }] }).known.map((x) => x.name), ['Tranquille']); assert.equal(style.view(null, o), null);
});

test('style : sans trait marqué, la force du champion décide et la liste reste utile', () => {
  const same = mine(20).map((g) => { const n = st.style('JUNGLE').champs[PLAIN].norm[g.win ? 1 : 0]; const w = (g.gameId % 4 < 2 ? 1 : -1) / 10; return { ...g, m: { kp: n[1] + w, csMin: n[2] + w / 10, dmgShare: n[3] + w } }; });
  const p = style.profile(same, 'JUNGLE', st); assert.ok(p.traits.filter((t) => ['kp', 'cs', 'dmg'].includes(t.key)).every((t) => !t.clear && t.use === 0));
  const calm = { ...p, traits: p.traits.map((t) => ({ ...t, clear: false })), fit: () => ({ v: 0, parts: [] }) }; const strong = { ...st, champ: (id, r) => ({ ...st.champ(id, r), rate: id === CALM ? 0.53 : 0.5 }) };
  const v = style.view(calm, { stats: strong, data, games: same, mastery: [] }); assert.deepEqual(v.learn.map((x) => [x.name, x.total]), [['Tranquille', 3]]); assert.deepEqual(v.avoid, []);
});

test('style : compte dans les suggestions de la sélection, sans jamais dominer', () => {
  const session = { step: 'pick', role: 'JUNGLE', bans: [], allies: [], enemies: [], bench: null, me: { championId: 0, intent: 0 } }; const profile = { n: 0, w: 0, champ: {}, vs: {}, duo: {}, roles: {}, mastery: {}, gold: {}, goldAll: [], base: 0.5 };
  const run = (s, role = 'JUNGLE') => recommend({ ...session, role }, { profile, data, pickable: null, stats: null, style: s }).picks; const part = (l, n) => l.find((x) => x.name === n).parts.find((x) => x.kind === 'style');
  const s = style.profile(mine(20), 'JUNGLE', st); const l = run(s); assert.equal(l[0].name, 'Tranquille'); assert.match(part(l, 'Tranquille').t, /^Va bien avec ton style : gagne même/); assert.match(part(l, 'Exigeant').t, /^Va moins avec ton style : demande plus/);
  for (const x of l) assert.ok(x.parts.filter((y) => y.kind === 'style').every((y) => Math.abs(y.v) <= 3)); assert.equal(part(run(null), 'Tranquille'), undefined);
});

test('style : un champion à essayer selon le profil est proposé en sélection, à part et sans déloger les tiens', () => {
  const more = [...champs, champ(4, 'Connu'), champ(5, 'Maîtrisé')]; const D = { champs: more, byId: new Map(more.map((c) => [c.id, c])) }; const s = style.profile(mine(20), 'JUNGLE', st); const list = style.view(s, { stats: st, data: D, games: mine(20), mastery: [] }).learn.map((x) => x.id); assert.deepEqual(list, [CALM]);
  const own = { [PLAIN]: { n: 20, w: 10 }, [`${PLAIN}:JUNGLE`]: { n: 20, w: 10 }, [NEEDY]: { n: 3, w: 1 }, [`${NEEDY}:JUNGLE`]: { n: 3, w: 1 } }; const base = { n: 23, w: 11, champ: own, vs: {}, duo: {}, roles: {}, mastery: { 4: 6000, 5: 9000 }, gold: {}, goldAll: [], base: 0.5 };
  const session = { step: 'pick', role: 'JUNGLE', bans: [], allies: [], enemies: [], bench: null, me: { championId: 0, intent: 0 } }; const run = (o = {}, p = {}, x = {}) => recommend({ ...session, ...o }, { profile: { ...base, ...p }, data: D, pickable: null, stats: st, style: s, ...x });
  const r = run(); assert.equal(r.fresh.name, 'Tranquille'); assert.equal(r.fresh.parts[0].kind, 'style'); assert.equal(r.picks.length, 4); assert.ok(!r.picks.some((x) => x.id === CALM)); assert.ok(r.fresh.score >= r.picks.at(-1).score);
  assert.deepEqual(r.picks, run({}, {}, { stats: st }).picks); assert.equal(run({ bans: [CALM] }).fresh, null); assert.equal(run({}, {}, { pickable: [NEEDY, PLAIN, 4, 5] }).fresh, null); // banni, ou pas possédé
  assert.equal(run({}, {}, { style: null }).fresh, null); assert.equal(run({}, {}, { stats: null }).fresh, null); assert.equal(run({ role: 'TOP' }).fresh, null); // sans style ou sans statistiques à ce rôle
  const known = run({}, { mastery: { ...base.mastery, [CALM]: 50000 } }); assert.equal(known.fresh, null); assert.ok(known.picks.some((x) => x.id === CALM)); // déjà maîtrisé : dans la liste normale
  // Moins bon que tous les champions affichés : pas proposé.
  const strong = Object.fromEntries([PLAIN, NEEDY, 4, 5].map((id) => [id, 900000])); const rich = run({}, { mastery: strong }); assert.ok(rich.fresh === null || rich.fresh.score >= rich.picks.at(-1).score);
});
