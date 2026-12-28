// Bilan des conseils : ce que le bandeau a proposé pendant la partie, et ce que tu en as fait.
const board = require('./board');
const gank = require('./gank');
const clear = require('./clear');
const { fadeOff } = require('../public/fade');
const SMALL = 300; // en dessous (potions, balises), un achat ne dit rien du conseil suivi
const MIN = 4; // missions nécessaires avant d'en tirer une tendance

/** Garde l'achat conseillé quand il change. À appeler après chaque relevé. */
function note(rec, p) {
  if (!p) return;
  const l = rec.tips ||= []; const last = l.at(-1);
  if (!last || last[1] !== p.targetId || last[2] !== p.itemId) l.push([rec.now.t, p.targetId, p.itemId]);
}

/** Garde les champions nommés par le bandeau quand ils changent, pour mesurer ensuite si ces conseils étaient justes. */
function seen(rec, ctx) {
  const off = fadeOff(ctx.level); const b = board.read(rec, ctx.role); const names = (x) => (x?.who || []).map((p) => p.name).join('+');
  const way = off.has('clear') || rec.now.dead ? null : clear.current(ctx);
  const g = way || off.has('gank') ? null : gank.pick(ctx)[0];
  const now = [g?.target.name || '', way || g || off.has('help') ? '' : names(b?.help), way || off.has('avoid') ? '' : names(b?.avoid), way ? way.camps.map((x) => x.id).join('>') + '>' + way.lane : ''];
  const l = rec.shown ||= []; const last = l.at(-1);
  if (!last || now.some((x, i) => x !== last[i + 1])) l.push([rec.now.t, ...now]);
}

/** Tous les composants d'un objet, lui compris. */
function family(id, byId, out = new Set()) {
  if (out.has(id)) return out;
  out.add(id); for (const k of byId.get(id)?.from || []) family(k, byId, out);
  return out;
}

/** Résumé enregistré avec la partie, ou null si le bandeau n'a rien proposé. */
function build(rec, shops, items) {
  const missions = (rec.mission?.done || []).map(({ id, title, ok, t }) => ({ id, title, ok, t }));
  const buys = [];
  for (const s of shops) {
    const ids = s.ids.filter((i) => (items.byId.get(i)?.cost || 0) >= SMALL && !(i >= 1101 && i <= 1107) && i !== 2422); // ni compagnon de jungle, ni bottes offertes par la rune
    if (!ids.length) continue;
    const tip = (rec.tips || []).filter((x) => x[0] < s.t).at(-1); if (!tip) continue;
    const fam = family(tip[1], items.byId); buys.push({ t: s.t, target: tip[1], item: tip[2], ids, ok: ids.some((i) => fam.has(i)) });
  }
  return missions.length || buys.length ? { missions, buys } : null;
}

/** Réussite par type de mission sur les dernières parties : { id: { ok, n, rate } }. rate reste null sans assez de recul. */
function stats(games, max = 10) {
  const out = {};
  for (const g of games.filter((x) => x.live?.review?.missions.length).slice(0, max)) for (const m of g.live.review.missions) { const s = out[m.id] ||= { ok: 0, n: 0, rate: null }; s.n++; if (m.ok) s.ok++; }
  for (const s of Object.values(out)) if (s.n >= MIN) s.rate = s.ok / s.n;
  return out;
}

module.exports = { seen, note, build, stats, family };
