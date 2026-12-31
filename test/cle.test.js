// Clé Riot du joueur et collecte lancée par l'application : fausse API, aucune clé réelle.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const champions = require('../lib/champions');
const itemData = require('../lib/items');
const { patchOf } = require('../lib/stats');
const { probe, PLATFORM, REGION } = require('../lib/riot');
const { prune, KEY_FILE } = require('../lib/collecte');
const pilote = require('../lib/pilote');
const faux = require('../demo/faux-riot');

const KEY = 'RGAPI-00000000-0000-0000-0000-000000000000';
const BAD = 'RGAPI-11111111-1111-1111-1111-111111111111';
const root = path.join(__dirname, '..');
const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lolcoach-cle-')); t.after(() => fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })); return d; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, what, ms = 20000) { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error(`Délai dépassé : ${what}`); await wait(100); } }

/** Collectes simulées : elles s'arrêtent quand on le leur demande. */
function runner() {
  const all = []; const run = (args) => { const p = new EventEmitter(); p.args = args; p.send = (m) => { p.got = m; setImmediate(() => p.emit('exit', 0)); }; p.kill = () => p.emit('exit', 1); all.push(p); return p; };
  return { all, run };
}
const LIVE = { patch: '16.24', region: 'EUW', rank: 'BRONZE' };

test('rangs recueillis : le tien et le suivant, sans sortir du classement', () => {
  assert.deepEqual(pilote.tiersFor('BRONZE'), ['BRONZE', 'SILVER']); assert.deepEqual(pilote.tiersFor('IRON'), ['IRON', 'BRONZE']); assert.deepEqual(pilote.tiersFor('EMERALD'), ['EMERALD', 'DIAMOND']);
  for (const t of ['DIAMOND', 'MASTER', 'CHALLENGER']) assert.deepEqual(pilote.tiersFor(t), ['EMERALD', 'DIAMOND']); assert.deepEqual(pilote.tiersFor(null), ['SILVER', 'GOLD']);
  for (const p of Object.values(PLATFORM)) assert.ok(REGION[p], p);
});

test('clé : vérifiée avant d’être enregistrée, jamais dans l’état ni le journal', async (t) => {
  const dir = tmp(t); const file = path.join(dir, KEY_FILE); const { all, run } = runner(); const logs = []; const states = []; let answer = async () => true; const asked = [];
  const p = pilote.create({ dir, run, log: (x) => logs.push(x), onChange: (v) => states.push(v), check: (o) => { asked.push(o); return answer(); } });
  p.tick(LIVE); assert.equal(p.view().status, 'nokey'); assert.equal(all.length, 0); // sans clé, rien ne part
  for (const x of ['', 'RGAPI-1234', 'mon mot de passe', null]) assert.deepEqual(await p.setKey(x), { error: 'format' }); assert.equal(asked.length, 0);
  answer = async () => false; assert.deepEqual(await p.setKey(BAD), { error: 'refused' }); answer = async () => { throw new Error('hors ligne'); }; assert.deepEqual(await p.setKey(KEY), { error: 'network' }); assert.ok(!fs.existsSync(file));
  answer = () => wait(30).then(() => true); assert.deepEqual(await Promise.all([p.setKey(`  ma clé : ${KEY}\n`), p.setKey(KEY)]), [{ ok: true }, { ok: true }]);
  assert.equal(fs.readFileSync(file, 'utf8').trim(), KEY); assert.equal(asked.at(-1).platform, 'euw1'); assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')), []);
  // Une clé refusée ne remplace pas celle qui marche.
  answer = async () => false; await p.setKey(BAD); assert.equal(fs.readFileSync(file, 'utf8').trim(), KEY);
  p.tick(LIVE); assert.equal(all.length, 1); assert.doesNotMatch(JSON.stringify([logs, states, p.view(), all[0].args, fs.readFileSync(path.join(dir, 'collecte.json'), 'utf8')]), /RGAPI/);
  assert.deepEqual(await p.removeKey(), { ok: true }); assert.ok(!fs.existsSync(file)); assert.equal(all[0].got, 'stop'); p.tick(LIVE); assert.equal(all.length, 1); assert.equal(p.view().status, 'nokey');
});

test('collecte pilotée : bons réglages, progression, reprise au bon moment', async (t) => {
  const dir = tmp(t); fs.writeFileSync(path.join(dir, KEY_FILE), KEY); const { all, run } = runner(); let clock = 1e12; const make = () => pilote.create({ dir, run, now: () => clock }); const p = make();
  p.tick({ patch: '16.24' }); assert.equal(p.view().status, 'noserver'); assert.equal(all.length, 0); // League jamais ouvert
  p.tick(LIVE); assert.equal(all.length, 1); assert.equal(all[0].args.slice(2).join(' '), '--serveur euw1 --rangs BRONZE,SILVER --patch 16.24');
  all[0].emit('message', { matches: 120, target: 30000, perMin: null }); all[0].emit('message', { matches: 130, perMin: 25 }); assert.deepEqual([p.view().status, p.view().matches, p.view().target, p.view().perMin], ['running', 130, 30000, 25]);
  p.tick({ patch: '16.24' }); p.tick(LIVE); assert.equal(all.length, 1); // League fermé : la collecte continue avec les mêmes réglages
  // Objectif atteint : repos, puis nouveau patch.
  all[0].emit('message', { end: 'objectif', matches: 30000 }); all[0].emit('exit', 0); assert.equal(p.view().status, 'done'); clock += 3600e3; p.tick(LIVE); assert.equal(all.length, 1); p.tick({ ...LIVE, patch: '17.1' }); assert.equal(all.length, 2);
  // Changement de rang pendant la collecte : elle s'arrête avant de repartir, jamais deux à la fois.
  p.tick({ ...LIVE, patch: '17.1', rank: 'SILVER' }); p.tick({ ...LIVE, patch: '17.1', rank: 'SILVER' }); assert.equal(all.length, 2); await wait(20); assert.equal(all[1].got, 'stop'); assert.equal(all.length, 2); for (let i = 0; i < 200 && all.length < 3; i++) { p.tick({ ...LIVE, patch: '17.1', rank: 'SILVER' }); await wait(10); } assert.equal(all.length, 3); // attend la fin réelle de l'arrêt, même sur un PC chargé
  assert.ok(all[2].args.includes('SILVER,GOLD'));
  // Panne : nouvel essai plus tard, avec l'explication.
  all[2].emit('message', { error: 'busy', text: 'une autre collecte est déjà en cours' }); all[2].emit('exit', 1); assert.equal(p.view().status, 'wait'); assert.match(p.view().error, /autre collecte/); const s = { ...LIVE, patch: '17.1', rank: 'SILVER' }; p.tick(s); assert.equal(all.length, 3); clock += 601e3; p.tick(s); assert.equal(all.length, 4);
  // Clé expirée : pas de nouvel essai avant une nouvelle clé.
  all[3].emit('message', { error: 'key', text: 'refusée' }); all[3].emit('exit', 1); assert.equal(p.view().status, 'refused'); clock += 86400e3; p.tick(s); assert.equal(all.length, 4);
  // Arrêt choisi par le joueur : retenu au prochain démarrage.
  await p.setOn(false); const q = make(); q.tick(s); assert.equal(q.view().status, 'off'); assert.equal(all.length, 4); await q.setOn(true); q.tick(s); assert.equal(all.length, 5);
  // Clics rapprochés : le dernier l'emporte, même si l'arrêt précédent n'est pas terminé.
  const clicks = [q.setOn(false), q.setOn(true), q.setOn(false), q.setOn(true)]; q.tick(s); assert.equal(all.length, 5); await Promise.all(clicks); q.tick(s); assert.equal(all.length, 6); assert.equal(q.view().status, 'running');
});

test('clé testée auprès de Riot : quota épuisé accepté, panne distinguée d’un refus', async (t) => {
  let code = 200; const f = await faux.start({ hook: () => ({ code, body: [] }) }); t.after(f.close); const go = () => probe({ key: KEY, base: (h) => `${f.base}/${h}` });
  assert.equal(await go(), true); code = 429; assert.equal(await go(), true); code = 401; assert.equal(await go(), false); code = 403; assert.equal(await go(), false); code = 500; await assert.rejects(go(), (e) => !e.message.includes('RGAPI'));
  assert.ok(f.calls.every((c) => c.key === KEY && !c.url.includes('RGAPI')));
});

test('clé : ne part que vers Riot, même si une adresse de test est détournée', async () => {
  const file = require.resolve('../lib/riot'); const cached = require.cache[file]; const real = global.fetch; const seen = []; global.fetch = async (u) => { seen.push(String(u)); return new Response('[]'); };
  try {
    for (const x of ['https://exemple.com', 'http://127.0.0.1:80@exemple.com', 'http://127.0.0.1.exemple.com:80', 'http://192.168.1.5:8080']) { process.env.LOLCOACH_RIOT = x; delete require.cache[file]; await require('../lib/riot').probe({ key: KEY }); }
    assert.equal(seen.length, 4); for (const u of seen) assert.equal(new URL(u).origin, 'https://euw1.api.riotgames.com');
  } finally { delete process.env.LOLCOACH_RIOT; global.fetch = real; require.cache[file] = cached; }
});

test('ménage : seuls les patchs trop anciens sont effacés', (t) => {
  const dir = tmp(t); const raw = path.join(dir, 'monde'); fs.mkdirSync(raw); for (const v of ['16.21', '16.22', '16.23', '16.24', '17.1', 'notes']) fs.writeFileSync(path.join(raw, `${v}.jsonl`), '');
  prune(dir, '16.24'); assert.deepEqual(fs.readdirSync(raw).sort(), ['16.22.jsonl', '16.23.jsonl', '16.24.jsonl', '17.1.jsonl', 'notes.jsonl']); prune(path.join(dir, 'absent'), '16.24');
});

const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const taken = (port) => new Promise((ok) => { const s = net.connect(port, '127.0.0.1').once('connect', () => { s.destroy(); ok(true); }).once('error', () => ok(false)); });

test('application complète : clé collée, collecte réelle, arrêt, suppression, rien ne fuit', { timeout: 90000 }, async (t) => {
  // Copie isolée : aucun fichier du projet ni de l'installation n'est touché.
  const app = tmp(t); for (const x of ['server.js', 'package.json', 'lib', 'public', 'demo']) fs.cpSync(path.join(root, x), path.join(app, x), { recursive: true });
  const dir = path.join(app, 'data-demo'); fs.mkdirSync(dir); const cache = path.join(root, 'data-demo'); fs.mkdirSync(cache, { recursive: true }); const { version } = await champions.load(cache); await itemData.load(cache, version); for (const f of ['champions.json', 'items.json']) fs.copyFileSync(path.join(cache, f), path.join(dir, f));
  const patch = patchOf(version); const riot = await faux.start({ version: `${patch}.1.1`, limits: '5000:1', hook: (u, n, key) => (key === KEY ? null : { code: 403 }) }); t.after(riot.close);
  const [port, lock] = [await freePort(), await freePort()]; let out = '';
  const srv = spawn(process.execPath, ['server.js', '--demo', '--no-open'], { cwd: app, windowsHide: true, env: { ...process.env, PORT: port, LOLCOACH_RIOT: riot.base, LOLCOACH_PORT: lock } }); t.after(() => srv.kill());
  for (const s of [srv.stdout, srv.stderr]) s.on('data', (b) => { out += b; });
  const call = (url, { method = 'POST', body = '', headers = {} } = {}) => new Promise((ok, no) => { const q = http.request({ host: '127.0.0.1', port, path: url, method, headers }, (r) => { let b = ''; r.on('data', (c) => { b += c; }); r.on('end', () => ok({ code: r.statusCode, body: b })); }); q.on('error', no); q.end(body); });
  await until(() => out.includes('prêt'), 'démarrage'); let events = ''; http.get({ host: '127.0.0.1', port, path: '/events' }, (r) => r.on('data', (b) => { events += b; }).on('error', () => {})).on('error', () => {});
  const now = () => { const l = events.split('\n\n').filter((x) => x.startsWith('data: ')); try { return JSON.parse(l.at(-1).slice(6)).collect; } catch { return null; } };
  await until(() => now()?.status === 'nokey', 'état initial');

  // Un autre site ouvert dans le navigateur ne peut ni poser, ni effacer, ni lancer.
  for (const [u, h] of [['/api/key', { Origin: 'https://exemple.com' }], ['/api/key?remove=1', { Origin: 'null' }], ['/api/collect?on=1', { Host: 'exemple.com' }]]) assert.equal((await call(u, { body: KEY, headers: h })).code, 403, u);
  assert.deepEqual(JSON.parse((await call('/api/key', { body: 'bonjour' })).body), { error: 'format' }); assert.deepEqual(JSON.parse((await call('/api/key', { body: BAD })).body), { error: 'refused' }); assert.equal((await call('/api/key', { method: 'GET' })).code, 404); assert.ok(!fs.existsSync(path.join(dir, KEY_FILE)));
  await call('/api/key', { body: 'x'.repeat(5000) }).catch(() => {}); // trop long : coupé, l'application continue

  const r = await call('/api/key', { body: KEY }); assert.deepEqual([r.code, r.body], [200, '{"ok":true}']);
  const c = await until(() => { const v = now(); return v?.status === 'running' && v.matches >= 100 && v; }, 'collecte en route'); assert.equal(c.patch, patch); assert.deepEqual(c.tiers, ['GOLD', 'PLATINUM']); assert.ok(await taken(lock));
  await until(() => fs.existsSync(path.join(dir, 'stats.json')), 'statistiques');
  await call('/api/collect?on=0'); await until(() => now()?.status === 'off', 'arrêt'); assert.ok(!(await taken(lock))); const n = riot.calls.length; await wait(700); assert.equal(riot.calls.length, n); // plus aucun appel
  await call('/api/collect?on=1'); await until(async () => riot.calls.length > n && await taken(lock), 'reprise');

  // Application fermée brutalement : la collecte ne reste pas seule.
  srv.kill(); await until(async () => !(await taken(lock)), 'fin de la collecte', 8000);
  const wrote = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f !== KEY_FILE && fs.statSync(path.join(dir, f)).isFile()); assert.ok(wrote.some((f) => f.endsWith('.jsonl')));
  for (const f of wrote) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), /RGAPI|SECRET/, f); assert.doesNotMatch(events + out, /RGAPI|SECRET/); assert.ok(riot.calls.every((x) => !x.url.includes('RGAPI')));
  assert.equal(fs.readFileSync(path.join(dir, KEY_FILE), 'utf8').trim(), KEY);
});
