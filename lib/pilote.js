// Pilote la collecte des statistiques depuis l'application : clé Riot du joueur, marche et arrêt, progression.
// La collecte elle-même tourne dans son propre processus (collecte.js), pour ne jamais ralentir l'application.
// La clé reste dans data/cle-riot.txt : ni l'état diffusé à l'interface, ni le journal ne la contiennent.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { PLATFORM, findKey, probe } = require('./riot');
const { TIERS, TARGET, KEY_FILE, readKey } = require('./collecte');
const { GROUPS } = require('./partage');

const FILE = 'collecte.json'; // { on, platform, tiers } : le serveur et le rang restent connus quand League est fermé
// Avec "share": true dans ce fichier (réservé à celui qui publie l'application), la collecte continue ensuite avec les autres groupes de rangs.
const SHARE_TARGET = 15000;
const RETRY = { objectif: 6 * 3600e3, épuisé: 3600e3, error: 600e3 }; // délai avant de relancer, selon la fin de la collecte

/** Ton rang et le suivant : les joueurs que tu affrontes, et ceux que tu vises. */
function tiersFor(tier) {
  if (!tier) return ['SILVER', 'GOLD']; // non classé : le milieu du classement
  const i = TIERS.indexOf(tier); return i < 0 || i === TIERS.length - 1 ? TIERS.slice(-2) : [tier, TIERS[i + 1]];
}

/** onChange reçoit l'état à afficher. run et check se remplacent dans les tests. */
function create({ dir, log = () => {}, onChange = () => {}, now = Date.now, check = probe,
  run = (args) => spawn(process.execPath, [path.join(__dirname, 'collecte.js'), ...args], { cwd: dir, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }) }) {
  const file = path.join(dir, FILE); const keyFile = path.join(dir, KEY_FILE);
  let conf = { on: true, platform: null, tiers: null }; try { conf = { ...conf, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* jamais réglée */ }
  const save = () => { fs.writeFileSync(`${file}.tmp`, JSON.stringify(conf)); fs.renameSync(`${file}.tmp`, file); };
  let key = !!readKey(dir); let refused = false; let proc = null; let next = 0; let resting = null; let args = ''; let group = null; let waiting = 0; let queue = Promise.resolve();
  const seen = { matches: null, target: TARGET, perMin: null, patch: null, error: null };

  const status = () => (!key ? 'nokey' : refused ? 'refused' : !conf.on ? 'off' : proc ? 'running' : !conf.platform ? 'noserver' : resting || 'running');
  const view = () => ({ key, on: conf.on, status: status(), tiers: (proc && group) || conf.tiers, sharing: !!(proc && group), ...seen });
  let last = ''; const changed = () => { const v = view(); const s = JSON.stringify(v); if (s !== last) { last = s; onChange(v); } };

  const base = (patch, tiers) => ['--donnees', dir, '--serveur', conf.platform, '--rangs', tiers.join(','), '--patch', patch];
  /** Groupe de rangs qu'il reste à recueillir pour les statistiques partagées, une fois les tiens terminés. */
  function nextGroup(patch) {
    if (!conf.share) return null; if (conf.shared?.patch !== patch) conf.shared = { patch, done: [] };
    return GROUPS.find((g) => !conf.shared.done.includes(g.join(',')) && !g.every((t) => conf.tiers.includes(t))) || null;
  }
  /** extra : groupe de rangs recueilli en plus, pour les statistiques partagées. */
  function start(patch, extra = null) {
    const own = base(patch, conf.tiers); args = own.join(' '); const a = extra ? [...base(patch, extra), '--objectif', String(SHARE_TARGET), '--partage'] : own;
    const p = run(a); proc = p; group = extra; let end = null; resting = null; Object.assign(seen, { patch, error: null, perMin: null });
    // La partie en cours passe avant.
    try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* priorité normale */ }
    p.on('message', (m) => { if (proc !== p) return; if (m.end || m.error) end = m; for (const k of ['matches', 'target', 'perMin']) if (m[k] !== undefined) seen[k] = m[k]; changed(); });
    const over = () => {
      if (proc !== p) return; proc = null; seen.perMin = null;
      if (end?.error === 'key') { refused = true; log('Collecte : Riot refuse la clé.'); } else {
        const why = end?.end || 'error'; if (group && why !== 'error') { conf.shared.done.push(group.join(',')); save(); } else next = now() + (RETRY[why] ?? RETRY.error); resting = group && why !== 'error' ? 'done' : why === 'objectif' ? 'done' : why === 'épuisé' ? 'pause' : 'wait';
        if (resting === 'wait') { seen.error = end?.text || 'arrêt inattendu'; log(`Collecte interrompue : ${seen.error}`); } else log(`Collecte : ${why}, ${seen.matches} parties.`);
      }
      changed();
    };
    p.on('error', (e) => { end ||= { error: 'other', text: e.message }; over(); }); p.on('exit', over);
    log(`Collecte des statistiques : patch ${patch}, ${(extra || conf.tiers).join(' et ')}, ${conf.platform}${extra ? ', pour les statistiques partagées' : ''}.`);
  }
  /** Arrêt demandé : la collecte publie ce qu'elle a. Attend la fin du processus pour ne jamais en avoir deux. */
  function stop() {
    const p = proc; if (!p) return Promise.resolve(); proc = null; seen.perMin = null;
    return new Promise((ok) => { const t = setTimeout(() => { log('Collecte arrêtée de force.'); p.kill(); }, 8000); p.once('exit', () => { clearTimeout(t); ok(); }); try { p.send('stop'); } catch { p.kill(); } });
  }
  /** Une action après l'autre : un clic pendant l'arrêt précédent est exécuté ensuite, jamais perdu. */
  function alone(f) { waiting++; const r = queue.then(f).finally(() => { waiting--; changed(); }); queue = r.catch(() => {}); return r; }

  return {
    view,
    /** Appelé en continu. Sans region ni rank (League fermé, joueur non classé), les derniers connus servent. */
    tick({ patch, region, rank }) {
      const platform = PLATFORM[String(region || '').toUpperCase()] || conf.platform; const tiers = rank ? tiersFor(rank) : conf.tiers || tiersFor(null);
      if (platform !== conf.platform || String(tiers) !== String(conf.tiers)) { conf.platform = platform; conf.tiers = tiers; next = 0; save(); }
      if (waiting || !patch) return changed();
      if (key && !refused && conf.on && conf.platform) {
        const wanted = base(patch, conf.tiers).join(' '); const more = !proc && wanted === args && resting === 'done' && now() < next && nextGroup(patch);
        // Nouveau patch, nouveau rang ou autre serveur : la collecte repart avec les bons réglages.
        if (proc && wanted !== args) alone(stop); else if (more) start(patch, more); else if (!proc && (wanted !== args || now() >= next)) start(patch);
      }
      changed();
    },
    /** Vérifie la clé auprès de Riot avant de l'enregistrer. Renvoie { ok } ou { error: format | refused | network }. */
    setKey: (text) => alone(async () => {
      const k = findKey(text); if (!k) return { error: 'format' };
      let ok; try { ok = await check({ key: k, platform: conf.platform || undefined }); } catch { return { error: 'network' }; }
      if (!ok) return { error: 'refused' };
      await stop(); fs.writeFileSync(`${keyFile}.tmp`, `${k}\n`, { mode: 0o600 }); fs.renameSync(`${keyFile}.tmp`, keyFile);
      key = true; refused = false; next = 0; conf.on = true; save(); log('Clé Riot enregistrée.'); return { ok: true };
    }),
    removeKey: () => alone(async () => { await stop(); fs.rmSync(keyFile, { force: true }); key = false; refused = false; resting = null; next = 0; log('Clé Riot supprimée.'); return { ok: true }; }),
    setOn: (on) => alone(async () => { conf.on = on; save(); next = 0; if (!on) await stop(); return { ok: true }; }),
    stop,
  };
}

module.exports = { create, tiersFor, SHARE_TARGET };
