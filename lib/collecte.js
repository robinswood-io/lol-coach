// Collecte de parties classées par patch, avec la clé Riot du joueur (data/cle-riot.txt). S'arrête et reprend quand on veut.
// L'application la lance elle-même (pilote.js). À la main : node lib/collecte.js [--verifier] [--rangs BRONZE,SILVER] [--objectif 30000] [--serveur euw1] [--donnees dossier] [--partage]
// --partage : parties d'autres rangs, gardées pour les statistiques livrées avec l'application (installeur/partager.js), sans toucher à stats.json.
const fs = require('fs');
const path = require('path');
const net = require('net');
const { client, findKey, KeyError, REGION } = require('./riot');
const { ROLES, FILE, patchOf, age, aggregate } = require('./stats');

const TIERS = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND'];
const DIVISIONS = ['I', 'II', 'III', 'IV'];
const QUEUE = 420; // classée solo/duo
const TARGET = 30000;
const ENOUGH = 10000; // en dessous, le patch précédent complète le nouveau
const PER_PLAYER = 8; // peu de parties par joueur, pour ne pas mesurer quelques habitués
const PER_PAGE = 20; // joueurs suivis par page du classement
const PUBLISH = 500; // nouvelles parties entre deux mises à jour de stats.json
const DRY = 40; // pages de suite sans rien de neuf avant d'abandonner
const KEY_FILE = 'cle-riot.txt';
const KEEP = 2; // patchs gardés en plus de l'actuel : au-delà, les statistiques sont ignorées
const PORT = Number(process.env.LOLCOACH_PORT) || 5187; // réservé pendant la collecte : deux collectes à la fois se gêneraient

/** Une partie, sans aucun identifiant de joueur. null si elle ne compte pas (abandon, rôles incomplets). */
function compact(match, tier) {
  const g = match?.info; const l = g?.participants;
  if (g?.queueId !== QUEUE || !(g.gameDuration >= 300) || l?.length !== 10 || l.some((p) => p.gameEndedInEarlySurrender) || l.filter((p) => p.win).length !== 5) return null;
  const v = patchOf(g.gameVersion); if (!v) return null;
  const p = l.map((x) => { const [main, sub] = x.perks?.styles || [];
    return [x.championId, ROLES.indexOf(x.teamPosition), x.teamId === 100 ? 0 : 1, x.win ? 1 : 0, main?.selections?.[0]?.perk || 0, sub?.style || 0, [x.summoner1Id, x.summoner2Id].sort((a, b) => a - b), [x.item0, x.item1, x.item2, x.item3, x.item4, x.item5].filter(Boolean),
      x.kills, x.deaths, x.assists, (x.totalMinionsKilled || 0) + (x.neutralMinionsKilled || 0), x.goldEarned, x.visionScore, x.totalDamageDealtToChampions]; });
  // Chaque équipe doit avoir ses cinq rôles : sinon l'adversaire direct serait faux.
  if (p.some((x) => x[1] < 0) || new Set(p.map((x) => `${x[2]}:${x[1]}`)).size !== 10) return null;
  return { i: match.metadata.matchId, v, b: tier, d: g.gameDuration, x: (g.teams || []).flatMap((t) => (t.bans || []).map((b) => b.championId)).filter((c) => c > 0), p };
}

/** Parties déjà enregistrées, une par ligne et un fichier par patch. */
function store(dir) {
  const raw = path.join(dir, 'monde'); fs.mkdirSync(raw, { recursive: true }); const file = (v) => path.join(raw, `${v}.jsonl`);
  const read = (v) => { let t; try { t = fs.readFileSync(file(v), 'utf8'); } catch { return []; }
    // Une coupure de courant peut laisser une dernière ligne incomplète : elle est ignorée.
    return t.split('\n').flatMap((x) => { if (!x) return []; try { return [JSON.parse(x)]; } catch { return []; } }); };
  const patches = fs.readdirSync(raw).map((f) => /^(\d+\.\d+)\.jsonl$/.exec(f)?.[1]).filter(Boolean);
  const seen = new Set(); const count = {}; const tally = {}; const plus = (g) => { const o = (tally[g.v] ||= {}); o[g.b] = (o[g.b] || 0) + 1; };
  for (const v of patches) { const l = read(v); count[v] = l.length; for (const g of l) { seen.add(g.i); plus(g); } if (l.length && !fs.readFileSync(file(v), 'utf8').endsWith('\n')) fs.appendFileSync(file(v), '\n'); }
  /** Parties d'un patch, à certains rangs. */
  const of = (v, tiers) => tiers.reduce((s, t) => s + (tally[v]?.[t] || 0), 0);
  return { seen, count, read, of, add(g) { fs.appendFileSync(file(g.v), `${JSON.stringify(g)}\n`); count[g.v] = (count[g.v] || 0) + 1; plus(g); } };
}

/** Efface les parties des patchs trop anciens pour servir encore. */
function prune(dir, patch) {
  const raw = path.join(dir, 'monde'); let l = []; try { l = fs.readdirSync(raw); } catch { return; }
  for (const f of l) { const v = /^(\d+\.\d+)\.jsonl$/.exec(f)?.[1]; if (v && age(v, patch) > KEEP) fs.rmSync(path.join(raw, f), { force: true }); }
}

/** Écrit stats.json d'un seul coup : l'application ne lit jamais un fichier à moitié écrit. Seuls les rangs demandés y entrent. */
function publish(dir, db, patch, now, tiers) {
  const before = Object.keys(db.count).find((v) => age(v, patch) === 1);
  const list = [...db.read(patch), ...(before && db.of(patch, tiers) < ENOUGH ? db.read(before) : [])].filter((g) => tiers.includes(g.b)); if (!list.length) return null;
  const s = aggregate(list, { patch, now: now() }); const f = path.join(dir, FILE);
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(s)); fs.renameSync(`${f}.tmp`, f); return s;
}

const entries = (api, tier, div, page) => api.platform(`/lol/league/v4/entries/RANKED_SOLO_5x5/${tier}/${div}?page=${page}`);
const history = (api, puuid, count, now) => api.region(`/lol/match/v5/matches/by-puuid/${encodeURIComponent(puuid)}/ids?queue=${QUEUE}&start=0&count=${count}&startTime=${Math.floor(now / 1000) - 28 * 86400}`);
const matchOf = (api, id) => (/^[A-Z0-9]+_\d+$/.test(id) ? api.region(`/lol/match/v5/matches/${id}`) : null);

/** Suit des joueurs tirés au hasard dans le classement et enregistre leurs dernières parties. */
async function collect({ api, dir, patch, tiers, target = TARGET, share = false, log = () => {}, tell = () => {}, stop = () => false, random = Math.random, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const db = store(dir); const total = () => db.of(patch, tiers); const save = () => (share ? null : publish(dir, db, patch, now, tiers)); const start = { n: total(), at: now() };
  const last = {}; const followed = new Set(); let fresh = 0; let dry = 0; let turn = 0; let end = 'objectif';
  const pick = (l) => l[Math.floor(random() * l.length)];
  /** Vitesse mesurée seulement après 4 min : les parties arrivent par rafales de 2 min. */
  const pace = () => { const min = (now() - start.at) / 60000; return min >= 4 ? (total() - start.n) / min : null; };
  tell({ matches: total(), target, perMin: null });
  if (db.seen.size) save(); // une nouvelle version peut calculer davantage à partir des mêmes parties
  while (total() < target) {
    if (stop()) { end = 'arrêt'; break; }
    if (dry >= DRY) { end = 'épuisé'; break; }
    dry++;
    try {
      const tier = tiers[turn++ % tiers.length]; const div = pick(DIVISIONS); const k = tier + div; last[k] ||= 30;
      const page = 1 + Math.floor(random() * last[k]); const l = await entries(api, tier, div, page) || [];
      // Le nombre de pages n'est pas donné par Riot : il s'ajuste au fil des réponses.
      if (!l.length) { last[k] = Math.max(1, page - 1); continue; }
      if (page === last[k] && l.length >= 200) last[k] = Math.ceil(last[k] * 1.5);
      const players = l.filter((p) => p.puuid && !p.inactive && !followed.has(p.puuid)).map((p) => [random(), p.puuid]).sort((a, b) => a[0] - b[0]).slice(0, PER_PAGE);
      for (const [, puuid] of players) {
        if (stop() || total() >= target) break; followed.add(puuid);
        for (const id of await history(api, puuid, PER_PLAYER, now()) || []) {
          if (stop() || total() >= target) break; if (db.seen.has(id)) continue;
          const g = compact(await matchOf(api, id), tier); db.seen.add(id); if (!g) continue;
          const old = age(g.v, patch);
          if (old > 1 || (old === 1 && total() >= ENOUGH)) break; // les parties suivantes sont encore plus anciennes
          db.add(g); dry = 0; if (old !== 0) continue;
          fresh++; if (fresh % 10 === 0) tell({ matches: total(), perMin: pace() });
          if (fresh % 50 === 0) { const min = (now() - start.at) / 60000; const speed = (total() - start.n) / Math.max(min, 0.01); log(`${total()} parties sur ${target}, ${Math.round(speed)} par minute, encore ${left((target - total()) / Math.max(speed, 0.1))}.`); }
          if (fresh % PUBLISH === 0) save();
        }
      }
    } catch (e) {
      if (e instanceof KeyError) { save(); throw e; }
      dry--; log(`${e.message}. Nouvel essai dans une minute.`); await sleep(60000);
    }
  }
  return { end, matches: total(), stats: save() };
}
const left = (min) => (min < 90 ? `${Math.max(1, Math.round(min))} min` : `${Math.round(min / 60)} h`);

/** Trois appels : la clé, le classement, l'historique et une partie. N'enregistre rien. */
async function verify({ api, tier, now = Date.now }) {
  const l = await entries(api, tier, 'II', 1); const who = l?.filter((p) => p.puuid) || []; if (!who.length) throw new Error('Le classement ne donne aucun joueur : format inattendu.');
  for (const p of who.slice(0, 10)) {
    for (const id of (await history(api, p.puuid, 3, now())) || []) { const g = compact(await matchOf(api, id), tier); if (g) return { players: who.length, patch: g.v }; }
  }
  throw new Error('Aucune partie classée lisible chez 10 joueurs : format inattendu.');
}

/** La clé telle que collée dans le fichier, même avec du texte ou des espaces autour. */
function readKey(dir) { try { return findKey(fs.readFileSync(path.join(dir, KEY_FILE), 'utf8')); } catch { return null; } }

/** Lancée par l'application, la collecte lui parle au lieu d'écrire à l'écran. */
const send = (o) => new Promise((ok) => (process.send ? process.send(o, () => ok()) : ok()));
const fail = (kind, text) => Object.assign(new Error(text), { kind });

async function main(args) {
  // Application fermée ou mise à jour : s'arrêter tout de suite. Chaque partie est déjà enregistrée.
  if (process.send) process.on('disconnect', () => process.exit(0));
  const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 && args[i + 1] ? args[i + 1] : d; }; const log = (t) => console.log(`${new Date().toLocaleTimeString('fr-FR')}  ${t}`);
  const share = args.includes('--partage'); const dir = path.resolve(opt('donnees', path.join(__dirname, '..', 'data'))); const platform = opt('serveur', 'euw1').toLowerCase();
  const tiers = opt('rangs', 'BRONZE,SILVER').toUpperCase().split(','); const bad = tiers.find((t) => !TIERS.includes(t)); const target = Number(opt('objectif', TARGET));
  if (bad) throw new Error(`Rang inconnu : ${bad}. Possibles : ${TIERS.join(', ')}.`);
  if (!REGION[platform]) throw new Error(`Serveur inconnu : ${platform}. Possibles : ${Object.keys(REGION).join(', ')}.`);
  if (!(target > 0)) throw new Error('L’objectif doit être un nombre de parties.');
  const key = readKey(dir); if (!key) throw new Error(`Aucune clé Riot lisible. Colle-la dans ce fichier, puis relance :\n${path.join(dir, KEY_FILE)}`);
  const api = client({ key, platform, log });
  if (args.includes('--verifier')) { const r = await verify({ api, tier: tiers[0] }); return log(`La clé fonctionne : classement, historique et parties sont lisibles (partie lue : patch ${r.patch}).`); }
  await new Promise((ok, no) => { const s = net.createServer().once('error', () => no(fail('busy', 'une autre collecte est déjà en cours'))).listen(PORT, '127.0.0.1', () => { s.unref(); ok(); }); });
  let patch = patchOf(opt('patch'));
  if (!patch) {
    const r = await fetch('https://ddragon.leagueoflegends.com/api/versions.json', { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(`Patch actuel introuvable (HTTP ${r.status}).`);
    patch = patchOf((await r.json())[0]); if (!patch) throw new Error('Patch actuel illisible.');
  }
  prune(dir, patch);
  // Arrêt immédiat, même pendant une attente de quota : les statistiques sont publiées avec ce qui est déjà enregistré.
  const quit = () => { try { if (!share) publish(dir, store(dir), patch, Date.now, tiers); } catch { /* recalculées à la prochaine collecte */ } process.exit(0); };
  process.on('SIGINT', () => { log('Arrêt demandé.'); quit(); }); if (process.send) process.on('message', (m) => { if (m === 'stop') quit(); });
  log(`Patch ${patch}, ${tiers.join(' et ')}, objectif ${target} parties. Ctrl+C pour arrêter : la collecte reprendra où elle en est.`);
  const out = await collect({ api, dir, patch, tiers, target, share, log, tell: send });
  await send({ end: out.end, matches: out.matches });
  log(`${{ objectif: 'Objectif atteint', arrêt: 'Collecte arrêtée', épuisé: 'Plus de nouvelles parties à ces rangs pour l’instant' }[out.end]} : ${out.matches} parties sur le patch ${patch}.`);
}

if (require.main === module) {
  main(process.argv.slice(2)).then(() => { if (process.send) process.exit(0); }, async (e) => {
    console.error(e.message); await send({ error: e instanceof KeyError ? 'key' : e.kind || 'other', text: e.message }); process.exitCode = 1; if (process.send) process.exit();
  });
}

module.exports = { TIERS, TARGET, KEY_FILE, compact, store, prune, publish, collect, verify, readKey };
