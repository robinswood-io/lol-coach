const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const lcu = require('./lib/lcu');
const champions = require('./lib/champions');
const { buildProfile, readSession, recommend } = require('./lib/recommend');
const { analyzeGame } = require('./lib/analyze');
const { perspective, advise, adviseField, profile } = require('./lib/coach');
const modes = require('./lib/modes');
const { NORMS, roleOf, lanePlan } = require('./lib/roles');
const coachProfile = (all) => profile(all, data?.byId);
const goals = require('./lib/goals');
const runes = require('./lib/runes');
const runePage = require('./lib/runepage');
const spells = require('./lib/spells');
const skillData = require('./lib/skills');
const clavier = require('./lib/clavier');
const lp = require('./lib/lp');
const style = require('./lib/style');
const partage = require('./lib/partage');
const clear = require('./lib/clear');
const missions = require('./lib/missions');
const bandView = require('./lib/band');
const review = require('./lib/review');
const pickReview = require('./lib/pick');
const buy = require('./lib/buy');
const { fadeLevel, fadeOff } = require('./public/fade');
const itemData = require('./lib/items');
const live = require('./lib/live');
const update = require('./lib/update');
const worldStats = require('./lib/stats');
const { peers } = require('./lib/peers');
const pilote = require('./lib/pilote');

const DEMO = process.argv.includes('--demo');
const AUTO = process.argv.includes('--auto'); // démarré avec Windows : la page s'ouvre quand League se lance
const OPEN = !AUTO && !process.argv.includes('--no-open');
const log = (t) => console.log(t);
const PORT = Number(process.env.PORT) || (DEMO ? 5178 : 5177);
const DATA = path.join(__dirname, DEMO ? 'data-demo' : 'data');
const ANALYSIS_VERSION = 6;
const SELECT_MS = 700;
const IDLE_MS = DEMO ? 250 : 2500; // la partie de démo ne dure que 8 secondes
const RANK_MS = 20000; // relevé du rang, hors partie
const LIVE_MS = DEMO ? 250 : 2000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

fs.mkdirSync(DATA, { recursive: true });

let data; // champions
let items; // objets
let world = null; // statistiques mondiales par patch : livrées avec l'application, ou recueillies avec la clé du joueur
let worldAt = null; let worldSeen = 0; let worldTier = null;
let conn = null; // connexion au client
let me = null; // invocateur connecté
let mastery = [];
let games = new Map(); // gameId -> analyse (null = partie non analysable)
let stale = new Set(); // parties à réanalyser après une évolution du calcul
let roleOverride = null;
let pickable = { at: 0, ids: null };
let currentGameId = null;
let record = null; // relevés de la partie en cours
let lastSample = 0;
let goal = goals.empty(); // objectif en cours et résultats
let syncing = null;
let retries = 0; // nouveaux essais pour les parties que Riot n'avait pas encore publiées
let lastSync = 0;
let loadedAt = 0;
let openedFor = null; // client League pour lequel la page a déjà été ouverte
const state = { demo: DEMO, connected: false, phase: 'None', me: null, sync: null, select: null, pending: false, playing: null, latest: null, error: null, build: null, mode: null, slots: null, shipped: partage.shipped().length > 0 };
const clients = new Set();

// ---------- diffusion vers l'interface ----------
let lastSent = '';
function push() {
  const s = JSON.stringify(state);
  if (s === lastSent) return;
  lastSent = s;
  for (const c of clients) c.write(`data: ${s}\n\n`);
}

// ---------- stockage ----------
const gamesFile = () => path.join(DATA, `parties-${me.puuid.replace(/[^\w-]/g, '')}.json`);
function loadGames() {
  games = new Map(); stale = new Set();
  if (!fs.existsSync(gamesFile())) return;
  try {
    const j = JSON.parse(fs.readFileSync(gamesFile(), 'utf8'));
    games = new Map(j.games);
    // Le client ne liste que 20 parties : on garde les anciennes au lieu de les effacer.
    stale = new Set(j.version === ANALYSIS_VERSION ? j.stale || [] : games.keys());
  } catch (e) {
    // Ne jamais écraser un historique illisible : il est mis de côté.
    log(`Historique illisible, mis de côté : ${e.message}`);
    try { fs.renameSync(gamesFile(), `${gamesFile()}.abime-${Date.now()}`); } catch { /* fichier verrouillé */ }
  }
}
function saveGames() {
  const f = gamesFile();
  fs.writeFileSync(`${f}.tmp`, JSON.stringify({ version: ANALYSIS_VERSION, stale: [...stale], games: [...games] }));
  fs.renameSync(`${f}.tmp`, f);
}
const goalFile = () => gamesFile().replace('parties-', 'objectif-');
function loadGoal() { try { goal = { ...goals.empty(), ...JSON.parse(fs.readFileSync(goalFile(), 'utf8')) }; } catch { goal = goals.empty(); } }
function saveGoal() { fs.writeFileSync(`${goalFile()}.tmp`, JSON.stringify(goal)); fs.renameSync(`${goalFile()}.tmp`, goalFile()); }
const lpFile = () => gamesFile().replace('parties-', 'lp-');
let lpLog = []; // rang après chaque changement
function loadLp() {
  lpLog = []; if (!fs.existsSync(lpFile())) return;
  try { lpLog = JSON.parse(fs.readFileSync(lpFile(), 'utf8')).points.filter((p) => lp.height(p) != null); } catch (e) {
    log(`Historique des LP illisible, mis de côté : ${e.message}`);
    try { fs.renameSync(lpFile(), `${lpFile()}.abime-${Date.now()}`); } catch { /* fichier verrouillé */ }
  }
}
function noteLp() {
  try {
    if (!lp.note(lpLog, state.me?.rank, Date.now())) return;
    fs.writeFileSync(`${lpFile()}.tmp`, JSON.stringify({ version: 1, points: lpLog })); fs.renameSync(`${lpFile()}.tmp`, lpFile()); state.lpAt = Date.now();
  } catch (e) { log(`Historique des LP : ${e.message}`); }
}
const lpView = () => { const v = lp.view(lpLog, everything()); return v && { ...v, points: v.points.map((p) => ({ ...p, champion: p.championId ? pick(p.championId) : null })) }; };
/** Une erreur ici ne doit jamais empêcher l'analyse d'une partie. */
function updateGoal() {
  try {
    const before = JSON.stringify(goal);
    // Une partie d'un autre mode ne compte pas, même si une version précédente l'avait comptée.
    goal.log = goal.log.filter((x) => { const g = games.get(x.gameId); return !g || modes.of(g).rank; });
    goals.update(goal, sorted(), coachProfile);
    if (JSON.stringify(goal) !== before) { saveGoal(); state.goalAt = Date.now(); }
  } catch (e) { log(`Objectif : ${e.stack}`); }
}
const everything = () => [...games.values()].filter(Boolean).sort((a, b) => b.date - a.date);
/** Parties d'un même mode. Par défaut, la Faille classique : seule base du profil et de l'objectif, les autres modes n'ont ni le même rythme ni le même or. */
const sorted = (key = 'SR') => everything().filter((g) => modes.of(g).key === key);
let mode = modes.MODES.SR; // partie ou sélection en cours
function setMode(s) {
  const q = s?.gameData?.queue; mode = modes.of({ gameMode: s?.map?.gameMode || q?.gameMode, queueId: q?.id, mapId: s?.map?.id });
  state.mode = { key: mode.key, name: mode.name, rank: mode.rank, band: mode.band };
}

// ---------- statistiques mondiales : clé et collecte ----------
let region; // serveur annoncé par le client League
const pilot = pilote.create({ dir: DATA, log, onChange: (v) => { state.collect = v; } });
state.collect = pilot.view();
// En démonstration, aucune clé réelle : seule la fausse API des tests est acceptée.
const canCollect = !DEMO || !!process.env.LOLCOACH_RIOT;
const collectTick = () => { if (canCollect) pilot.tick({ patch: worldStats.patchOf(data.version), region, rank: state.me?.rank?.tier }); };

// ---------- récupération des parties ----------
async function fetchGame(id) {
  const g = await lcu.get(conn, `/lol-match-history/v1/games/${id}`);
  if (!g?.participants) return undefined;
  const pid = g.participantIdentities?.find((p) => p.player?.puuid === me.puuid)?.participantId;
  if (!pid) return undefined;
  let tl = null;
  if (g.mapId === 11) tl = await lcu.get(conn, `/lol-match-history/v1/game-timelines/${id}`);
  if (g.mapId === 11 && !tl?.frames?.length && Date.now() - g.gameCreation < 3 * 3600e3) return undefined; // timeline pas encore prête
  return analyzeGame(g, tl, pid, data, items, live.summarize(live.read(DATA, id), items));
}

async function sync() {
  lastSync = Date.now();
  // Le client renvoie toujours les 20 dernières parties, sans pagination ; l'historique s'allonge à chaque lancement.
  const r = await lcu.get(conn, '/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=0&endIndex=19', 20000);
  const ids = [...new Set([...(r?.games?.games || []).map((g) => g.gameId), ...stale])];
  const todo = ids.filter((id) => !games.has(id) || stale.has(id)).sort((a, b) => b - a);
  let done = 0;
  let failed = 0;
  await champions.pool(todo, 3, async (id) => {
    try {
      const a = await fetchGame(id);
      if (a !== undefined) { games.set(id, a); stale.delete(id); } else failed++;
    } catch { failed++; }
    state.sync = { done: ++done, total: todo.length };
    push();
  });
  state.sync = null; state.synced = true;
  state.syncFailed = failed;
  if (!failed) { retries = 0; state.error = null; }
  if (todo.length) log(`Historique : ${todo.length - failed} partie(s) récupérée(s), ${failed} en attente.`);
  if (todo.length > failed) saveGames();
  updateGoal();
  state.latest = everything()[0]?.gameId || null;
  push();
}
function startSync() {
  syncing ||= sync().catch((e) => { state.sync = null; state.synced = true; state.syncFailed = 1; state.error = `Historique : ${e.message}`; log(state.error); }).finally(() => { syncing = null; push(); });
  return syncing;
}

/** Fin de partie : attend que Riot publie les statistiques, puis analyse. */
async function afterGame(id) {
  state.pending = true; push();
  try {
    for (let i = 0; i < 40 && conn; i++) {
      try {
        const a = await fetchGame(id);
        if (a !== undefined) {
          games.set(id, a); saveGames(); updateGoal();
          if (a) state.latest = id;
          mastery = await lcu.get(conn, '/lol-champion-mastery/v1/local-player/champion-mastery') || mastery;
          await refreshRank().catch(() => {});
          state.error = null;
          log(`Partie analysée${a ? '' : ' : non retenue (trop courte ou hors Faille)'}. Relevés en jeu : ${a?.live ? 'oui' : 'non'}.`);
          return;
        }
      } catch { /* pas encore disponible */ }
      await sleep(DEMO ? 1000 : 8000);
    }
    state.syncFailed = 1; retries = 0;
    state.error = 'Riot n’a pas encore publié les statistiques de la dernière partie. Nouvel essai automatique dans quelques minutes.';
    log('Statistiques de fin de partie indisponibles après 5 min.');
  } finally { state.pending = false; push(); }
}

// ---------- sélection des champions ----------
const runePages = new Map(); // pages recommandées par Riot, par champion, rôle et carte
let perkData = null; // runes du client : emplacements, noms et icônes
async function loadPerks() {
  if (perkData) return perkData;
  const [styles, perks] = await Promise.all(['styles', 'perks'].map((x) => lcu.get(conn, `/lol-perks/v1/${x}`, 3000).catch(() => null)));
  if (Array.isArray(styles) && Array.isArray(perks)) perkData = { styles, byId: new Map(perks.map((p) => [p.id, { id: p.id, name: p.name, iconPath: p.iconPath }])) };
  return perkData;
}
// Import dans le client : validé une fois par le joueur, puis actif à chaque partie jusqu'à ce qu'il le coupe.
const RUNE_FILE = path.join(DATA, 'runes.json');
let runeAuto = false; let runeFollow = runePage.start();
let spellAuto = false; let spellFollow = spells.start(); // validé à part : accepter les runes n'accepte pas les sorts
try { const x = JSON.parse(fs.readFileSync(RUNE_FILE, 'utf8')); runeAuto = x.auto === true; spellAuto = x.spells === true; } catch { /* jamais validé */ }
const saveImports = () => fs.writeFileSync(RUNE_FILE, JSON.stringify({ auto: runeAuto, spells: spellAuto }));
/** Ordre des compétences du patch en cours, relu quand le patch change. */
let skillBook = null; const skills = () => (skillBook?.version === data.version ? skillBook : (skillBook = skillData.create({ dir: DATA, version: data.version, letters: keyboard.letters })));
/** Lettres des compétences : A, Z, E, R ou Q, W, E, R selon le clavier. */
const keyboard = clavier.create({ dir: DATA, changed: () => { state.keys = keyboard.view(); lobbyKey = ''; lobbyAt = 0; push(); } });
state.keys = keyboard.view(); keyboard.refresh();
async function importSpells(set, st, mineId, session) {
  if (!set) return null; const own = set.own ? set.spells : null; const was = spellFollow.status;
  // Rôle inconnu sur une carte à rôles : rien n'est écrit sans un clic, le Châtiment pourrait manquer.
  await spells.follow(conn, spellFollow, { champion: mineId, list: own, now: spells.mine(session), ready: (st.step === 'locked' && (!!st.role || !mode.roles)) || !!st.bench, auto: spellAuto });
  if (spellFollow.status !== was && spellFollow.status !== 'idle') log(`Sorts : ${spellFollow.status}${spellFollow.error ? ` (${spellFollow.error})` : ''}`);
  const top = own?.find((x) => x.ids.join('-') === spellFollow.choice); const list = top ? [top, ...own.filter((x) => x !== top)] : set.spells;
  return { ...set, spells: list, spellImport: { auto: spellAuto, active: spellAuto || spellFollow.force, status: spellFollow.status, error: spellFollow.error } };
}
async function importRunes(set, st, mineId) {
  const own = set?.own ? set.pages : null; const was = runeFollow.status;
  await runePage.follow(conn, runeFollow, { champion: mineId, pages: own, ready: st.step === 'locked' || !!st.bench, auto: runeAuto });
  if (runeFollow.status !== was && runeFollow.status !== 'idle') log(`Page de runes : ${runeFollow.status}${runeFollow.error ? ` (${runeFollow.error})` : ''}`);
  if (!set) return null;
  const top = own ? runePage.chosen(runeFollow, own) : set.pages[0];
  return { ...set, pages: [top, ...set.pages.filter((p) => p !== top)], import: { auto: runeAuto, active: runeAuto || runeFollow.force, status: runeFollow.status, error: runeFollow.error } };
}
async function runesFor(champion, st, opponentId) {
  const c = data.byId.get(champion); if (!c || mode.key === 'ARENA') return null; // pas de runes en Arena
  const url = `/lol-perks/v1/recommended-pages/champion/${champion}/position/${st.role || 'NONE'}/map/${mode.map}`;
  if (!runePages.has(url)) {
    const raw = await lcu.get(conn, url, 3000).catch(() => null);
    if (!raw?.length) return null;
    runePages.set(url, raw);
  }
  const pages = runes.rank(runePages.get(url), {
    champion, role: st.role, games: sorted(mode.key), opponent: data.byId.get(opponentId) || null,
    enemies: st.enemies.map((e) => data.byId.get(e.championId)).filter(Boolean),
    allies: (st.allies || []).map((e) => data.byId.get(e.championId)).filter(Boolean), mine: c, perks: await loadPerks(), stats: mode.lane ? world : null,
  });
  const known = (l) => (l || []).filter((x) => data.byId.has(x.championId)).length;
  return pages.length ? { allies: known(st.allies), enemies: known(st.enemies), champion: { name: c.name, icon: c.icon }, own: champion === (st.me.championId || st.me.intent), pages,
    spells: spells.choose({ role: st.role, riot: pages[0].spellIds, world: mode.lane && st.role ? world?.spells(champion, st.role) : null }), skills: skills().peek(champion, st.role, mode.map) } : null;
}
/** Partie accélérée : pas de sélection, les champions se choisissent dans le salon. Runes et plan de lane pour chacun. */
let lobbyAt = 0; let lobbyKey = '';
async function updateLobby() {
  if (Date.now() - lobbyAt < 4000) return; lobbyAt = Date.now();
  const b = await lcu.get(conn, '/lol-lobby/v2/lobby').catch(() => null); const m = modes.of({ gameMode: b?.gameConfig?.gameMode, queueId: b?.gameConfig?.queueId, mapId: b?.gameConfig?.mapId });
  const l = b && m.key === 'SWIFT' ? (b.localMember?.playerSlots || []).filter((x) => x?.championId > 0) : [];
  const key = JSON.stringify(l.map((x) => [x.championId, x.positionPreference])); if (key === lobbyKey && state.slots) return;
  if (!l.length) { state.slots = null; lobbyKey = ''; return; }
  mode = m; const out = [];
  for (const x of l) {
    const c = data.byId.get(x.championId); const role = NORMS[String(x.positionPreference || '').toUpperCase()] ? x.positionPreference.toUpperCase() : null; if (!c) continue;
    await Promise.race([skills().get(c.id, role, mode.map), sleep(3000)]); // ici la page n'est calculée qu'une fois
    const runeSet = await runesFor(c.id, { role, enemies: [], me: { championId: c.id } }, null); const lane = role && lanePlan({ mine: c, role, foe: null, ref: missions.paceRef(sorted('SWIFT'), role) });
    out.push({ name: c.name, icon: c.icon, role, runes: runeSet, lane: lane && { ...lane, style: '', champion: c.name } });
  }
  state.slots = out; lobbyKey = key;
}
/** Contexte du bilan des picks, recalculé seulement quand l'historique change. */
/** Ton style à ce rôle, recalculé quand tes parties ou les statistiques changent. */
let styleCache = {}; function styleOf(role) {
  const l = sorted(); const sig = `${role}:${l.length}:${l[0]?.gameId}:${worldAt}`; if (styleCache.sig !== sig) styleCache = { sig, value: style.profile(l, role, world) };
  return styleCache.value;
}
let pickCache = null; let suggested = null; // suggested : dernières suggestions affichées avant une partie
function pickCtx(key) {
  const l = sorted(key); const sig = `${key}:${l.length}:${l[0]?.gameId}:${stale.size}:${l.filter((g) => g.draft).length}:${loadedAt}`;
  if (pickCache?.sig !== sig) { const g = l.filter((x) => x.draft); pickCache = { sig, games: l, mastery, data, factors: pickReview.learn(g, data).factors }; pickCache.summary = key === 'SR' ? pickReview.summary(g.slice(0, 30), pickCache) : null; }
  return pickCache;
}
async function updateSelect() {
  const s = await lcu.get(conn, '/lol-champ-select/v1/session');
  if (!s?.myTeam) { state.select = null; return; }
  if (Date.now() - pickable.at > 5000) {
    pickable = { at: Date.now(), ids: await lcu.get(conn, '/lol-champ-select/v1/pickable-champion-ids').catch(() => null) };
  }
  const st = readSession(s, data, roleOverride); st.short = mode.short;
  if (!mode.roles) st.role = null;
  const mine = buildProfile(sorted(mode.key), mastery, null);
  const r = recommend(st, { profile: mine, data, pickable: pickable.ids, factors: mode.lane ? pickCtx('SR').factors : {}, stats: mode.lane ? world : null, style: mode.lane && st.role ? styleOf(st.role) : null });
  if (st.step !== 'locked' && r.picks.length) suggested = { at: Date.now(), ids: [...r.picks, ...(r.fresh ? [r.fresh] : [])].map((x) => x.id) };
  const slim = (x) => { const c = data.byId.get(x.championId); return { name: c?.name || null, icon: c?.icon || null, role: x.role, intent: !!x.intent }; };
  const mineId = st.me.championId || st.me.intent;
  const runeSet = await importSpells(await importRunes(await runesFor(mineId || r.picks[0]?.id, st, r.opponent?.id), st, mineId), st, mineId, s);
  const who = (x) => ({ champ: data.byId.get(x.championId), role: x.role });
  // Places 0 à 4 : côté bleu, 5 à 9 : côté rouge.
  const way = !mode.clear || st.role !== 'JUNGLE' ? null : clear.plan({ mine: data.byId.get(mineId || r.picks[0]?.id), side: s.localPlayerCellId >= 5 ? 'red' : 'blue', allies: st.allies.map(who), enemies: st.enemies.map(who) });
  const champ = data.byId.get(mineId || r.picks[0]?.id); const jg = data.byId.get(st.enemies.find((x) => x.role === 'JUNGLE')?.championId) || null;
  const lane = !mode.lane || !champ ? null : lanePlan({ mine: champ, role: st.role, foe: data.byId.get(r.opponent?.id) || null, jungler: jg, early: !!jg && clear.EARLY.has(jg.id), ref: missions.paceRef(sorted(), st.role) });
  state.select = {
    lane: lane && { ...lane, champion: champ.name },
    runes: runeSet, clear: way && { ...way, champion: data.byId.get(mineId || r.picks[0]?.id).name },
    step: st.step, role: st.role, aram: !mode.roles || !!st.bench, bench: !!st.bench, mode: mode.name, timer: st.timer,
    allies: st.allies.map(slim), enemies: st.enemies.map(slim),
    bans: st.bans.map((id) => data.byId.get(id)).filter(Boolean).map((c) => ({ name: c.name, icon: c.icon })),
    me: slim({ championId: st.me.championId || st.me.intent, role: st.role, intent: !st.me.championId }),
    games: mine.n, ...r,
  };
}

// ---------- bandeau en jeu ----------
const BAND_FILE = path.join(DATA, 'bandeau.json');
const POS = ['tl', 'tc', 'ml'];
let band = { on: true, pos: 'tc' };
try { band = { ...band, ...JSON.parse(fs.readFileSync(BAND_FILE, 'utf8')) }; } catch { /* réglages par défaut */ }
state.band = band;
let bandProc = null; let bandSeen = 0; let previewUntil = 0; let bandCtx = null;
const inGame = () => !!record && state.phase === 'InProgress';
function showBand() {
  // Un bandeau ouvert avant une relance de l'application continue de tourner : ne pas en lancer un second.
  if (Date.now() - bandSeen < 3000 || bandProc || process.platform !== 'win32') return;
  bandProc = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'bandeau.ps1'), '-Port', String(PORT)], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  bandProc.stderr.on('data', (b) => { err += b; });
  bandProc.on('error', (e) => { bandProc = null; log(`Bandeau : ${e.message}`); });
  bandProc.on('close', (code) => { bandProc = null; if (code) log(`Bandeau arrêté (code ${code}) : ${err.slice(0, 400)}`); });
}
/** Objectif et moyennes ne changent pas pendant une partie : calculés une fois par rôle. rec : la partie, pour connaître le rôle réellement joué. */
function bandContext(rec) {
  const md = rec?.mode ? modes.get(rec.mode, rec.map) : mode; const all0 = sorted(md.key); const role = md.roles ? roleOf(rec, coachProfile(sorted())?.role) : null; const key = `${currentGameId}:${state.goalAt}:${role}:${md.key}`;
  if (bandCtx?.key !== key) {
    const all = all0; const mine = all.filter((g) => (role ? g.role === role : !md.roles)).slice(0, 20); const p = role ? coachProfile(mine) : null; const now = goals.view(goal, all).current;
    const mean = (k) => (mine.length ? mine.reduce((a, g) => a + (g.m[k] || 0), 0) / mine.length : null);
    bandCtx = { key, stats: review.stats(mine), mode: md, gankLanes: p?.ganks ? Object.fromEntries(p.ganks.lanes.map((l) => [l.lane, l.rate - p.ganks.avg])) : null, champs: data.champs, items: items.on(md.map, md.items), games: all, goal: md.rank && now?.role === role ? now : null, trends: p?.trends.items || [], role, avg: { csMin: mine.length >= 4 ? mean('csMin') : md.lane ? NORMS[role]?.csMin ?? null : null, deaths: mean('deaths'), kp: mean('kp') } };
  }
  const mine = data.champs.find((c) => c.name === rec?.board?.me);
  return { ...bandCtx, level: fadeLevel(state.me?.rank?.tier), skills: mine ? skills().peek(mine.id, bandCtx.role, md.map) : null };
}
function bandState() {
  const preview = Date.now() < previewUntil;
  const shown = record?.mode ? modes.get(record.mode).band : mode.band;
  if (!preview && !(band.on && inGame() && shown)) return { close: true };
  if (inGame() && shown) return { close: false, always: preview || DEMO, pos: band.pos, rows: bandView.cells({ ...bandContext(record), rec: record }) };
  const left = Math.max(0, (previewUntil - Date.now()) / 1000); const t = 408 - left;
  const demo = { samples: [[10, 500, 1, 0, 0]], buys: [], have: {}, clock: { t, at: Date.now() }, now: { t, level: 5, gold: 400, cs: 40, deaths: 0, ka: 2, team: 5, dead: false },
    mission: { t, done: [], cur: { id: 'farm', target: 60, title: 'Atteins 60 sbires', start: 330, end: 480, base: 0 } } };
  return { close: false, always: true, pos: band.pos, rows: bandView.cells({ ...bandContext(), rec: demo }) };
}

// ---------- mises à jour ----------
const { version: VERSION, depot: REPO, fenetre: WINDOW } = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
const MAJ_FILE = path.join(DATA, 'maj.json'); // partagé avec superviseur.js : { auto, skip, trial }
const majRead = () => { try { return JSON.parse(fs.readFileSync(MAJ_FILE, 'utf8')); } catch { return {}; } };
// Seulement dans l'application installée et surveillée : jamais dans le dossier de développement.
const canUpdate = !DEMO && !!REPO && !!process.send && fs.existsSync(path.join(__dirname, 'moteur'));
let majAt = 0; let majBusy = false;
state.version = VERSION; state.update = canUpdate ? { auto: majRead().auto !== false, status: null } : null;
async function checkUpdate(asked) {
  if (!canUpdate || majBusy || (!asked && (!state.update.auto || Date.now() - majAt < 6 * 3600e3))) return;
  majBusy = true; majAt = Date.now();
  try {
    const r = await update.check({ dir: __dirname, repo: REPO, version: VERSION, skip: asked ? null : majRead().skip, api: process.env.LOLCOACH_API });
    Object.assign(state.update, { status: r.status, version: r.version, page: r.page });
    if (r.status !== 'current') log(`Mise à jour ${r.version} : ${r.status}`);
  } catch (e) { state.update.status = 'error'; log(`Mise à jour : ${e.message}`); }
  // Fenêtre absente (application installée avant qu'elle n'existe) ou à renouveler : le navigateur sert en attendant.
  if (state.update.status !== 'ready') {
    try { if (await update.getWindow({ dir: __dirname, repo: REPO, version: VERSION, want: WINDOW, api: process.env.LOLCOACH_API })) log('Fenêtre de l’application installée.'); } catch (e) { log(`Fenêtre de l’application : ${e.message}`); }
  }
  majBusy = false; push();
}
/** Installe dès que rien n'est en cours : ni partie, ni file d'attente, ni analyse. */
function applyUpdate() {
  if (state.update?.status !== 'ready' || !['None', 'Lobby', 'EndOfGame'].includes(state.phase) || record || syncing || state.pending || bandProc) return;
  state.update.status = 'installing'; push(); log(`Installation de la version ${state.update.version}.`);
  setTimeout(() => process.exit(update.RESTART), 400);
}

// ---------- boucle principale ----------
async function connect() {
  const c = lcu.readLockfile();
  if (!c) return false;
  const who = await lcu.get(c, '/lol-summoner/v1/current-summoner');
  if (!who?.puuid) return false;
  conn = c; me = who;
  mastery = await lcu.get(c, '/lol-champion-mastery/v1/local-player/champion-mastery').catch(() => null) || [];
  state.me = { name: who.gameName || who.displayName, level: who.summonerLevel, rank: null };
  loadLp(); await refreshRank().catch(() => {});
  region = (await lcu.get(c, '/riotclient/region-locale').catch(() => null))?.region || region;
  state.connected = true; state.error = null; retries = 0;
  log('Connecté au client League.');
  if (AUTO && openedFor !== c.pid) { openedFor = c.pid; setTimeout(() => { if (!clients.size) openWindow(); }, 5000); }
  // L'application peut tourner plusieurs jours : suit les changements de patch.
  if (Date.now() - loadedAt > 12 * 3600e3) loadData().catch((e) => log(`Mise à jour du patch : ${e.message}`));
  loadGames(); addReviews(); loadGoal();
  state.latest = everything()[0]?.gameId || null;
  startSync();
  return true;
}
/** Parties analysées avant l'ajout du bilan : complétées depuis leur enregistrement, sans rien redemander à Riot. */
function addReviews() {
  let n = 0;
  // Objets enregistrés sous le numéro propre à un mode, avant que l'application ne les reconnaisse.
  const odd = (l) => (l || []).some((i) => itemData.canon(i) !== i);
  for (const [id, g] of games) {
    if (odd(g?.build?.items)) { g.build.items = g.build.items.map(itemData.canon); n++; }
    if (g?.live?.shops?.some((x) => odd(x.ids))) { const s = live.summarize(live.read(DATA, id), items); if (s) { g.live = s; n++; } }
  }
  for (const [id, g] of games) if (g?.live && g.live.review === undefined) { const s = live.summarize(live.read(DATA, id), items); g.live.review = s?.review || null; n++; }
  if (n) saveGames();
}
let rankAt = 0;
async function refreshRank() {
  rankAt = Date.now();
  const ranked = await lcu.get(conn, '/lol-ranked/v1/current-ranked-stats');
  const q = ranked?.queueMap?.RANKED_SOLO_5x5;
  if (state.me && q) state.me.rank = q.tier && q.tier !== 'NONE' ? { tier: q.tier, division: q.division, lp: q.leaguePoints, wins: q.wins, losses: q.losses } : null;
  noteLp();
}
async function loadData() {
  const c = await champions.load(DATA);
  items = await itemData.load(DATA, c.version); data = c; loadedAt = Date.now();
  loadWorld(true);
}
/** Statistiques mondiales : choisies selon le rang, et relues quand la collecte met à jour data/stats.json. */
function loadWorld(force) {
  const tier = state.me ? state.me.rank?.tier || null : worldTier; // League fermé : le dernier rang connu
  if (!force && tier === worldTier && Date.now() - worldSeen < 60000) return; worldSeen = Date.now(); worldTier = tier;
  let at = null; try { at = fs.statSync(path.join(DATA, worldStats.FILE)).mtimeMs; } catch { /* jamais collectées */ }
  const sig = `${at}:${tier}`; if (!force && sig === worldAt) return; worldAt = sig;
  const best = partage.choose({ own: at == null ? null : worldStats.read(DATA), tier, version: data.version }); world = best?.stats || null;
  worldStats.applyRoles(data.champs, world); state.stats = world && { ...worldStats.describe(world), shared: best.shared, near: best.near };
  if (world || at != null) log(world ? `Statistiques${best.shared ? ' livrées avec l’application' : ''} : ${world.matches} parties classées, patch ${world.patch}, ${state.stats.tiers.join(' et ')}.` : 'Statistiques ignorées : trop peu de parties, ou patch trop ancien.');
}
function disconnect() {
  if (conn) log('Client League fermé.');
  perkData = null; runePages.clear(); // un patch a pu changer les runes
  if (record && currentGameId) live.save(DATA, currentGameId, record);
  conn = null; me = null; currentGameId = null; record = null; games = new Map();
  Object.assign(state, { connected: false, phase: 'None', select: null, me: null, latest: null, sync: null, synced: false, playing: null });
}

async function tick() {
  if (!conn && !(await connect())) return;
  const phase = await lcu.get(conn, '/lol-gameflow/v1/gameflow-phase') || 'None';
  const before = state.phase;
  state.phase = phase;
  if (before !== phase) log(`Phase : ${phase}`);
  if (phase === 'ChampSelect') {
    if (before !== 'ChampSelect') { roleOverride = null; runeFollow = runePage.start(); spellFollow = spells.start(); pickable = { at: 0, ids: null }; setMode(await lcu.get(conn, '/lol-gameflow/v1/session').catch(() => null)); }
    await updateSelect();
  } else state.select = null;
  const playing = ['InProgress', 'Reconnect', 'GameStart'].includes(phase);
  if (!playing) state.playing = null;
  // Les LP arrivent parfois après l'analyse de la partie, et une esquive en retire sans partie.
  if (!playing && Date.now() - rankAt > RANK_MS) await refreshRank().catch(() => {});
  if (!playing && phase !== 'ChampSelect') { mode = modes.MODES.SR; state.mode = null; }
  if (['Lobby', 'Matchmaking', 'ReadyCheck'].includes(phase)) await updateLobby().catch(() => { state.slots = null; }); else if (phase !== 'ChampSelect' && !playing) state.slots = null;
  if (playing && (!state.playing || (phase === 'InProgress' && !currentGameId))) {
    const s = await lcu.get(conn, '/lol-gameflow/v1/session');
    const cfg = await lcu.get(conn, '/lol-game-settings/v1/game-settings').catch(() => null);
    setMode(s);
    state.windowed = cfg?.General?.WindowMode == null ? null : cfg.General.WindowMode !== 0;
    state.playing = pick(s?.gameData?.playerChampionSelections?.find((p) => p.puuid === me.puuid)?.championId);
    // Carte 22 = TFT, non analysé.
    if (phase === 'InProgress' && s?.map?.id !== 22) currentGameId = s?.gameData?.gameId || null;
    if (currentGameId && !record) record = live.read(DATA, currentGameId) || live.newRecord();
    if (record && suggested && !record.suggested && Date.now() - suggested.at < 15 * 60000) record.suggested = suggested.ids;
    suggested = null;
  }
  if (phase === 'InProgress' && record && Date.now() - lastSample >= LIVE_MS) {
    lastSample = Date.now();
    // Indisponible pendant l'écran de chargement : on réessaie au relevé suivant.
    const rec = record;
    live.sample(DATA, currentGameId, rec).then((ok) => { if (!ok || !band.on || !modes.get(rec.mode).band) return; const ctx = { ...bandContext(rec), rec }; const off = fadeOff(ctx.level);
      // Le bilan ne juge que les conseils réellement affichés.
      if (!off.has('mission')) missions.step(ctx); if (!off.has('buy')) review.note(rec, buy.next(ctx)); review.seen(rec, ctx); }).catch((e) => { if (!/ECONN|timeout|socket|HTTP|404/i.test(e.message)) log(`Relevé en jeu : ${e.message}`); });
    if (band.on && record.now && modes.get(record.mode).band) showBand();
  }
  if (currentGameId && !playing) {
    if (record) live.save(DATA, currentGameId, record);
    record = null;
    afterGame(currentGameId); currentGameId = null;
  }
  if (state.syncFailed && !syncing && !state.pending && !playing && phase !== 'ChampSelect' && retries < 5 && Date.now() - lastSync > 120000) { retries++; startSync(); }
}

async function loop() {
  let misses = 0;
  for (;;) {
    try { await tick(); misses = 0; } catch (e) {
      // Un raté isolé est normal pendant les changements d'écran ; plusieurs de suite = client fermé.
      if (++misses >= 3 || e.code === 'ECONNREFUSED') disconnect();
    }
    checkUpdate(); applyUpdate();
    try { loadWorld(); collectTick(); } catch (e) { log(`Statistiques : ${e.message}`); }
    push();
    await sleep(state.phase === 'ChampSelect' ? SELECT_MS : IDLE_MS);
  }
}

// ---------- serveur local ----------
const PUBLIC = path.join(__dirname, 'public');
const item = (id) => { const i = items.byId.get(id); return i ? { name: i.name, icon: items.icon(id) } : null; };
const withInfo = (g) => ({ ...g, champion: pick(g.championId), opponent: pick(g.opponentId) });
const pick = (id) => { const c = data.byId.get(id); return c ? { name: c.name, icon: c.icon } : null; };
function gameList() {
  const all = sorted();
  const p = coachProfile(all);
  const label = (g) => modes.of(g).name || null;
  if (p) {
    p.champs = p.champs.map((c) => ({ ...c, ...pick(c.id) }));
    p.deaths.killers = p.deaths.killers.map((k) => ({ ...k, ...pick(k.id) }));
    p.peers = peers(all, p.role, world);
    p.style = style.view(styleOf(p.role), { stats: world, data, games: all, mastery });
  }
  return {
    games: everything().slice(0, 40).map((g) => withInfo({ mode: label(g), gameId: g.gameId, date: g.date, win: g.win, k: g.k, d: g.d, a: g.a, role: g.role, mapId: g.mapId, championId: g.championId, m: g.m })),
    profile: p, picks: p ? pickCtx('SR').summary : null, map: items.map, goal: goals.view(goal, all), lp: lpView(),
  };
}
const aimed = (x) => ({ ...x, target: pick(x.target) });
function gameDetail(id) {
  const g = games.get(id);
  if (!g) return null;
  const md = modes.of(g); const same = sorted(md.key).filter((x) => x.gameId !== id && x.role === g.role && x.build);
  const oppAvg = {};
  if (same.length >= 4) {
    for (const k of Object.keys(g.opp || {})) {
      const v = same.slice(0, 20).map((x) => x.opp?.[k]).filter((x) => typeof x === 'number');
      if (v.length >= 4) oppAvg[k] = v.reduce((a, b) => a + b, 0) / v.length;
    }
  }
  return {
    ...withInfo(g), lp: lpView()?.points.find((p) => p.gameId === id)?.d ?? null, mode: md.name || null, short: md.short, advice: md.lane && g.role ? advise(g, same.slice(0, 20), data.byId.get(g.championId)) : adviseField(g, data.byId.get(g.championId), md), oppAvg, goal: goals.resultOf(goal, id),
    ganks: g.ganks ? { me: g.ganks.me.map(aimed), opp: g.ganks.opp.map(aimed), missed: g.ganks.missed } : null, toll: perspective(g.toll, g.role), items: (g.build?.items || []).map(item).filter(Boolean), draft: undefined, pick: md.lane && g.draft ? pickReview.reviewPick(g, pickCtx(md.key)) : null,
    review: g.live?.review ? {
      missions: g.live.review.missions, stats: review.stats(sorted(md.key).filter((x) => x.role === g.role)),
      buys: g.live.review.buys.map((b) => ({ t: b.t, ok: b.ok, target: item(b.target), items: b.ids.map(item).filter(Boolean) })),
    } : null,
    shops: (g.live?.shops || []).map((s) => ({ t: s.t, held: s.held, items: s.ids.map(item).filter(Boolean) })),
  };
}

const server = http.createServer((req, res) => {
  try { handle(req, res); } catch (e) {
    console.error(e);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});

/** Corps d'une requête, limité à ce qu'une clé demande. */
const body = (req) => new Promise((ok, no) => { let b = ''; req.on('data', (c) => { b += c; if (b.length > 2000) { no(new Error('trop long')); req.destroy(); } }); req.on('end', () => ok(b)); req.on('error', no); });

function handle(req, res) {
  // N'accepte que l'interface locale (protection contre les sites tiers).
  const okHosts = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];
  if (!okHosts.includes(req.headers.host) || (req.headers.origin && !okHosts.some((h) => req.headers.origin === `http://${h}`))) {
    res.writeHead(403); return res.end();
  }
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
  if (url.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    res.write(`data: ${JSON.stringify(state)}\n\n`);
    clients.add(res);
    return req.on('close', () => clients.delete(res));
  }
  if (url.pathname === '/api/games') return json(gameList());
  if (url.pathname.startsWith('/api/games/')) {
    const g = gameDetail(Number(url.pathname.split('/')[3]));
    return g ? json(g) : json({ error: 'Partie introuvable' }, 404);
  }
  if (url.pathname === '/api/goal/next' && req.method === 'POST') {
    if (!me) return json({ error: 'Client fermé' }, 409);
    goals.skip(goal, sorted(), coachProfile(sorted())); saveGoal(); state.goalAt = Date.now(); push();
    return json({ ok: true });
  }
  if (url.pathname === '/api/overlay') {
    if (req.method !== 'POST') { bandSeen = Date.now(); return json(bandState()); }
    const q = url.searchParams;
    if (q.has('on')) band.on = q.get('on') === '1';
    if (POS.includes(q.get('pos'))) band.pos = q.get('pos');
    fs.writeFileSync(BAND_FILE, JSON.stringify(band));
    if (band.on && !inGame()) previewUntil = Date.now() + 8000; // aperçu à l'écran après chaque réglage
    if (!band.on) previewUntil = 0; else showBand();
    push(); return json({ ok: true });
  }
  if (url.pathname === '/api/runes' && req.method === 'POST') {
    const q = url.searchParams;
    if (q.has('auto')) { runeAuto = q.get('auto') === '1'; saveImports(); if (!runeAuto) runeFollow.force = false; }
    // Clic explicite : on écrit tout de suite, même si la page avait été retouchée.
    if (q.has('page')) runeFollow.choice = q.get('page');
    if (q.get('auto') === '1' || q.has('page')) Object.assign(runeFollow, { force: true, last: null, wish: null, status: 'idle', error: null });
    return json({ ok: true });
  }
  if (url.pathname === '/api/spells' && req.method === 'POST') {
    const q = url.searchParams; const on = q.get('auto') === '1';
    if (q.has('auto')) { spellAuto = on; saveImports(); if (!on) spellFollow.force = false; }
    // Clic explicite : on écrit tout de suite, même si les sorts avaient été changés.
    if (q.has('pick')) spellFollow.choice = q.get('pick');
    if (on || q.has('pick')) Object.assign(spellFollow, { force: q.has('pick') || spellFollow.force, last: null, status: 'idle', error: null });
    return json({ ok: true });
  }
  if (url.pathname === '/api/keys' && req.method === 'POST') return void keyboard.set(url.searchParams.get('mode')).then((ok) => json({ ok }, ok ? 200 : 400)).catch((e) => { log(`Clavier : ${e.message}`); json({ error: 'save' }, 500); });
  // La clé arrive dans le corps, jamais dans l'adresse, et n'est jamais renvoyée.
  if (url.pathname === '/api/key' && req.method === 'POST') {
    if (!canCollect) return json({ error: 'demo' }, 409);
    return void (url.searchParams.has('remove') ? pilot.removeKey() : body(req).then((b) => pilot.setKey(b))).then((r) => { push(); json(r, r.ok ? 200 : 400); }).catch((e) => { log(`Clé Riot : ${e.message}`); if (!res.destroyed) json({ error: 'save' }, 500); });
  }
  if (url.pathname === '/api/collect' && req.method === 'POST') return void pilot.setOn(url.searchParams.get('on') === '1').then((r) => { push(); json(r); }).catch((e) => { log(`Collecte : ${e.message}`); json({ error: 'save' }, 500); });
  if (url.pathname === '/api/update' && req.method === 'POST') {
    if (!canUpdate) return json({ error: 'Indisponible' }, 409);
    if (url.searchParams.has('auto')) { state.update.auto = url.searchParams.get('auto') === '1'; fs.writeFileSync(MAJ_FILE, JSON.stringify({ ...majRead(), auto: state.update.auto })); majAt = 0; push(); } else checkUpdate(true);
    return json({ ok: true });
  }
  if (url.pathname === '/api/quit' && req.method === 'POST') {
    json({ ok: true });
    if (record && currentGameId) live.save(DATA, currentGameId, record);
    state.quit = true; push(); // la fenêtre se ferme avec l'application
    return setTimeout(() => process.exit(0), clients.size ? 1200 : 200);
  }
  if (url.pathname === '/api/role' && req.method === 'POST') {
    const r = url.searchParams.get('r');
    roleOverride = champions.ROLES.includes(r) ? r : null;
    return json({ ok: true });
  }
  // Liste fermée : aucun autre fichier du disque n'est servi.
  const page = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/glyphs.js': ['glyphs.js', 'text/javascript'], '/fade.js': ['fade.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] }[url.pathname];
  if (url.pathname === '/icone.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); return fs.createReadStream(path.join(PUBLIC, 'icone.png')).on('error', () => res.end()).pipe(res); }
  if (page) {
    res.writeHead(200, { 'Content-Type': `${page[1]}; charset=utf-8`, 'Cache-Control': 'no-store' });
    return fs.createReadStream(path.join(PUBLIC, page[0])).pipe(res);
  }
  res.writeHead(404); return res.end();
}

/** Ouvre la fenêtre de l'application, ou un navigateur si elle manque. Renvoie son processus. */
function openWindow() {
  const exe = path.join(update.windowDir(__dirname), 'LoL Coach.exe');
  if (!fs.existsSync(exe)) return openBrowser();
  const p = spawn(exe, [String(PORT)], { cwd: path.dirname(exe), detached: true, stdio: 'ignore' });
  p.on('error', (e) => { log(`Fenêtre : ${e.message}`); openBrowser(); });
  p.on('exit', (code) => { if (code) { log(`Fenêtre indisponible (code ${code}) : ouverture dans le navigateur.`); openBrowser(); } });
  p.unref(); return p;
}
function openBrowser() {
  const url = `http://127.0.0.1:${PORT}/`;
  const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA]
    .filter(Boolean).flatMap((d) => [path.join(d, 'Microsoft/Edge/Application/msedge.exe'), path.join(d, 'Google/Chrome/Application/chrome.exe')])
    .find((f) => fs.existsSync(f));
  const p = edge ? spawn(edge, [`--app=${url}`, '--window-size=1180,860'], { detached: true, stdio: 'ignore' })
    : spawn('cmd', ['/c', 'start', '', url], { detached: true, windowsHide: true, stdio: 'ignore' });
  p.on('error', () => console.log(`Ouvre cette adresse dans ton navigateur : ${url}`));
  p.unref();
}

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.log('LoL Coach est déjà lancé : ouverture de la fenêtre.'); const p = OPEN ? openWindow() : null; p?.on('exit', () => setTimeout(() => process.exit(0), 500)); setTimeout(() => process.exit(0), p ? 8000 : 500); } else throw e;
});

// Si le superviseur disparaît, ne pas rester orphelin.
if (process.send) process.on('disconnect', () => process.exit(0));

(async () => {
  console.log('Chargement des données des champions...');
  await loadData();
  // Change à chaque modification de l'interface : une page restée ouverte se recharge toute seule.
  state.windowed = null;
  state.build = Math.max(...fs.readdirSync(PUBLIC).map((f) => Math.round(fs.statSync(path.join(PUBLIC, f)).mtimeMs)));
  if (DEMO) process.env.LOL_LOCKFILE = await require('./demo/mock-client').start(data, DATA);
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`LoL Coach prêt : http://127.0.0.1:${PORT}  (patch ${data.version})`);
    process.send?.('ready'); // le superviseur valide alors une nouvelle version
    if (OPEN) openWindow();
    loop();
  });
})().catch((e) => { console.error(e.message); process.exit(1); });
