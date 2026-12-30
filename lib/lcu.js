// Accès au client League of Legends (API locale du client), en lecture, sauf pour les pages de runes (lib/runepage.js) et tes deux sorts d'invocateur (lib/spells.js).
// Toute autre écriture est refusée ici : l'application ne peut ni pick, ni ban, ni cliquer à ta place.
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');

function lockfileCandidates() {
  if (process.env.LOL_LOCKFILE) return [process.env.LOL_LOCKFILE];
  const dirs = [];
  try {
    const f = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Riot Games', 'RiotClientInstalls.json');
    dirs.push(...Object.keys(JSON.parse(fs.readFileSync(f, 'utf8')).associated_client || {}));
  } catch { /* fichier absent : on garde le chemin par défaut */ }
  dirs.push('C:\\Riot Games\\League of Legends');
  return [...new Set(dirs.map((d) => path.join(d, 'lockfile')))];
}

function readLockfile() {
  for (const f of lockfileCandidates()) {
    try {
      const [, pid, port, password, protocol] = fs.readFileSync(f, 'utf8').trim().split(':');
      if (port && password) return { pid, port: Number(port), password, protocol };
    } catch { /* client fermé */ }
  }
  return null;
}

/** GET sur l'API locale. Renvoie null sur 404 ; lève une erreur sinon. */
const get = (conn, url, timeout = 8000) => call(conn, 'GET', url, null, timeout);

const RUNES = /^\/lol-perks\/v1\/pages(\/\d+)?$/;
/** Crée ou remplace une page de runes. Aucune autre adresse n'est acceptée. */
function writeRunes(conn, method, url, body) {
  if (!RUNES.test(url) || !['POST', 'PUT'].includes(method)) return Promise.reject(new Error('Écriture refusée'));
  return call(conn, method, url, JSON.stringify(body), 4000);
}

const SPELLS = new Set([1, 3, 4, 6, 7, 11, 12, 13, 14, 21, 32]);
/** Choisit les deux sorts d'invocateur du joueur. L'adresse et le contenu sont fixes : rien d'autre ne peut changer par là. */
function writeSpells(conn, pair) {
  const [a, b] = pair || []; if (pair?.length !== 2 || a === b || !SPELLS.has(a) || !SPELLS.has(b)) return Promise.reject(new Error('Écriture refusée'));
  return call(conn, 'PATCH', '/lol-champ-select/v1/session/my-selection', JSON.stringify({ spell1Id: a, spell2Id: b }), 4000);
}

function call(conn, method, url, body, timeout) {
  const mod = conn.protocol === 'http' ? http : https;
  return new Promise((resolve, reject) => {
    const req = mod.request({
      method,
      host: '127.0.0.1',
      port: conn.port,
      path: url,
      auth: `riot:${conn.password}`,
      // Le client utilise un certificat auto-signé ; la connexion ne quitte jamais 127.0.0.1.
      rejectUnauthorized: false,
      headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {}) },
      timeout,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('error', reject);
      res.on('end', () => {
        if (res.statusCode === 404) return resolve(null);
        const body = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode >= 400) return reject(new Error(`Client LoL : HTTP ${res.statusCode} sur ${url}`));
        try { resolve(body ? JSON.parse(body) : null); } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => req.destroy(new Error(`Client LoL : délai dépassé sur ${url}`)));
    req.on('error', reject);
    req.end(body || undefined);
  });
}

module.exports = { readLockfile, get, writeRunes, writeSpells };
