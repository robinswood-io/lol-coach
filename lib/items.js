// Objets du jeu (Data Dragon), mis en cache par patch.
const fs = require('fs');
const path = require('path');

const DD = 'https://ddragon.leagueoflegends.com';

const FORMAT = 4; // à augmenter quand les champs gardés changent

// Certains modes vendent le même objet sous un autre numéro (Cotte épineuse : 3075, ou 323075 en partie accélérée).
let same = new Map();
/** Numéro d'origine d'un objet, quel que soit le mode. */
const canon = (id) => same.get(Number(id)) || Number(id);

async function load(dir, version) {
  const file = path.join(dir, 'items.json');
  let cached = null;
  try { cached = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* premier lancement */ }
  let raw = cached;
  if (cached?.version !== version || cached.format !== FORMAT) {
    try {
      const r = await fetch(`${DD}/cdn/${version}/data/fr_FR/item.json`, { signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = (await r.json()).data;
      raw = {
        version, format: FORMAT,
        items: Object.entries(d).map(([id, i]) => ({
          id: Number(id), name: i.name, cost: i.gold.total, armor: i.tags.includes('Armor'), mr: i.tags.includes('SpellBlock'),
          boots: i.tags.includes('Boots'), done: i.gold.total >= 2200 && !i.into?.length,
          base: i.gold.base, from: (i.from || []).map(Number), hp: i.tags.includes('Health'), ap: i.tags.includes('SpellDamage'), ad: i.tags.includes('Damage') || i.tags.includes('CriticalStrike'), drain: i.tags.includes('LifeSteal') || i.tags.includes('SpellVamp'),
          maps: Object.keys(i.maps || {}).filter((m) => i.maps[m]).map(Number),
          shop: i.gold.purchasable && i.inStore !== false && !i.requiredChampion && !i.requiredAlly && Number(id) < 10000,
        })),
      };
      fs.writeFileSync(file, JSON.stringify(raw));
    } catch { raw = cached || { version, items: [] }; } // sans objets, le reste de l'analyse fonctionne
  }
  const names = new Map(raw.items.map((i) => [i.id, i.name]));
  same = new Map(raw.items.filter((i) => i.id >= 10000 && names.get(i.id % 10000) === i.name).map((i) => [i.id, i.id % 10000]));
  // Chaque carte a sa boutique : buy dit si l'objet s'achète sur celle-là.
  const shops = new Map(); const shop = (map) => new Map(raw.items.map((i) => [i.id, { ...i, buy: i.maps ? !!i.shop && i.maps.includes(map) : !!i.buy }]));
  /** variant : préfixe des numéros propres au mode, dont les prix et les recettes remplacent ceux d'origine. */
  const on = (map = 11, variant = 0) => {
    const key = `${map}:${variant}`; if (shops.has(key)) return shops.get(key);
    const byId = map === 11 && !variant ? base.byId : shop(map);
    if (variant) for (const i of raw.items) { const o = Math.floor(i.id / 10000) === variant && byId.get(canon(i.id)); if (o && o.id !== i.id) Object.assign(o, { cost: i.cost, base: i.base, from: i.from.map(canon) }); }
    shops.set(key, { ...base, byId }); return shops.get(key);
  };
  const base = { byId: shop(11), on, icon: (id) => `${DD}/cdn/${raw.version}/img/item/${id}.png`, map: `${DD}/cdn/${raw.version}/img/map/map11.png` };
  return base;
}

module.exports = { load, canon };
