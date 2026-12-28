// Prochain achat conseillé : objet visé selon le champion, tes habitudes et le tableau des scores, puis le composant
// que ton or permet. Les listes de départ et les poids sont des choix de l'application, pas des taux de victoire.
// Les objets des autres joueurs viennent du jeu (les mêmes qu'avec Tab), sans capture d'écran.
const { hits } = require('./board');
const fr = (x) => Math.round(x).toLocaleString('fr-FR');

// Objets habituels par type de champion, du plus prioritaire au plus situationnel.
const POOL = {
  apAssassin: [3100, 4645, 3157, 3115, 3089, 3135, 3102, 3152, 3165],
  mage: [6655, 6653, 4645, 3157, 3089, 3135, 3102, 3116, 3165],
  apFighter: [4633, 6653, 3115, 3157, 4629, 3089, 3135, 3102, 3165],
  adAssassin: [3142, 6697, 6698, 3814, 6694, 3156, 3026, 6333, 6609],
  fighter: [3078, 3071, 3053, 6333, 3161, 6610, 3156, 3026, 6609, 3075, 2504],
  crit: [3153, 3031, 6673, 3036, 3026, 3156, 3072, 3033],
  bruiser: [3078, 3742, 3053, 6665, 4401, 3075, 2504, 3143, 3065],
  tank: [3084, 3068, 6665, 4401, 2504, 3075, 3143, 3065, 3110, 6664],
  adc: [6672, 3031, 3046, 3036, 3072, 6673, 3026, 3139, 3033],
  guard: [3190, 3109, 3050, 3110, 3075, 2504, 6665],
  enchanter: [6617, 3504, 6616, 3107, 3190, 3222, 3165],
};
const BOOTS = { apAssassin: 3020, mage: 3020, apFighter: 3020, adAssassin: 3158, fighter: 3047, crit: 3006, bruiser: 3047, tank: 3047, adc: 3006, guard: 3158, enchanter: 3158 };
const FLEX_BOOTS = new Set(['fighter', 'bruiser', 'tank', 'guard']); // échangent volontiers leurs bottes contre de la résistance
const CRIT = new Set([157, 777, 23]); // Yasuo, Yone, Tryndamere : corps à corps critiques
// Un seul objet par groupe : effets qui ne se cumulent pas ou font double emploi.
const GROUPS = [[3100, 3078, 6662, 2510], [3135, 3137], [3033, 3036, 6694], [3053, 3156, 6673], [3074, 3748, 6698], [3102, 3814]];
const ANTIHEAL = new Set([3916, 3123, 3076, 3011, 3033, 3075, 3165, 6609]);
const PEN = new Set([3135, 3137, 3036, 3033, 6694, 3071]);
const SNOWBALL = new Set([3089, 4645, 3142, 6697, 3084]);
const PROTECT = new Set([3109, 3190, 3107, 3504, 3222, 6616]);
const AURAS = new Set([3190, 3050, 3107, 3110, 6664]); // inutiles en double dans une équipe
// Champions dont les soins pèsent vraiment dans un combat.
const HEALERS = new Set([266, 8, 16, 350, 36, 517, 19, 50, 267, 37, 9, 233, 420, 57, 48, 114, 2, 902, 154]);

function archetype(c, role) {
  const [a, b] = c.classes; const has = (x) => a === x || b === x;
  if (CRIT.has(c.id)) return 'crit';
  if (role === 'UTILITY' && (has('tank') || (a === 'support' && c.tank >= 2))) return 'guard';
  if (a === 'support') return role === 'UTILITY' ? 'enchanter' : c.magic ? 'mage' : 'adc';
  if (a === 'tank') return 'tank';
  if (a === 'marksman' && !c.magic) return 'adc';
  if (c.magic) return a === 'assassin' || (a === 'fighter' && b === 'assassin') ? 'apAssassin' : a === 'fighter' ? (b === 'tank' ? 'bruiser' : 'apFighter') : 'mage';
  if (a === 'assassin') return 'adAssassin';
  return b === 'tank' ? 'bruiser' : 'fighter';
}

/** Tes objets habituels sur ce champion : Map id -> nombre de parties. */
function habits(games, championId, byId) {
  const n = new Map();
  for (const g of games) if (g.championId === championId) for (const i of new Set(g.build?.items || [])) { const it = byId.get(i); if (it?.done || (it?.boots && it.cost >= 900)) n.set(i, (n.get(i) || 0) + 1); }
  return n;
}

const FREE_BOOTS = 2422; // Chaussures légèrement magiques (rune) : remplacent les Bottes dans les recettes

/** Coût restant d'un objet avec l'inventaire, et composants encore à acheter. */
function remaining(id, have, byId) {
  const inv = { ...have }; const parts = [];
  if (inv[FREE_BOOTS]) inv[1001] = (inv[1001] || 0) + 1;
  const need = (x, top) => {
    if (!top && inv[x] > 0) { inv[x]--; return 0; }
    const it = byId.get(x); if (!it) return Infinity;
    const kids = (it.from || []).map((k) => need(k, false));
    const cost = it.from?.length ? it.base + kids.reduce((s, v) => s + v, 0) : it.cost;
    if (!top) parts.push({ id: x, cost });
    return cost;
  };
  return { cost: need(id, true), parts };
}

/** Part déjà payée d'un objet, de 0 à 1. */
const progress = (id, have, byId) => 1 - remaining(id, have, byId).cost / byId.get(id).cost;

const force = (p) => p.k + 0.4 * p.a - p.d;
const kda = (p) => `${p.k}/${p.d}/${p.a}`;

const mixes = new WeakMap();
/** Part magique des dégâts de chaque champion, apprise sur les 10 joueurs de tes parties. Le type officiel compte pour une partie. */
function mixOf(games, champs) {
  if (mixes.has(games)) return mixes.get(games);
  const s = new Map(); for (const g of games) for (const p of g.draft?.players || []) { const all = p.phys + p.magic; if (all < 3000) continue; const x = s.get(p.c) || [0, 0]; x[0] += p.magic / all; x[1]++; s.set(p.c, x); }
  const out = new Map(champs.map((c) => { const [v, n] = s.get(c.id) || [0, 0]; return [c.id, n ? (v + (c.magic ? 0.9 : 0.1)) / (n + 1) : c.magic ? 1 : 0]; }));
  mixes.set(games, out); return out;
}

/** Ce que le tableau des scores implique pour les achats. */
function situation(board, champOf, byId, mix) {
  const full = (p) => {
    const its = (p.items || []).map((i) => byId.get(i)).filter((i) => i && i.cost >= 350); const sum = (k) => its.reduce((s, i) => s + (i[k] ? i.cost : 0), 0);
    const c = champOf(p.name); const ap = sum('ap'); const ad = sum('ad');
    return { ...p, c, its, worth: its.reduce((s, i) => s + i.cost, 0), magic: c ? (2500 * (mix?.get(c.id) ?? (c.magic ? 1 : 0)) + ap) / (2500 + ap + ad) : 0 };
  };
  const foes = (board?.foes || []).map(full).filter((p) => p.c);
  if (!foes.length) return null;
  // Poids d'un adversaire : ses dégâts, son score et l'or investi dans ses objets par rapport aux autres.
  const mean = foes.reduce((s, p) => s + p.worth, 0) / foes.length;
  const w = (p) => p.c.damage * (1 + 0.15 * Math.max(0, force(p))) * (1 + 0.15 * Math.min(5, hits(board, p.name))) * (mean > 0 ? 0.6 + 0.4 * Math.min(2, p.worth / mean) : 1);
  const all = foes.reduce((s, p) => s + w(p), 0); const magic = foes.reduce((s, p) => s + w(p) * p.magic, 0) / all;
  // Un champion aux dégâts mixtes peut être le plus dangereux des deux côtés, à hauteur de sa part.
  const top = (part) => foes.filter((p) => part(p) >= 0.35).sort((x, y) => w(y) * part(y) - w(x) * part(x))[0];
  const mates = (board.mates || []).map(full).filter((p) => p.c);
  const resist = (k) => foes.filter((p) => p.its.some((i) => i[k] && i.cost >= 800));
  const sum = (l) => l.reduce((s, p) => s + p.k, 0);
  return {
    magic, phys: 1 - magic, topMagic: top((p) => p.magic), topPhys: top((p) => 1 - p.magic),
    armored: resist('armor'), warded: resist('mr'), auras: new Set(mates.flatMap((p) => p.items || []).filter((i) => AURAS.has(i))),
    cut: mates.some((p) => (p.items || []).some((i) => ANTIHEAL.has(i))),
    tanks: foes.filter((p) => p.c.tank >= 3), healers: foes.filter((p) => HEALERS.has(p.c.id) || p.its.some((i) => i.drain && i.cost >= 2500)), cc: foes.reduce((s, p) => s + p.c.cc, 0),
    lead: sum(mates) + (board.myKills || 0) - sum(foes), front: mates.some((p) => p.c.tank >= 3),
    carry: mates.length ? [...mates].sort((x, y) => force(y) - force(x))[0] : null,
  };
}

/** Objets visés, du meilleur au moins bon : [{ id, score, why }]. */
function rank({ champ, role, have, byId, sit, habit, t, plan }) {
  const type = archetype(champ, role); const owned = new Set(Object.keys(have).map(Number).filter((i) => have[i] > 0));
  const done = [...owned].filter((i) => byId.get(i)?.done).length;
  const pool = POOL[type].map((id, i) => [id, 5 - 0.45 * i]);
  // Un objet que tu achètes souvent sur ce champion entre dans la liste même s'il est atypique.
  for (const [id, n] of habit) if (n >= 2 && byId.get(id)?.done && !pool.some((x) => x[0] === id)) pool.push([id, 3]);
  // Un objet que tu as déjà bien entamé reste visé, même s'il est hors liste. Jamais un objet de soutien pour un autre rôle.
  const helper = type === 'guard' || type === 'enchanter';
  for (const it of byId.values()) {
    if (!it.done || !it.buy || (!helper && (PROTECT.has(it.id) || AURAS.has(it.id))) || pool.some((x) => x[0] === it.id) || !(champ.magic ? it.ap : it.ad || it.armor || it.mr)) continue;
    if (it.from.some((k) => owned.has(k)) && progress(it.id, have, byId) >= 0.45) pool.push([it.id, 2.5]);
  }
  const blocked = new Set(GROUPS.filter((g) => g.some((i) => owned.has(i))).flat());
  // Les premiers objets dépendent surtout du champion, et un tireur a besoin de ses dégâts avant de se protéger.
  const early = type === 'adc' || type === 'crit' ? (done < 2 ? 0.3 : 0.9) : done === 0 ? 0.45 : 1;
  const tanky = ['tank', 'bruiser', 'fighter', 'guard'].includes(type); const support = type === 'enchanter' || type === 'guard';
  const hasCut = [...owned].some((i) => ANTIHEAL.has(i));
  const list = pool.filter(([id]) => byId.get(id)?.buy && !owned.has(id) && !blocked.has(id)).map(([id, base]) => {
    const it = byId.get(id); const f = []; const add = (v, why, cause, icon) => { if (v) f.push([v, why, cause, icon]); };
    const n = habit.get(id) || 0; if (n) add(Math.min(1.5, 0.4 * n), n > 1 ? `tu l’achètes souvent sur ${champ.name}` : '');
    if (sit) {
      // Une résistance vaut d'autant plus que les dégâts de ce type dominent et que leur auteur est en avance.
      const res = (share, p, part) => (p ? early * (8 * (share - 0.5) + 0.12 * part * Math.min(12, Math.max(0, force(p)))) : -1.5);
      const who = (p, kind) => (p && force(p) >= 3 ? `${p.name} (${kda(p)}) fait des dégâts ${kind}` : `l’équipe adverse fait surtout des dégâts ${kind}`);
      if (it.armor && !it.mr) add(res(sit.phys, sit.topPhys, 1 - sit.topPhys?.magic), who(sit.topPhys, 'physiques'), sit.topPhys && [sit.topPhys.name], 'shield');
      if (it.mr && !it.armor) add(res(sit.magic, sit.topMagic, sit.topMagic?.magic), who(sit.topMagic, 'magiques'), sit.topMagic && [sit.topMagic.name], 'shield');
      if (ANTIHEAL.has(id)) add(!hasCut && sit.healers.length && t > 480 ? early * (sit.healers.length > 1 || sit.healers.some((p) => p.k >= 4) ? 2.6 : 1.4) * (sit.cut ? 0.5 : 1) : -0.8, sit.healers[0] && `réduit les soins de ${sit.healers[0].name}`, sit.healers.map((p) => p.name), 'cut');
      if (PEN.has(id)) {
        // Pénétration : seulement contre la résistance que tes dégâts rencontrent, achetée ou naturelle.
        const kind = it.ap ? 'warded' : 'armored'; const who2 = [...new Set([...sit[kind], ...sit.tanks])];
        const v = 0.7 * sit[kind].length + 0.5 * sit.tanks.length;
        add(done < 2 ? Math.min(0.6, v - 1.4) : v, who2.length ? `${sit[kind].length ? `${sit[kind].map((p) => p.name).slice(0, 3).join(', ')} ${sit[kind].length > 1 ? 'ont' : 'a'} acheté de ${it.ap ? 'la résistance magique' : 'l’armure'}` : `traverse les résistances de ${who2.map((p) => p.name).slice(0, 2).join(' et ')}`}` : '', who2.map((p) => p.name), 'shield');
      }
      if (sit.auras.has(id)) add(-3, ''); // un allié l'a déjà
      if (SNOWBALL.has(id)) add(sit.lead >= 5 ? 0.8 : sit.lead <= -8 ? -0.6 : 0, 'ton équipe est en avance, profite-en');
      if ((it.armor || it.mr || it.hp) && sit.lead <= -8) add(0.7, 'ton équipe est en retard, survivre compte plus');
      if (it.hp && tanky && !sit.front) add(0.7, 'aucun allié ne peut encaisser à ta place');
      if (PROTECT.has(id) && support && sit.carry && force(sit.carry) >= 3) add(0.9, `aide ${sit.carry.name} (${kda(sit.carry)}), ton allié le plus fort`);
    }
    const built = progress(id, have, byId); add(2 * built + (built >= 0.45 ? 1 : 0), ''); // composants déjà achetés
    if (plan === id) add(0.5, ''); // évite de changer d'avis à chaque relevé
    const main = f.filter((x) => x[0] >= 0.5 && x[1]).sort((x, y) => y[0] - x[0])[0]; const why = main?.[1];
    return { id, cause: main?.[2] || null, causeIcon: main?.[3], score: base + f.reduce((s, x) => s + x[0], 0), why: why || `un classique pour ${champ.name}` };
  }).sort((x, y) => y.score - x.score);
  return { list, type, done };
}

function bootsFor({ champ, type, sit, habit, byId }) {
  const usual = [...habit].filter(([i, n]) => byId.get(i)?.boots && n >= 2).sort((a, b) => b[1] - a[1])[0];
  if (sit && FLEX_BOOTS.has(type)) {
    if (sit.phys >= 0.65) return { id: 3047, why: 'l’équipe adverse fait surtout des dégâts physiques' };
    if (sit.magic >= 0.65) return { id: 3111, why: 'l’équipe adverse fait surtout des dégâts magiques' };
  }
  if (usual) return { id: usual[0], why: `tu les achètes souvent sur ${champ.name}` };
  return { id: BOOTS[type], why: `un classique pour ${champ.name}` };
}

/**
 * Conseil d'achat, ou null. rec : relevés de la partie (rec.plan mémorise l'objet visé).
 * Renvoie { target, item, cost, ready, missing, why, alt }.
 */
function next({ rec, champs, items, games = [], role }) {
  const n = rec?.now; const b = rec?.board; const byId = items?.byId;
  if (!n || !b?.me || n.t < 90 || !byId?.size) return null;
  const champOf = (name) => champs.find((c) => c.name === name); const champ = champOf(b.me); if (!champ) return null;
  const have = rec.have || {}; const habit = habits(games, champ.id, byId); const sit = situation(b, champOf, byId, mixOf(games, champs)); role = b.role || role || (champ.classes[0] === 'support' ? 'UTILITY' : null); // sans lanes (ARAM), un support garde ses objets
  const { list, type, done } = rank({ champ, role, have, byId, sit, habit, t: n.t, plan: rec.plan });
  const booted = Object.keys(have).some((i) => byId.get(Number(i))?.boots && byId.get(Number(i)).cost >= 900);
  let pick = list[0]; const alt = list[1];
  if (!booted && champ.id !== 69 && (done >= 1 || n.t > 600) && !(pick && n.t < 1200 && progress(pick.id, have, byId) >= 0.35)) { const x = bootsFor({ champ, type, sit, habit, byId }); if (byId.get(x.id)?.buy) pick = x; }
  if (!pick || done + (booted ? 1 : 0) >= 6) return null;
  if (!byId.get(pick.id).boots) rec.plan = pick.id;
  const r = remaining(pick.id, have, byId); const name = (i) => byId.get(i).name;
  const altId = alt && alt.id !== pick.id && !byId.get(pick.id).boots ? alt.id : null;
  const out = { target: name(pick.id), targetId: pick.id, altId, cause: pick.cause, causeIcon: pick.causeIcon, why: pick.why, alt: altId ? name(altId) : null };
  if (r.cost <= n.gold) return { ...out, item: out.target, itemId: pick.id, cost: r.cost, ready: true };
  const parts = r.parts.filter((p) => p.cost > 0 && byId.get(p.id)?.buy).sort((x, y) => y.cost - x.cost);
  const now = parts.find((p) => p.cost <= n.gold);
  if (now) return { ...out, item: name(now.id), itemId: now.id, cost: now.cost, ready: true };
  const low = parts.at(-1) || { id: pick.id, cost: r.cost };
  return { ...out, item: name(low.id), itemId: low.id, cost: low.cost, ready: false, missing: low.cost - n.gold };
}

/** Lignes pour le bandeau. full : ajoute la raison et l'alternative (mort, ou assez d'or pour rentrer). */
function lines(p, full) {
  if (!p) return [];
  const goal = p.item === p.target ? '' : `, vers ${p.target}`;
  const out = [{ text: p.ready ? `Achat : ${p.item} (${fr(p.cost)} or)${goal}` : `Prochain achat : ${p.item}, encore ${fr(p.missing)} or${goal}`, c: p.ready && full ? 'warn' : 'mute' }];
  if (full) out.push({ text: `Pourquoi : ${p.why}${p.alt ? `. Autre option : ${p.alt}` : ''}`, c: 'mute' });
  return out;
}

module.exports = { mixOf, next, lines, archetype, remaining, habits, POOL, BOOTS };
