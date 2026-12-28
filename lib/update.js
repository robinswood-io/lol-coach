// Mises à jour depuis les versions publiées sur GitHub. Rien n'est envoyé : une simple lecture de la dernière version.
// Le fichier téléchargé est vérifié (empreinte publiée par GitHub, liste fermée de fichiers), préparé dans `maj/`,
// puis installé par superviseur.js au redémarrage. En cas d'échec, l'ancienne version est remise.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const FILE = 'maj.json.gz';
const RESTART = 75; // code de sortie qui demande au superviseur d'installer la mise à jour
const MAX = 20 * 1024 * 1024;
// Seuls ces fichiers peuvent être remplacés : jamais les données, ni le moteur, ni un chemin hors de l'application.
const ALLOWED = /^(?:(?:lib|public)\/[a-z0-9-]+\.(?:js|css|html|png)|server\.js|superviseur\.js|bandeau\.ps1|package\.json)$/;
const NEEDED = ['server.js', 'superviseur.js', 'package.json', 'public/index.html', 'public/app.js'];

const parts = (v) => { const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '')); return m ? m.slice(1).map(Number) : null; };
/** a est-elle plus récente que b ? Faux si l'une des deux est illisible. */
function newer(a, b) {
  const x = parts(a); const y = parts(b); if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
const major = (v) => Number(String(v).replace(/^v/, '').split('.')[0]);

/** Contenu vérifié d'une mise à jour, ou une erreur. */
function unpack(buf, digest, version) {
  const hash = `sha256:${crypto.createHash('sha256').update(buf).digest('hex')}`;
  if (!digest || digest !== hash) throw new Error('empreinte incorrecte');
  const p = JSON.parse(zlib.gunzipSync(buf, { maxOutputLength: MAX }).toString('utf8'));
  if (parts(p.version)?.join() !== parts(version)?.join()) throw new Error('version inattendue');
  const names = Object.keys(p.files || {});
  if (NEEDED.some((n) => !names.includes(n))) throw new Error('fichiers manquants');
  const bad = names.find((n) => !ALLOWED.test(n)); if (bad) throw new Error(`fichier refusé : ${bad}`);
  return p;
}

/** Prépare les fichiers dans `maj/`. Le fichier `pret` est écrit en dernier : sans lui, le superviseur ignore le dossier. */
function stage(dir, p) {
  const to = path.join(dir, 'maj'); fs.rmSync(to, { recursive: true, force: true });
  for (const [name, b64] of Object.entries(p.files)) { const f = path.join(to, 'fichiers', name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(b64, 'base64')); }
  fs.writeFileSync(path.join(to, 'pret'), p.version);
}

async function read(url, headers = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': 'LoL-Coach', ...headers }, signal: AbortSignal.timeout(60000) });
  if (r.status === 404) return null; // aucune version publiée
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer()); if (b.length > MAX) throw new Error('fichier trop gros');
  return b;
}

/** Cherche une version plus récente et la prépare. o : { dir, repo, version, skip, api }. Renvoie { status, version, page }. */
async function check({ dir, repo, version, skip, api = 'https://api.github.com' }) {
  const raw = await read(`${api}/repos/${repo}/releases/latest`, { Accept: 'application/vnd.github+json' });
  const rel = raw && JSON.parse(raw); if (!rel || !newer(rel.tag_name, version)) return { status: 'current' };
  const v = String(rel.tag_name).replace(/^v/, ''); const page = `https://github.com/${repo}/releases/latest`;
  if (v === skip) return { status: 'failed', version: v, page }; // déjà essayée et annulée sur ce PC
  const a = rel.assets?.find((x) => x.name === FILE); if (!a) return { status: 'manual', version: v, page };
  const p = unpack(await read(a.browser_download_url), a.digest, v);
  if (major(p.engine) > major(process.version)) return { status: 'manual', version: v, page }; // moteur à changer : paquet complet
  stage(dir, p); return { status: 'ready', version: v, page };
}

module.exports = { FILE, RESTART, ALLOWED, newer, unpack, stage, check };
