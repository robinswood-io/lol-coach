// Crée le fichier de mise à jour automatique depuis le dossier app\ d'un paquet. Usage : node maj.js <dossier app> <fichier de sortie>
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { ALLOWED, unpack } = require('../lib/update');
const [app, out] = process.argv.slice(2);
const { version } = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8'));
const files = {};
for (const d of ['', 'lib', 'public']) for (const e of fs.readdirSync(path.join(app, d), { withFileTypes: true })) {
  const name = d ? `${d}/${e.name}` : e.name; if (!e.isFile() || name === 'lolcoach.ico') continue;
  if (!ALLOWED.test(name)) throw new Error(`Fichier non prévu dans la mise à jour : ${name}`);
  files[name] = fs.readFileSync(path.join(app, name)).toString('base64');
}
const buf = zlib.gzipSync(JSON.stringify({ version, engine: process.version, files }), { level: 9 });
unpack(buf, `sha256:${require('crypto').createHash('sha256').update(buf).digest('hex')}`, version); // relu comme le fera l'application
fs.writeFileSync(out, buf); console.log(`${out} : version ${version}, ${Object.keys(files).length} fichiers, ${Math.round(buf.length / 1024)} Ko`);
