// Résume les parties recueillies en statistiques à livrer avec l'application (lib/partage.js).
// Usage : node partager.js <dossier data de l'application> <fichier à écrire>. Les données sont seulement lues.
const fs = require('fs');
const path = require('path');
const { age } = require('../lib/stats');
const { GROUPS, LEAST, build } = require('../lib/partage');

const [dir, out] = process.argv.slice(2); if (!dir || !out) { console.error('Usage : node partager.js <dossier data> <fichier à écrire>'); process.exit(1); }
const raw = path.join(dir, 'monde'); const patches = fs.readdirSync(raw).map((f) => /^(\d+\.\d+)\.jsonl$/.exec(f)?.[1]).filter(Boolean);
const read = (v) => fs.readFileSync(path.join(raw, `${v}.jsonl`), 'utf8').split('\n').flatMap((l) => { if (!l) return []; try { return [JSON.parse(l)]; } catch { return []; } }); // dernière ligne en cours d'écriture : ignorée
const [patch] = patches.sort((a, b) => age(a, b)); if (!patch) { console.error('Aucune partie recueillie.'); process.exit(1); }
const before = patches.find((v) => age(v, patch) === 1); const list = build([...read(patch), ...(before ? read(before) : [])], { patch, before });
if (!list.length) { console.error(`Moins de ${LEAST} parties par groupe de rangs : rien à livrer.`); process.exit(1); }
const text = JSON.stringify(list);
if (/RGAPI|puuid|EUW1_|[A-Z]{2,4}\d?_\d{6,}/i.test(text)) { console.error('Un identifiant a été trouvé dans les statistiques : rien n’est écrit.'); process.exit(1); }
fs.writeFileSync(out, `// Produit par installeur/partager.js : totaux par champion, rôle et rang. Aucune partie, aucun joueur.\nmodule.exports = ${text};\n`);
for (const s of list) console.log(`${Object.keys(s.tiers).join(' et ')} : ${s.matches} parties, patch ${s.patches.join(' et ')}`);
const missing = GROUPS.filter((g) => !list.some((s) => g.some((t) => s.tiers[t]))); if (missing.length) console.log(`Pas encore assez de parties : ${missing.map((g) => g.join(' et ')).join(', ')}`);
console.log(`${out} : ${Math.round(fs.statSync(out).size / 1024)} Ko`);
