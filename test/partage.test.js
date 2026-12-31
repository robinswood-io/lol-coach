// Statistiques livrées avec l'application : choix selon le rang, fabrication sans donnée de joueur, collecte des autres rangs, usage sans clé.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const { EventEmitter } = require('events');
const champions = require('../lib/champions');
const itemData = require('../lib/items');
const stats = require('../lib/stats');
const partage = require('../lib/partage');
const pilote = require('../lib/pilote');
const { KEY_FILE, collect, publish, store } = require('../lib/collecte');
const { client } = require('../lib/riot');
const { ALLOWED } = require('../lib/update');
const faux = require('../demo/faux-riot');

const root = path.join(__dirname, '..');
const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lolcoach-partage-')); t.after(() => fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })); return d; };
/** Partie réduite complète, avec un numéro de partie comme dans la vraie collecte. */
const game = (i, b, v = '16.24') => ({ i: `EUW1_${7000000000 + i}`, v, b, d: 1800, x: [], p: Array.from({ length: 10 }, (_, k) => [1 + k, k % 5, k < 5 ? 0 : 1, (k < 5) === (i % 2 === 0) ? 1 : 0, 8010, 8400, [4, 14], [], 5, 5, 6, 150, 11000, 20, 15000 + k]) });
const games = (n, b, v, from = 0) => Array.from({ length: n }, (_, i) => game(from + i, b, v));
/** Statistiques brutes minimales. */
const raw = (matches, tiers, patch = '16.24') => ({ format: 1, patch, patches: [patch], matches, tiers: Object.fromEntries(tiers.map((t) => [t, matches / tiers.length])), champs: {}, duels: {} });
const LOW = raw(30000, ['BRONZE', 'SILVER']); const MID = raw(15000, ['GOLD', 'PLATINUM']); const HIGH = raw(15000, ['EMERALD', 'DIAMOND']);

test('choix : le groupe de rangs le plus proche, sans jamais prétendre couvrir un rang absent', () => {
  const go = (tier, o = {}) => { const r = partage.choose({ own: null, tier, version: '16.24.1', shared: [LOW, MID, HIGH], ...o }); return r && [Object.keys(r.stats.tiers).join(), r.near]; };
  assert.deepEqual(go('SILVER'), ['BRONZE,SILVER', true]); assert.deepEqual(go('PLATINUM'), ['GOLD,PLATINUM', true]); assert.deepEqual(go('DIAMOND'), ['EMERALD,DIAMOND', true]);
  assert.deepEqual(go('IRON'), ['BRONZE,SILVER', false]); assert.deepEqual(go('CHALLENGER'), ['EMERALD,DIAMOND', false]); assert.deepEqual(go(null), ['BRONZE,SILVER', false]); assert.deepEqual(go('INCONNU'), ['BRONZE,SILVER', false]);
  assert.deepEqual(go('GOLD', { shared: [LOW] }), ['BRONZE,SILVER', false]); assert.equal(go('GOLD', { shared: [] }), null);
});

test('choix : tes propres parties passent devant quand elles conviennent mieux', () => {
  const go = (own, o = {}) => { const r = partage.choose({ own, tier: 'GOLD', version: '16.24.1', shared: [LOW, MID], ...o }); return r && [r.shared, r.stats.matches, r.stats.patch]; };
  assert.deepEqual(go(raw(20000, ['GOLD', 'PLATINUM'])), [false, 20000, '16.24']); assert.deepEqual(go(raw(15000, ['GOLD', 'PLATINUM'])), [false, 15000, '16.24']); // à égalité, les tiennes
  assert.deepEqual(go(raw(800, ['GOLD', 'PLATINUM'])), [true, 15000, '16.24']); // trop peu pour l'instant
  assert.deepEqual(go(raw(4000, ['GOLD', 'PLATINUM'], '17.1'), { version: '17.1.1' }), [false, 4000, '17.1']); // nouveau patch
  assert.deepEqual(go(raw(4000, ['GOLD', 'PLATINUM']), { shared: [LOW] }), [false, 4000, '16.24']); // ton rang avant le nombre
  assert.deepEqual(go(raw(800, ['GOLD', 'PLATINUM']), { shared: [] }), [false, 800, '16.24']); // rien d'autre
  assert.equal(go(null, { version: '17.3.1' }), null); assert.deepEqual(go({ format: 99 }), [true, 15000, '16.24']); // trop anciennes ; fichier illisible
});

test('fabrication : un résumé par groupe assez fourni, complété par le patch précédent', () => {
  const list = [...games(5200, 'BRONZE'), ...games(300, 'SILVER', '16.23', 6000), ...games(300, 'SILVER', '16.22', 7000), ...games(4000, 'GOLD', '16.24', 8000)]; const out = partage.build(list, { patch: '16.24', before: '16.23' });
  assert.equal(out.length, 1); assert.equal(out[0].matches, 5500); assert.deepEqual(out[0].patches, ['16.24', '16.23']); assert.deepEqual(out[0].tiers, { BRONZE: 5200, SILVER: 300 });
  assert.ok(partage.choose({ own: null, tier: 'BRONZE', version: '16.24.1', shared: out }).stats.style('JUNGLE')); // de quoi calculer aussi le style
});

test('fabrication : fichier accepté par les mises à jour, sans partie ni joueur, et livré seulement sur demande', (t) => {
  const dir = tmp(t); fs.mkdirSync(path.join(dir, 'monde')); const file = path.join(dir, 'monde', '16.24.jsonl'); const out = path.join(dir, 'stats-partagees.js');
  const run = () => spawnSync(process.execPath, [path.join(root, 'installeur', 'partager.js'), dir, out], { encoding: 'utf8', windowsHide: true });
  fs.writeFileSync(file, games(100, 'BRONZE').map((g) => `${JSON.stringify(g)}\n`).join('')); assert.equal(run().status, 1); assert.ok(!fs.existsSync(out));
  const text = `${games(5100, 'BRONZE').map((g) => `${JSON.stringify(g)}\n`).join('')}{"i":"EUW1_coupé`; fs.writeFileSync(file, text); const r = run(); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /GOLD et PLATINUM/);
  assert.equal(fs.readFileSync(file, 'utf8'), text); // données seulement lues
  assert.equal(require(out)[0].matches, 5100); assert.doesNotMatch(fs.readFileSync(out, 'utf8'), /EUW1|7000000|RGAPI|puuid/i); assert.ok(ALLOWED.test('lib/stats-partagees.js'));
  assert.match(fs.readFileSync(path.join(root, '.gitignore'), 'utf8'), /^lib\/stats-partagees\.js$/m); const p = fs.readFileSync(path.join(root, 'installeur', 'paquet.ps1'), 'utf8'); assert.match(p, /if \(Test-Path \$st\) \{ Remove-Item \$st \}/); assert.match(p, /if \(\$Statistiques\) \{ Copy-Item/);
});

test('collecte : les autres rangs sont gardés à part, tes statistiques ne changent pas', async (t) => {
  const f = await faux.start({ limits: '5000:1' }); t.after(f.close); const api = client({ key: 'RGAPI-00000000-0000-0000-0000-000000000000', platform: 'euw1', base: (h) => `${f.base}/${h}` });
  const dir = tmp(t); const o = { api, dir, patch: '16.24' }; const file = path.join(dir, stats.FILE);
  await collect({ ...o, tiers: ['BRONZE', 'SILVER'], target: 60 }); const before = fs.readFileSync(file, 'utf8'); assert.equal(JSON.parse(before).matches, 60);
  const r = await collect({ ...o, tiers: ['GOLD', 'PLATINUM'], target: 40, share: true }); assert.deepEqual([r.end, r.matches, r.stats], ['objectif', 40, null]); assert.equal(fs.readFileSync(file, 'utf8'), before);
  const db = store(dir); assert.equal(db.count['16.24'], 100); assert.equal(db.of('16.24', ['BRONZE', 'SILVER']), 60); assert.equal(db.of('16.24', ['GOLD', 'PLATINUM']), 40); assert.equal(db.of('17.1', ['GOLD']), 0);
  const mix = publish(dir, db, '16.24', Date.now, ['BRONZE', 'SILVER']); assert.equal(mix.matches, 60); assert.ok(Object.keys(mix.tiers).every((x) => ['BRONZE', 'SILVER'].includes(x)), Object.keys(mix.tiers).join()); // relancée ensuite, ta collecte ne mélange pas les rangs
});

test('collecte pilotée : les autres rangs après le tien, seulement si c’est demandé', async (t) => {
  const make = (conf) => { const dir = tmp(t); fs.writeFileSync(path.join(dir, KEY_FILE), 'RGAPI-00000000-0000-0000-0000-000000000000'); if (conf) fs.writeFileSync(path.join(dir, 'collecte.json'), JSON.stringify(conf)); const all = []; const o = { dir, clock: 1e12, all };
    const run = (args) => { const p = new EventEmitter(); p.args = args.slice(2).join(' '); p.send = () => setImmediate(() => p.emit('exit', 0)); p.kill = () => p.emit('exit', 1); all.push(p); return p; }; o.create = () => pilote.create({ dir, run, now: () => o.clock }); o.p = o.create(); return o; };
  const LIVE = { patch: '16.24', region: 'EUW', rank: 'BRONZE' }; const end = (p, m) => { p.emit('message', m); p.emit('exit', 0); };
  const off = make(); off.p.tick(LIVE); end(off.all[0], { end: 'objectif', matches: 30000 }); off.p.tick(LIVE); assert.equal(off.all.length, 1); assert.equal(off.p.view().sharing, false);

  const on = make({ share: true }); const { all } = on; on.p.tick(LIVE); assert.doesNotMatch(all[0].args, /partage/); end(all[0], { end: 'objectif', matches: 30000 }); on.p.tick(LIVE);
  assert.equal(all[1].args, `--serveur euw1 --rangs GOLD,PLATINUM --patch 16.24 --objectif ${pilote.SHARE_TARGET} --partage`); assert.deepEqual([on.p.view().sharing, on.p.view().tiers, on.p.view().status], [true, ['GOLD', 'PLATINUM'], 'running']); on.p.tick(LIVE); assert.equal(all.length, 2);
  // Panne pendant un groupe : ta collecte repart d'abord, puis le même groupe.
  end(all[1], { error: 'other', text: 'panne' }); assert.equal(on.p.view().status, 'wait'); on.p.tick(LIVE); assert.equal(all.length, 2); on.clock += 601e3; on.p.tick(LIVE); assert.doesNotMatch(all[2].args, /partage/); end(all[2], { end: 'objectif', matches: 30000 }); on.p.tick(LIVE); assert.match(all[3].args, /GOLD,PLATINUM.*partage/);
  end(all[3], { end: 'objectif', matches: 15000 }); on.p.tick(LIVE); assert.match(all[4].args, /EMERALD,DIAMOND.*partage/); end(all[4], { end: 'épuisé', matches: 9000 }); on.p.tick(LIVE); assert.equal(all.length, 5); assert.deepEqual([on.p.view().status, on.p.view().tiers], ['done', ['BRONZE', 'SILVER']]);
  // Relance de l'application : les groupes terminés le restent ; au nouveau patch, tout recommence.
  const q = on.create(); q.tick(LIVE); end(all[5], { end: 'objectif', matches: 30000 }); q.tick(LIVE); assert.equal(all.length, 6); q.tick({ ...LIVE, patch: '17.1' }); end(all[6], { end: 'objectif', matches: 30000 }); q.tick({ ...LIVE, patch: '17.1' }); assert.match(all[7].args, /GOLD,PLATINUM --patch 17.1.*partage/);
  // Changement de rang pendant un groupe : ta collecte reprend la main.
  q.tick({ ...LIVE, patch: '17.1', rank: 'SILVER' }); assert.equal(all.length, 8); for (let i = 0; i < 200 && all.length < 9; i++) { await new Promise((r) => setTimeout(r, 10)); q.tick({ ...LIVE, patch: '17.1', rank: 'SILVER' }); } assert.equal(all.length, 9); assert.equal(all[8].args, '--serveur euw1 --rangs SILVER,GOLD --patch 17.1');
});

const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
test('application complète, sans clé : les statistiques fournies servent dès le démarrage', { timeout: 60000 }, async (t) => {
  let srv; const app = fs.mkdtempSync(path.join(os.tmpdir(), 'lolcoach-partage-')); t.after(async () => { if (srv && srv.exitCode == null) { const end = new Promise((r) => srv.once('exit', r)); srv.kill(); await end; } fs.rmSync(app, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }); // l'application d'abord, son dossier ensuite
  for (const x of ['server.js', 'package.json', 'lib', 'public', 'demo']) fs.cpSync(path.join(root, x), path.join(app, x), { recursive: true });
  const dir = path.join(app, 'data-demo'); fs.mkdirSync(dir); const cache = path.join(root, 'data-demo'); fs.mkdirSync(cache, { recursive: true }); const { version } = await champions.load(cache); await itemData.load(cache, version); for (const f of ['champions.json', 'items.json']) fs.copyFileSync(path.join(cache, f), path.join(dir, f));
  const patch = stats.patchOf(version); fs.writeFileSync(path.join(app, 'lib', 'stats-partagees.js'), `module.exports = ${JSON.stringify(partage.build([...games(5000, 'BRONZE', patch), ...games(5000, 'GOLD', patch, 9000)], { patch }))};`);
  const port = await freePort(); let out = ''; srv = spawn(process.execPath, ['server.js', '--demo', '--no-open'], { cwd: app, windowsHide: true, env: { ...process.env, PORT: port, LOLCOACH_RIOT: 'http://127.0.0.1:9', LOLCOACH_PORT: await freePort() } }); for (const s of [srv.stdout, srv.stderr]) s.on('data', (b) => { out += b; });
  let events = ''; const at = Date.now(); const now = () => { try { return JSON.parse(events.split('\n\n').filter((x) => x.startsWith('data: ')).at(-1).slice(6)); } catch { return null; } };
  while (!out.includes('prêt') && Date.now() - at < 30000) await new Promise((r) => setTimeout(r, 100)); http.get({ host: '127.0.0.1', port, path: '/events' }, (r) => r.on('data', (b) => { events += b; }).on('error', () => {})).on('error', () => {});
  while (!(now()?.stats?.tiers?.join() === 'GOLD') && Date.now() - at < 40000) await new Promise((r) => setTimeout(r, 100));
  const s = now(); assert.equal(s.collect.status, 'nokey'); assert.equal(s.shipped, true); assert.deepEqual([s.stats.shared, s.stats.near, s.stats.matches, s.stats.tiers.join()], [true, true, 5000, 'GOLD'], out); // le joueur de démonstration est Or
  assert.ok(!fs.existsSync(path.join(dir, 'stats.json')) && !fs.existsSync(path.join(dir, 'monde')));
});
