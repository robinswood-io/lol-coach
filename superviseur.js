// Lance server.js, le relance s'il s'arrête sur une erreur, installe les mises à jour et tient le journal (data/journal.log).
// Un arrêt volontaire (bouton « Arrêter », ou application déjà ouverte) renvoie le code 0 : pas de relance.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const DIR = path.join(__dirname, process.argv.includes('--demo') ? 'data-demo' : 'data');
const LOG = path.join(DIR, 'journal.log');
const MAX = 1024 * 1024;
const RESTART = 75; // server.js a préparé une mise à jour dans maj/
const NEW = path.join(__dirname, 'maj'); const OLD = path.join(__dirname, 'avant');
const TRIAL = 5 * 60000; // délai laissé à une nouvelle version pour démarrer, même sur un PC lent

function log(text) {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    if (fs.existsSync(LOG) && fs.statSync(LOG).size > MAX) fs.renameSync(LOG, path.join(DIR, 'journal-ancien.log'));
    const d = new Date(); const two = (x) => String(x).padStart(2, '0');
    const at = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
    fs.appendFileSync(LOG, text.split(/\r?\n/).filter((l) => l.trim()).map((l) => `${at}  ${l}\n`).join(''));
  } catch { /* un journal indisponible ne doit pas empêcher l'application de tourner */ }
}

// ---------- mises à jour ----------
const files = (dir, sub = '') => fs.readdirSync(path.join(dir, sub), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(dir, path.join(sub, e.name)) : [path.join(sub, e.name)]));
const copy = (from, to, name) => { fs.mkdirSync(path.dirname(path.join(to, name)), { recursive: true }); fs.copyFileSync(path.join(from, name), path.join(to, name)); };
const note = (o) => { const f = path.join(DIR, 'maj.json'); let was = {}; try { was = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* premier essai */ } fs.writeFileSync(f, JSON.stringify({ ...was, ...o })); };

/** Remplace les fichiers de l'application après en avoir gardé une copie dans avant/. Renvoie la version installée, ou null. */
function install() {
  let version; try { version = fs.readFileSync(path.join(NEW, 'pret'), 'utf8').trim(); } catch { return null; }
  const from = path.join(NEW, 'fichiers');
  try {
    fs.rmSync(OLD, { recursive: true, force: true }); const list = files(from);
    // « nouveaux » : fichiers absents de l'ancienne version, à retirer en cas de retour en arrière.
    const added = list.filter((n) => !fs.existsSync(path.join(__dirname, n)));
    for (const n of list) if (!added.includes(n)) copy(__dirname, path.join(OLD, 'fichiers'), n);
    fs.mkdirSync(OLD, { recursive: true }); fs.writeFileSync(path.join(OLD, 'nouveaux.json'), JSON.stringify(added));
    for (const n of list) copy(from, __dirname, n);
    log(`Version ${version} installée, démarrage en cours.`); note({ trial: version });
  } catch (e) { log(`Mise à jour impossible : ${e.message}`); restore(version); version = null; }
  fs.rmSync(NEW, { recursive: true, force: true });
  return version;
}
/** Remet l'ancienne version et note celle qui a échoué, pour ne pas la réinstaller. */
function restore(version) {
  try {
    const from = path.join(OLD, 'fichiers'); if (!fs.existsSync(path.join(OLD, 'nouveaux.json'))) { if (fs.existsSync(from)) for (const n of files(from)) copy(from, __dirname, n); } else {
      for (const n of files(from)) copy(from, __dirname, n);
      for (const n of JSON.parse(fs.readFileSync(path.join(OLD, 'nouveaux.json'), 'utf8'))) fs.rmSync(path.join(__dirname, n), { force: true });
    }
    log(`Retour à la version précédente : la ${version} n'a pas démarré.`);
  } catch (e) { log(`Retour en arrière impossible : ${e.message}`); }
  note({ skip: version, trial: null });
}

let wait = 2000;
function start(args, trial) {
  const born = Date.now(); let ready = false;
  // process.execPath : le vrai node.exe, pour ne pas laisser de processus orphelin derrière un lanceur de versions.
  const p = spawn(process.execPath, [path.join(__dirname, 'server.js'), ...args], { cwd: __dirname, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  const late = trial && setTimeout(() => { if (!ready) p.kill(); }, TRIAL);
  p.on('message', (m) => { if (m !== 'ready' || ready) return; ready = true; clearTimeout(late); if (trial) { log(`Mise à jour ${trial} réussie.`); note({ trial: null, skip: null }); } });
  p.stdout.on('data', (b) => log(String(b)));
  p.stderr.on('data', (b) => log(`ERREUR ${b}`));
  p.on('error', (e) => log(`Lancement impossible : ${e.message}`));
  p.on('close', (code, signal) => {
    clearTimeout(late);
    // La page déjà ouverte se reconnecte seule : inutile d'en ouvrir une autre.
    const again = [...new Set([...args, '--no-open'])];
    if (code === RESTART) return start(again, install());
    if (code === 0) { log('Arrêt volontaire.'); process.exit(0); }
    if (trial && !ready) { restore(trial); return start(again); }
    if (Date.now() - born > 60000) wait = 2000;
    log(`Arrêt inattendu (code ${code}${signal ? `, signal ${signal}` : ''}). Relance dans ${wait / 1000} s.`);
    setTimeout(() => start(again), wait);
    wait = Math.min(60000, wait * 2);
  });
}
log('Démarrage de LoL Coach.');
// PC éteint pendant l'essai d'une nouvelle version : elle garde son droit au retour en arrière.
let trial = null; try { trial = JSON.parse(fs.readFileSync(path.join(DIR, 'maj.json'), 'utf8')).trial || null; } catch { /* aucune mise à jour en cours */ }
start(process.argv.slice(2), trial);
