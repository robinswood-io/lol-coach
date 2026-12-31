// Ordre des compétences : celui que Riot recommande, par champion et par rôle, lu dans les fichiers publics du jeu (CommunityDragon).
// Lu une fois par champion et par patch, quand un champion est choisi. Sans réponse, rien ne s'affiche : l'application n'invente pas d'ordre.
const fs = require('fs');
const path = require('path');

const CD = 'https://raw.communitydragon.org/latest/';
const ASSETS = `${CD}plugins/rcp-be-lol-game-data/global/default/`;
const FILE = 'competences.json';
const FORMAT = 1;
const KEYS = ['Q', 'W', 'E', 'R'];
const USUAL = [3, 0, 1, 2]; // priorité sous-entendue quand Riot n'en écrit pas : R, puis Q, W, E
const PLACE = { TOP: 'top', JUNGLE: 'jungle', MIDDLE: 'middle', BOTTOM: 'bottom', UTILITY: 'utility' };
const NONE = new Set([523]); // Aphelios n'améliore pas ses compétences comme les autres
const FOUR = new Set([77]); // Udyr : quatre compétences ordinaires, pas de sort ultime
const RETRY = 60000;

async function getJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(`HTTP ${r.status} sur ${url}`);
  return r.json();
}

/** Les ordres lisibles d'un fichier de champion : [{ map, pos, main, first, max }]. Un ordre incomplet ou incohérent est écarté. */
function read(bin) {
  const ok = (l) => Array.isArray(l) && l.every((x) => Number.isInteger(x) && x >= 0 && x <= 3);
  return Object.values(bin || {}).flatMap((v) => (Array.isArray(v?.RecSpellRankUpInfos) ? v.RecSpellRankUpInfos : [])).flatMap((e) => {
    const first = e?.mEarlyLevelOverrides; const max = e?.mDefaultPriority || USUAL;
    if (!Number.isInteger(e?.MapId) || !e.Position || !ok(first) || first.length < 3 || !ok(max) || new Set(max).size !== 4) return [];
    return [{ map: e.MapId, pos: String(e.Position).toLowerCase(), main: !!e.IsDefaultRecommendation, first, max }];
  });
}

/** Ordre à montrer pour ce rôle, avec les lettres du clavier (lib/clavier.js). from : autre rôle dont il vient, quand Riot n'a rien prévu pour celui-ci. */
function order(id, entry, role, map, letters = KEYS) {
  const l = (entry?.list || []).filter((x) => x.map === map); const pos = PLACE[role] || null;
  const x = l.find((y) => y.pos === pos) || l.find((y) => y.main) || l[0]; if (!x) return null;
  const four = FOUR.has(id); const key = (i) => ({ key: letters[i], ...entry.spells[i] });
  return { first: x.first.map((i) => letters[i]), max: x.max.filter((i) => four || i !== 3).map(key), ult: !four, from: pos && x.pos !== pos && PLACE[x.pos.toUpperCase()] ? x.pos.toUpperCase() : null };
}

/** Le carnet d'un patch. get attend la lecture ; peek répond tout de suite, null si elle est encore en cours. */
function create({ dir, version, json = getJson, now = Date.now, letters = () => KEYS }) {
  const file = path.join(dir, FILE); let champs = {}; const busy = new Map(); const failed = new Map();
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (j.format === FORMAT && j.version === version) champs = j.champs; } catch { /* premier champion de ce patch */ }
  async function fetchOne(id) {
    const c = await json(`${CD}plugins/rcp-be-lol-game-data/global/fr_fr/v1/champions/${id}.json`); const alias = String(c?.alias || '').toLowerCase(); if (!/^[a-z0-9]+$/.test(alias)) throw new Error('nom interne illisible');
    const list = read(await json(`${CD}game/data/characters/${alias}/${alias}.bin.json`)); if (!list.length) throw new Error('aucun ordre publié');
    const spells = KEYS.map((k) => { const s = (c.spells || []).find((x) => String(x.spellKey).toUpperCase() === k); return { name: s?.name || k, icon: s?.abilityIconPath ? ASSETS + String(s.abilityIconPath).replace(/^\/lol-game-data\/assets\//i, '').toLowerCase() : null }; });
    champs[id] = { list, spells };
    try { fs.writeFileSync(`${file}.tmp`, JSON.stringify({ format: FORMAT, version, champs })); fs.renameSync(`${file}.tmp`, file); } catch { /* relu au prochain lancement */ }
  }
  const load = (id) => {
    if (!busy.has(id)) busy.set(id, fetchOne(id).catch(() => { failed.set(id, now()); }).finally(() => busy.delete(id)));
    return busy.get(id);
  };
  const missing = (id) => !champs[id] && !(now() - failed.get(id) < RETRY);
  const peek = (id, role, map) => { if (!id || NONE.has(id)) return null; if (missing(id)) load(id); return champs[id] ? order(id, champs[id], role, map, letters()) : null; };
  return { version, peek, async get(id, role, map) { if (id && !NONE.has(id) && missing(id)) await load(id); return peek(id, role, map); } };
}

module.exports = { FILE, read, order, create };
