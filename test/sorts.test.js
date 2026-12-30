// Sorts d'invocateur et ordre des compétences. Aucun accès à Internet : les réponses sont inventées.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const spells = require('../lib/spells');
const skills = require('../lib/skills');
const stats = require('../lib/stats');
const lcu = require('../lib/lcu');
const band = require('../lib/band');

test('sorts : la paire courante d’abord, le Châtiment en jungle et seulement là', () => {
  const w = (ids, o = {}) => ({ ids, n: 500, share: 0.6, win: 0.5, ...o }); const ids = (o) => spells.choose(o).map((x) => x.ids);
  assert.deepEqual(ids({ role: 'MIDDLE', riot: [4, 14], world: [w([4, 12]), w([4, 14]), w([4, 21])] }), [[4, 12], [4, 14]]);
  assert.deepEqual(ids({ role: 'MIDDLE', riot: [4, 14], world: [] }), [[4, 14]]); assert.deepEqual(ids({ role: 'TOP', riot: [4, 14], world: null }), [[4, 14]]);
  assert.deepEqual(ids({ role: 'JUNGLE', riot: [4, 14], world: [w([4, 14])] }), [[4, 11]]); assert.deepEqual(ids({ role: 'JUNGLE', riot: [6, 11], world: [] }), [[6, 11]]);
  assert.deepEqual(ids({ role: 'TOP', riot: [4, 11], world: [] }), []); assert.deepEqual(ids({ role: null, riot: [4, 32], world: null }), [[4, 32]]);
  for (const riot of [undefined, [], [4], [4, 4], [4, 999], [4, 14, 12]]) assert.deepEqual(ids({ role: 'MIDDLE', riot, world: null }), []);
  const x = spells.choose({ role: 'MIDDLE', riot: [4, 14] })[0]; assert.equal(x.n, undefined); assert.equal(x.spells[0].name, 'Saut éclair'); assert.match(x.spells[0].icon, /summoner_flash\.png$/);
});

test('sorts : chacun garde sa touche', () => {
  assert.deepEqual(spells.place([4, 14], [4, 11]), [4, 11]); assert.deepEqual(spells.place([14, 4], [4, 11]), [11, 4]); assert.deepEqual(spells.place([14, 4], [14, 12]), [14, 12]);
  assert.deepEqual(spells.place([4, 14], [14, 12]), [12, 14]); assert.deepEqual(spells.place([6, 3], [4, 12]), [4, 12]); assert.deepEqual(spells.place(null, [4, 12]), [4, 12]);
});

test('sorts : choisis après validation, jamais imposés', async () => {
  let duo = [14, 4]; let keep = true; const calls = [];
  const srv = http.createServer((q, r) => { let b = ''; q.on('data', (x) => { b += x; }); q.on('end', () => {
    if (q.method === 'PATCH') { calls.push([q.url, b]); const o = JSON.parse(b); if (keep) duo = [o.spell1Id, o.spell2Id]; r.writeHead(204); return r.end(); }
    r.writeHead(200); r.end(JSON.stringify({ localPlayerCellId: 3, myTeam: [{ cellId: 2, spell1Id: 1, spell2Id: 3 }, { cellId: 3, spell1Id: duo[0], spell2Id: duo[1] }] })); }); });
  await new Promise((r) => { srv.listen(0, '127.0.0.1', r); }); const conn = { protocol: 'http', port: srv.address().port, password: 'x' };
  const list = [{ ids: [4, 11] }, { ids: [6, 11] }]; const s = spells.start(); const go = (o, at = 1) => spells.follow(conn, s, { champion: 5, list, now: duo, ready: true, auto: true, ...o }, at);
  try {
    await go({ auto: false }); await go({ ready: false }); await go({ list: [] }); assert.equal(calls.length, 0); assert.equal(s.status, 'idle'); // rien sans validation ni champion verrouillé
    await go({}); assert.equal(s.status, 'ok'); assert.deepEqual(duo, [11, 4]); assert.deepEqual(calls, [['/lol-champ-select/v1/session/my-selection', '{"spell1Id":11,"spell2Id":4}']]);
    duo = [4, 11]; await go({}); assert.equal(s.status, 'ok'); assert.equal(calls.length, 1); // touches inversées par le joueur : respecté
    duo = [4, 14]; await go({}); await go({}); assert.equal(s.status, 'edited'); assert.equal(calls.length, 1); await go({ champion: 6 }); assert.equal(calls.length, 1); // sorts changés par le joueur : plus rien, même après un échange
    Object.assign(s, { champion: 5, choice: '6-11', force: true, last: null, status: 'idle' }); await go({ auto: false, ready: false }); assert.equal(s.status, 'ok'); assert.deepEqual(duo, [6, 11]); // clic explicite, seconde paire
    const f = spells.start(); keep = false; duo = [4, 14]; const bad = (at) => spells.follow(conn, f, { champion: 5, list, now: duo, ready: true, auto: true }, at); const n = calls.length;
    await bad(1000); assert.equal(f.status, 'error'); await bad(2000); assert.equal(calls.length, n + 1); await bad(7000); assert.equal(calls.length, n + 2); // refusé : nouvel essai après 5 s
    for (const x of [[4], [4, 4], [4, 999], ['4', 14], null]) await assert.rejects(lcu.writeSpells(conn, x)); assert.equal(calls.length, n + 2);
  } finally { srv.close(); srv.closeAllConnections?.(); }
  assert.equal(spells.mine({ localPlayerCellId: 0, myTeam: [{ cellId: 0, spell1Id: 0, spell2Id: 4 }] }), null); assert.equal(spells.mine(null), null);
});

test('statistiques : paires de sorts courantes, popularité et victoires', () => {
  const list = []; const add = (n, duo, wins) => { for (let i = 0; i < n; i++) { const w = i < wins ? 1 : 0;
    list.push({ i: `x${list.length}`, v: '16.24', b: 'SILVER', d: 1800, x: [], p: Array.from({ length: 10 }, (_, k) => [k === 1 ? 30 : 100 + k, k % 5, k < 5 ? 0 : 1, k < 5 ? w : 1 - w, 8010, 8400, k === 1 ? duo : k % 5 === 1 ? [4, 11] : [4, 14], [], 1, 1, 1, 1, 1, 1, 1]) }); } };
  add(300, [3, 11], 132); add(270, [4, 11], 160); add(40, [6, 11], 40); // la troisième gagne toujours, mais elle est trop rare pour compter
  const raw = JSON.parse(JSON.stringify(stats.aggregate(list, { patch: '16.24' }))); const st = stats.open(raw, '16.24.1'); const l = st.spells(30, 'JUNGLE');
  assert.deepEqual(l.map((x) => x.ids), [[4, 11], [3, 11]]); assert.equal(l[0].n, 270); assert.ok(Math.abs(l[0].win - 160 / 270) < 1e-9); assert.ok(Math.abs(l[0].share - 270 / 610) < 1e-9);
  assert.deepEqual(st.spells(30, 'TOP'), []); assert.deepEqual(st.spells(999, 'TOP'), []);
  for (const c of Object.values(raw.champs)) for (const s of Object.values(c)) delete s.spells; // fichier d'une version précédente
  assert.deepEqual(stats.open(raw, '16.24.1').spells(30, 'JUNGLE'), []);
});

const E = (o) => ({ MapId: 11, Position: 'middle', mEarlyLevelOverrides: [0, 2, 1, 0], __type: 'RecSpellRankUpInfo', ...o });
test('compétences : ordre de Riot selon le rôle, entrées incohérentes écartées', () => {
  const bin = { a: { RecSpellRankUpInfos: [E({ IsDefaultRecommendation: true }), E({ Position: 'Top', mDefaultPriority: [3, 2, 0, 1] }), E({ MapId: 12, Position: 'None', mDefaultPriority: [3, 1, 0, 2] }), E({ Position: undefined }), E({ mDefaultPriority: [2, 0, 1, 4294967295] }), E({ mEarlyLevelOverrides: [0] }), E({ mEarlyLevelOverrides: undefined })] }, b: { autre: 1 }, c: null };
  const l = skills.read(bin); assert.equal(l.length, 3); assert.deepEqual(skills.read(null), []); const entry = { list: l, spells: ['Q', 'W', 'E', 'R'].map((k) => ({ name: `sort ${k}`, icon: null })) };
  const keys = (x) => x.max.map((y) => y.key).join(''); const mid = skills.order(103, entry, 'MIDDLE', 11);
  assert.equal(keys(mid), 'QWE'); assert.deepEqual(mid.first, ['Q', 'E', 'W', 'Q']); assert.equal(mid.ult, true); assert.equal(mid.from, null); assert.equal(mid.max[0].name, 'sort Q');
  assert.equal(keys(skills.order(103, entry, 'TOP', 11)), 'EQW'); const jg = skills.order(103, entry, 'JUNGLE', 11); assert.equal(keys(jg), 'QWE'); assert.equal(jg.from, 'MIDDLE');
  const aram = skills.order(103, entry, null, 12); assert.equal(keys(aram), 'WQE'); assert.equal(aram.from, null); assert.equal(skills.order(103, entry, 'TOP', 30), null);
  const udyr = skills.order(77, { ...entry, list: skills.read({ a: { RecSpellRankUpInfos: [E({ Position: 'jungle', mDefaultPriority: [0, 2, 1, 3] })] } }) }, 'JUNGLE', 11); assert.equal(keys(udyr), 'QEWR'); assert.equal(udyr.ult, false);
});

test('compétences : lues une fois par patch, sans bloquer ni insister', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-skills-')); let calls = []; let down = false; let t = 0;
  const json = async (url) => { calls.push(url); if (down) throw new Error('hors ligne'); return url.endsWith('.bin.json') ? { x: { RecSpellRankUpInfos: [E()] } } : { alias: 'Ahri', spells: [{ spellKey: 'q', name: 'Orbe', abilityIconPath: '/lol-game-data/assets/ASSETS/Characters/Ahri/Q.png' }] }; };
  const make = (version) => skills.create({ dir, version, json, now: () => t }); const a = make('16.24.1');
  try {
    assert.equal(a.peek(103, 'MIDDLE', 11), null); a.peek(103, 'MIDDLE', 11); const x = await a.get(103, 'MIDDLE', 11); assert.equal(calls.length, 2); // demandé trois fois, lu une seule
    assert.equal(x.max[0].name, 'Orbe'); assert.match(x.max[0].icon, /\/assets\/characters\/ahri\/q\.png$/); assert.match(calls[1], /characters\/ahri\/ahri\.bin\.json$/); assert.ok(a.peek(103, 'MIDDLE', 11));
    calls = []; assert.ok(make('16.24.1').peek(103, 'MIDDLE', 11)); assert.equal(calls.length, 0); // gardé pour ce patch
    const next = make('16.25.1'); assert.equal(next.peek(103, 'MIDDLE', 11), null); assert.ok(await next.get(103, 'MIDDLE', 11)); assert.equal(a.peek(523, 'BOTTOM', 11), null); assert.equal(a.peek(null, 'TOP', 11), null);
    down = true; const b = make('16.26.1'); calls = []; assert.equal(await b.get(1, 'TOP', 11), null); assert.equal(await b.get(1, 'TOP', 11), null); assert.equal(calls.length, 1); t = 61000; await b.get(1, 'TOP', 11); assert.equal(calls.length, 2);
  } finally { await new Promise((r) => { setTimeout(r, 30); }); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('bandeau : ordre des compétences en tout début de partie seulement', () => {
  const show = (t, o = {}, level = 0) => { const rec = { samples: [[10, 500, 1, 0, 0]], buys: [], have: {}, clock: { t, at: Date.now() }, now: { t, gold: 100, cs: 0, deaths: 0, ka: 0, team: 0, level: 1, dead: false, ...o } };
    return JSON.stringify(band.cells({ goal: null, rec, role: 'MIDDLE', trends: [], avg: {}, champs: [], games: [], level, skills: { first: ['Q', 'E', 'W', 'Q'], max: [{ key: 'Q' }, { key: 'W' }, { key: 'E' }] } })); };
  assert.match(show(80), /Q E W Q/); assert.match(show(80), /Q > W > E/); assert.doesNotMatch(show(230), /Q > W > E/); assert.doesNotMatch(show(80, { dead: true }), /Q > W > E/); assert.doesNotMatch(show(80, {}, 1), /Q > W > E/); // retiré dès Platine
});
