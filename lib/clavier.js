// Lettres des compétences selon le clavier : A, Z, E, R en AZERTY, sinon Q, W, E, R (QWERTY et QWERTZ).
// League nomme les touches par leur place sur un clavier américain ([q], [w]…), même sur un clavier français :
// c'est donc la disposition de Windows qui dit quelle lettre est imprimée. Un choix manuel passe devant.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const FILE = 'clavier.json'; // { mode } : absent tant que rien n'a été choisi
const LETTERS = { qwerty: ['Q', 'W', 'E', 'R'], azerty: ['A', 'Z', 'E', 'R'] };
const MODES = ['auto', 'azerty', 'qwerty'];
// Dispositions AZERTY de Windows : France (2), Belgique (3), Wolof, tamazight du Maroc.
const AZERTY = new Set(['0000040c', '0001040c', '0000080c', '0001080c', '00000813', '00000488', '0000085f']);

/** Lit une clé du registre avec l'outil de Windows. Texte vide si elle manque. */
const query = (key) => new Promise((ok) => {
  if (process.platform !== 'win32') return ok('');
  execFile('reg', ['query', key], { windowsHide: true, timeout: 5000 }, (e, out) => ok(e ? '' : String(out)));
});
const value = (text, name) => new RegExp(`^\\s+${name}\\s+REG_SZ\\s+(\\S+)`, 'im').exec(text)?.[1].toLowerCase() || null;

/** Disposition par défaut : celle imposée dans les réglages, sinon la première de la liste. */
async function detect(read = query) {
  const [forced, list, subs] = await Promise.all(['HKCU\\Control Panel\\International\\User Profile', 'HKCU\\Keyboard Layout\\Preload', 'HKCU\\Keyboard Layout\\Substitutes'].map(read));
  const own = /^[0-9a-f]{4}:([0-9a-f]{8})$/.exec(value(forced, 'InputMethodOverride') || '')?.[1]; const first = value(list, '1');
  const id = own || (first && (value(subs, first) || first)); // une variante est notée à part, sous un numéro provisoire
  return id ? (AZERTY.has(id) ? 'azerty' : 'qwerty') : null;
}

function create({ dir, read, changed = () => {} }) {
  const file = path.join(dir, FILE); let mode = 'auto'; let found = null;
  try { const m = JSON.parse(fs.readFileSync(file, 'utf8')).mode; if (MODES.includes(m)) mode = m; } catch { /* jamais choisi */ }
  const layout = () => (mode === 'auto' ? found || 'qwerty' : mode);
  const refresh = async () => { const x = await detect(read).catch(() => null); if (x !== found) { found = x; changed(); } };
  return {
    refresh, letters: () => LETTERS[layout()], view: () => ({ mode, found, letters: LETTERS[layout()] }),
    async set(m) { if (!MODES.includes(m)) return false; mode = m; fs.writeFileSync(file, JSON.stringify({ mode })); changed(); if (m === 'auto') await refresh(); return true; },
  };
}

module.exports = { FILE, LETTERS, detect, create };
