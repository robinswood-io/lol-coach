// Crée les fichiers de mise à jour automatique (application, puis fenêtre) depuis le dossier app\ d'un paquet.
// Usage : node maj.js <dossier app> <maj.json.gz> <fenetre.json.gz>
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { ALLOWED, WINDOW_FILES, windowDir, unpack, unpackWindow } = require('../lib/update');
const [app, out, win] = process.argv.slice(2);
const { version, fenetre } = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8'));
const files = {};
for (const d of ['', 'lib', 'public']) for (const e of fs.readdirSync(path.join(app, d), { withFileTypes: true })) {
  const name = d ? `${d}/${e.name}` : e.name; if (!e.isFile() || name === 'lolcoach.ico') continue;
  if (!ALLOWED.test(name)) throw new Error(`Fichier non prévu dans la mise à jour : ${name}`);
  files[name] = fs.readFileSync(path.join(app, name)).toString('base64');
}
const buf = zlib.gzipSync(JSON.stringify({ version, engine: process.version, files }), { level: 9 });
unpack(buf, `sha256:${require('crypto').createHash('sha256').update(buf).digest('hex')}`, version); // relu comme le fera l'application
fs.writeFileSync(out, buf); console.log(`${out} : version ${version}, ${Object.keys(files).length} fichiers, ${Math.round(buf.length / 1024)} Ko`);

if (win) {
  const w = zlib.gzipSync(JSON.stringify({ fenetre, files: Object.fromEntries(WINDOW_FILES.map((n) => [n, fs.readFileSync(path.join(windowDir(app), n)).toString('base64')])) }), { level: 9 });
  unpackWindow(w, `sha256:${require('crypto').createHash('sha256').update(w).digest('hex')}`, fenetre);
  fs.writeFileSync(win, w); console.log(`${win} : fenêtre ${fenetre}, ${Math.round(w.length / 1024)} Ko`);
}
