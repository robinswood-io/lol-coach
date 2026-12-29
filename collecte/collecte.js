// Collecte de parties classées par patch, avec TA clé Riot (data/cle-riot.txt). S'arrête et reprend quand tu veux.
// Volontairement hors du paquet publié : une clé personnelle ne peut pas servir une application publique.
// Usage : node collecte.js [--verifier] [--rangs BRONZE,SILVER] [--objectif 30000] [--serveur euw1] [--donnees dossier]
const fs = require('fs');
const path = require('path');
const net = require('net');
const { client, KeyError, REGION } = require('./riot');
const { ROLES, FILE, patchOf, age, aggregate } = require('../lib/stats');

const TIERS = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND'];
const DIVISIONS = ['I', 'II', 'III', 'IV'];
const QUEUE = 420; // classée solo/duo
const TARGET = 30000;
const ENOUGH = 10000; // en dessous, le patch précédent complète le nouveau
const PER_PLAYER = 8; // peu de parties par joueur, pour ne pas mesurer quelques habitués
const PER_PAGE = 20; // joueurs suivis par page du classement
const PUBLISH = 500; // nouvelles parties entre deux mises à jour de stats.json
const DRY = 40; // pages de suite sans rien de neuf avant d'abandonner
const PORT = 5187; // réservé pendant la collecte : deux collectes à la fois se gêneraient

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
  const seen = new Set(); const count = {};
  for (const v of patches) { const l = read(v); count[v] = l.length; for (const g of l) seen.add(g.i); if (l.length && !fs.readFileSync(file(v), 'utf8').endsWith('\n')) fs.appendFileSync(file(v), '\n'); }
  return { seen, count, read, add(g) { fs.appendFileSync(file(g.v), `${JSON.stringify(g)}\n`); count[g.v] = (count[g.v] || 0) + 1; } };
}

/** Écrit stats.json d'un seul coup : l'application ne lit jamais un fichier à moitié écrit. */
function publish(dir, db, patch, now) {
  const before = Object.keys(db.count).find((v) => age(v, patch) === 1);
  const list = [...db.read(patch), ...(before && (db.count[patch] || 0) < ENOUGH ? db.read(before) : [])]; if (!list.length) return null;
  const s = aggregate(list, { patch, now: now() }); const f = path.join(dir, FILE);
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(s)); fs.renameSync(`${f}.tmp`, f); return s;
}

const entries = (api, tier, div, page) => api.platform(`/lol/league/v4/entries/RANKED_SOLO_5x5/${tier}/${div}?page=${page}`);
const history = (api, puuid, count, now) => api.region(`/lol/match/v5/matches/by-puuid/${encodeURIComponent(puuid)}/ids?queue=${QUEUE}&start=0&count=${count}&startTime=${Math.floor(now / 1000) - 28 * 86400}`);
const matchOf = (api, id) => (/^[A-Z0-9]+_\d+$/.test(id) ? api.region(`/lol/match/v5/matches/${id}`) : null);

/** Suit des joueurs tirés au hasard dans le classement et enregistre leurs dernières parties. */
async function collect({ api, dir, patch, tiers, target = TARGET, log = () => {}, stop = () => false, random = Math.random, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const db = store(dir); const total = () => db.count[patch] || 0; const start = { n: total(), at: now() };
  const last = {}; const followed = new Set(); let fresh = 0; let dry = 0; let turn = 0; let end = 'objectif';
  const pick = (l) => l[Math.floor(random() * l.length)];
  if (db.seen.size) publish(dir, db, patch, now); // une nouvelle version peut calculer davantage à partir des mêmes parties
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
          if (++fresh % 50 === 0) { const min = (now() - start.at) / 60000; const speed = (total() - start.n) / Math.max(min, 0.01); log(`${total()} parties sur ${target}, ${Math.round(speed)} par minute, encore ${left((target - total()) / Math.max(speed, 0.1))}.`); }
          if (fresh % PUBLISH === 0) publish(dir, db, patch, now);
        }
      }
    } catch (e) {
      if (e instanceof KeyError) { publish(dir, db, patch, now); throw e; }
      dry--; log(`${e.message}. Nouvel essai dans une minute.`); await sleep(60000);
    }
  }
  return { end, matches: total(), stats: publish(dir, db, patch, now) };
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
function readKey(dir) {
  try { return /RGAPI-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i.exec(fs.readFileSync(path.join(dir, 'cle-riot.txt'), 'utf8').replace(/\0/g, ''))?.[0] || null; } catch { return null; }
}

async function main(args) {
  const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 && args[i + 1] ? args[i + 1] : d; }; const log = (t) => console.log(`${new Date().toLocaleTimeString('fr-FR')}  ${t}`);
  const dir = path.resolve(opt('donnees', path.join(__dirname, '..', 'data'))); const platform = opt('serveur', 'euw1').toLowerCase();
  const tiers = opt('rangs', 'BRONZE,SILVER').toUpperCase().split(','); const bad = tiers.find((t) => !TIERS.includes(t)); const target = Number(opt('objectif', TARGET));
  if (bad) throw new Error(`Rang inconnu : ${bad}. Possibles : ${TIERS.join(', ')}.`);
  if (!REGION[platform]) throw new Error(`Serveur inconnu : ${platform}. Possibles : ${Object.keys(REGION).join(', ')}.`);
  if (!(target > 0)) throw new Error('L’objectif doit être un nombre de parties.');
  const key = readKey(dir); if (!key) throw new Error(`Aucune clé Riot lisible. Colle-la dans ce fichier, puis relance :\n${path.join(dir, 'cle-riot.txt')}`);
  const api = client({ key, platform, log });
  if (args.includes('--verifier')) { const r = await verify({ api, tier: tiers[0] }); return log(`La clé fonctionne : classement, historique et parties sont lisibles (partie lue : patch ${r.patch}).`); }
  await new Promise((ok, no) => { const s = net.createServer().once('error', () => no(new Error('Une collecte est déjà en cours.'))).listen(PORT, '127.0.0.1', () => { s.unref(); ok(); }); });
  const r = await fetch('https://ddragon.leagueoflegends.com/api/versions.json', { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(`Patch actuel introuvable (HTTP ${r.status}).`);
  const patch = patchOf((await r.json())[0]); if (!patch) throw new Error('Patch actuel illisible.');
  let halt = false; process.on('SIGINT', () => { if (halt) process.exit(1); halt = true; log('Arrêt demandé : enregistrement en cours…'); });
  log(`Patch ${patch}, ${tiers.join(' et ')}, objectif ${target} parties. Ctrl+C pour arrêter : la collecte reprendra où elle en est.`);
  const out = await collect({ api, dir, patch, tiers, target, log, stop: () => halt });
  log(`${{ objectif: 'Objectif atteint', arrêt: 'Collecte arrêtée', épuisé: 'Plus de nouvelles parties à ces rangs pour l’instant' }[out.end]} : ${out.matches} parties sur le patch ${patch}.`);
}

if (require.main === module) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });

module.exports = { compact, store, publish, collect, verify, readKey };
