// Données publiques des champions (CommunityDragon + taux de présence par rôle de Meraki), mises en cache par patch.
const fs = require('fs');
const path = require('path');

const CD = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/';
const RATES = 'https://cdn.merakianalytics.com/riot/lol/resources/latest/en-US/championrates.json';
const ROLES = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
const ROLE_FR = { TOP: 'Top', JUNGLE: 'Jungle', MIDDLE: 'Mid', BOTTOM: 'ADC', UTILITY: 'Support' };
// Repli quand un champion est trop récent pour avoir un taux de présence.
const CLASS_ROLES = { assassin: ['MIDDLE'], mage: ['MIDDLE'], marksman: ['BOTTOM'], support: ['UTILITY'], tank: ['TOP', 'UTILITY'], fighter: ['TOP'] };

async function getJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} sur ${url}`);
  return r.json();
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

async function download() {
  const [versions, summary, rates] = await Promise.all([
    getJson('https://ddragon.leagueoflegends.com/api/versions.json'),
    getJson(`${CD}fr_fr/v1/champion-summary.json`),
    getJson(RATES),
  ]);
  const list = summary.filter((c) => c.id > 0 && c.id < 3000);
  const champs = await pool(list, 12, async (c) => {
    const d = await getJson(`${CD}fr_fr/v1/champions/${c.id}.json`);
    const p = d.playstyleInfo || {};
    const roles = {};
    for (const r of ROLES) roles[r] = rates.data[c.id]?.[r]?.playRate || 0;
    if (!ROLES.some((r) => roles[r] > 0)) {
      for (const r of (CLASS_ROLES[c.roles[0]] || ['MIDDLE'])) roles[r] = 1;
    }
    const total = ROLES.reduce((s, r) => s + roles[r], 0);
    const share = {};
    for (const r of ROLES) share[r] = roles[r] / total;
    return {
      id: c.id, name: c.name, classes: c.roles, icon: `${CD}default/v1/champion-icons/${c.id}.png`,
      magic: d.tacticalInfo?.damageType === 'kMagic', ranged: d.tacticalInfo?.attackType === 'ranged', hard: d.tacticalInfo?.difficulty || 0,
      damage: p.damage || 1, tank: p.durability || 1, cc: p.crowdControl || 1, mobility: p.mobility || 1, utility: p.utility || 1,
      roles, share,
    };
  });
  return { version: versions[0], ratesPatch: rates.patch, champs };
}

async function load(dir) {
  const file = path.join(dir, 'champions.json');
  let cached = null;
  try { cached = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* premier lancement */ }
  let data = cached;
  try {
    const current = cached && (await getJson('https://ddragon.leagueoflegends.com/api/versions.json'))[0];
    if (!cached || current !== cached.version || cached.champs[0]?.hard === undefined) {
      data = await download();
      fs.writeFileSync(file, JSON.stringify(data));
    }
  } catch (e) {
    if (!cached) throw new Error(`Impossible de télécharger les données des champions : ${e.message}`);
  }
  data.byId = new Map(data.champs.map((c) => [c.id, c]));
  return data;
}

/**
 * Attribue au mieux un rôle distinct à chaque champion.
 * `bonus(i, role)` ajoute un indice (châtiment, position sur la carte...).
 */
function assignRoles(champs, bonus = () => 0) {
  // Hors de ses rôles habituels, un champion à distance va plutôt mid ou bot, un champion de mêlée plutôt top.
  const alt = (c, r) => ((c?.ranged ? r === 'BOTTOM' || r === 'MIDDLE' : r === 'TOP') ? 0.02 : 0)
    + (c?.ranged && r === 'BOTTOM' && c.classes?.includes('support') ? 0.01 : 0);
  const w = champs.map((c, i) => ROLES.map((r) => Math.log((c?.roles[r] || 0) + 0.02 + alt(c, r)) + bonus(i, r)));
  let best = null;
  const cur = [];
  (function go(i, used, score) {
    if (i === champs.length) { if (!best || score > best.score) best = { score, roles: cur.slice() }; return; }
    for (let r = 0; r < 5; r++) {
      if (used & (1 << r)) continue;
      cur[i] = ROLES[r];
      go(i + 1, used | (1 << r), score + w[i][r]);
    }
  }(0, 0, 0));
  return best ? best.roles : [];
}

module.exports = { load, assignRoles, pool, ROLES, ROLE_FR };
