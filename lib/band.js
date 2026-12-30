// Mise en forme du bandeau : icônes, portraits et couleurs, presque sans texte. Dessiné par bandeau.ps1.
// Deux rangées au plus. Une rangée = { groups: [{ cells, bar?: { v: 0..1, c } }] }, les groupes étant séparés par un trait.
// Une cellule = { g: icône (tracé), c, s } | { i: image, ring: couleur, s, dim } | { t: texte, c, s }
const GLYPH = require('../public/glyphs');
const missions = require('./missions');
const overlay = require('./overlay');
const board = require('./board');
const buy = require('./buy');
const gank = require('./gank');
const clear = require('./clear');
const phrase = require('./phrase');
const { rich } = require('./roles');
const { MODES } = require('./modes');
const { fadeOff } = require('../public/fade');

const C = { ink: '#F2EEF8', mute: '#A9A2BA', ok: '#7FB2F0', bad: '#F58D7A', warn: '#F2B84B', survie: '#EE86AB', eco: '#E6B04A', combat: '#B1A9F4', vision: '#56CBCB', red: '#EE6A52', blue: '#5E9BF5' };
const EARLY = 14 * 60;
const SKILLS = 210; // ordre des compétences affiché jusqu’à 3:30
const MISSION = { spend: ['purse', 'eco', 'Dépense'], control: ['ward', 'vision', '1 balise'], survive: ['skull', 'survie', 'Survie'], farm: ['coin', 'eco', ''], pace: ['coin', 'eco', ''], kp: ['target', 'combat', '1 élimination'], vision: ['eye', 'vision', 'Vision'] };

/** Fragment SVG (path et circle) -> tracé unique, nombres séparés pour l'analyseur de WPF. */
function toPath(svg) {
  const out = [];
  for (const m of svg.matchAll(/<path d="([^"]+)"|<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/g)) {
    if (m[1]) out.push(m[1].match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)/g).join(' '));
    else { const [x, y, r] = m.slice(2).map(Number); out.push(`M ${x - r} ${y} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0`); }
  }
  return out.join(' ');
}
const PATHS = Object.fromEntries(Object.entries(GLYPH).map(([k, v]) => [k, toPath(v)]));

const g = (name, c = 'ink', s = 20) => ({ g: PATHS[name], c: C[c], s });
const t = (text, c = 'ink', s = 15) => ({ t: String(text), c: C[c], s });
const img = (i, s = 28, dim = false) => ({ i, s, dim });
const face = (i, c, s = 28) => ({ i, ring: C[c], s });
const n0 = (x) => Math.round(x).toLocaleString('fr-FR');

/** Rangées du bandeau : en haut ce qui compte maintenant, en bas l'achat et les joueurs concernés. ctx : voir overlay.rows, avec champs et items.
 * ctx.level : palier d'allègement selon le rang (public/fade.js). */
function cells(ctx) {
  const { goal, rec, mode = MODES.SR } = ctx; const n = rec?.now;
  if (!n) return goal ? [{ groups: [{ cells: [g('flag', 'warn'), t(goal.title)] }] }] : [];
  const off = fadeOff(ctx.level); const clock = overlay.clockOf(rec); const b = board.read(rec, ctx.role);
  const m = off.has('mission') ? null : missions.view(ctx, clock); const a = off.has('alert') ? null : overlay.advice(ctx);
  const icon = (name) => ctx.champs?.find((c) => c.name === name)?.icon; const it = (id) => ctx.items.icon(id);
  const portrait = (p, c, s = 26) => (icon(p.name) ? face(icon(p.name), c, s) : t(p.name, c, 13));
  const top = []; const low = []; const add = (row, list, bar) => { if (list.length) row.push(bar ? { cells: list, bar } : { cells: list }); };

  const p = ctx.items && !off.has('buy') ? buy.next({ rec, champs: ctx.champs, items: ctx.items, games: ctx.games, role: ctx.role }) : null; const rch = mode.spend && n.gold >= rich(ctx.role); const full = n.dead || rch;
  const way = off.has('clear') || n.dead ? null : clear.current(ctx); const ganks = way || !ctx.champs || off.has('gank') ? [] : gank.pick(ctx);

  // En haut : phrase clé, puis mission (ou son résultat), puis objectif suivi.
  if (!off.has('mission')) { const k = phrase.pick(ctx, { b, off, way, gank: ganks[0], advice: a, rich: rch }); add(top, [g(k.g, k.c, 20), t(k.text, k.c, 17), ...(b?.now && !off.has('alert') ? [t(`${b.now.edge > 0 ? '+' : '−'}${Math.abs(b.now.edge)}`, b.now.c, 14)] : [])]); }
  const flash = m?.flash ? [g(m.flash.ok ? 'check' : 'cross', m.flash.ok ? 'ok' : 'bad', 17), g(...MISSION[m.flash.id].slice(0, 2), 15)] : null;
  if (m?.id) {
    const [gl, c, word] = MISSION[m.id]; const nx = MISSION[m.nextId];
    add(top, [g(gl, c, 24), t(m.label || m.count || word, 'ink', 17), t(overlay.mmss(m.left), m.paused ? 'mute' : m.left <= 30 ? 'bad' : 'warn', 17), ...(flash || [g('next', 'mute', 11), g(nx[0], nx[1], 15)])], { v: m.left / m.sec, c: m.paused ? C.mute : C[c] });
  }
  if (!m?.id && flash) add(top, flash);
  if (goal?.id === 'earlyDeaths' && clock < EARLY) { const q = overlay.progress(goal, rec); add(top, [g('flag', 'mute', 15), g('skull', q.c, 16), t(`${n.deaths}/${goal.target}`, q.c, 14), t(overlay.mmss(EARLY - clock), 'mute', 13)]); }
  else if (goal?.id === 'earlyDeaths' && rec.d14 != null && clock < EARLY + 30) { const ok = rec.d14 <= goal.target; add(top, [g('flag', ok ? 'ok' : 'bad', 15), g('skull', ok ? 'ok' : 'bad', 16), g(ok ? 'check' : 'cross', ok ? 'ok' : 'bad', 16)]); }

  // Tout en haut du classement, il ne reste que l'objectif : son avancement s'affiche quel qu'il soit.
  if (off.has('mission') && goal && goal.id !== 'earlyDeaths') { const q = overlay.progress(goal, rec); add(top, [g('flag', q?.c || 'mute', 17), t(goal.title), ...(q?.text ? [t(q.text, q.c, 14)] : [])]); }

  // Tout début de partie : ordre des compétences de Riot, connu avant la partie.
  const kit = ctx.skills && !off.has('clear') && !n.dead && clock < SKILLS ? [g('up', 'vision', 15), t(ctx.skills.first.join(' '), 'ink', 14), g('next', 'mute', 10), t(ctx.skills.max.map((x) => x.key).join(' > '), 'mute', 14)] : [];

  // Premier clear : l'ordre des camps, puis celui des compétences.
  if (way) {
    add(low, way.camps.flatMap((x, i) => [...(i ? [g('next', 'mute', 10)] : []), t(x.name, C[x.id] ? x.id : 'ink', 14)]));
    add(low, [g('gank', 'combat', 17), t(way.lane, 'combat', 14)]); add(low, kit);
    return [top, low].filter((x) => x.length).map((groups) => ({ groups }));
  }

  // En bas : achat, gank ou allié à aider, adversaire à éviter.
  if (p) {
    const l = [img(it(p.itemId), 28, !p.ready)];
    if (p.itemId !== p.targetId) l.push(g('next', 'mute', 11), img(it(p.targetId), 28, !p.ready));
    l.push(t(p.ready ? n0(p.cost) : `−${n0(p.missing)}`, p.ready && full ? 'warn' : 'mute'), g('coin', p.ready ? 'warn' : 'mute', 14));
    if (full && p.cause?.length) l.push(g(p.causeIcon, 'bad', 14), portrait({ name: p.cause[0] }, 'bad', 22));
    else if (full && p.altId) l.push(t('ou', 'mute', 13), img(it(p.altId), 22, true));
    add(low, l);
  }
  if (ganks.length) add(low, [g('gank', 'combat', 19), ...ganks.flatMap((x) => [portrait(x.target, 'combat'), t(x.lane, 'combat', 14)])]);
  const who = (x, c) => (x?.who ? [...x.who.map((q) => portrait(q, c)), ...(x.who.length === 1 ? [t(board.kda(x.who[0]), c, 14)] : [])] : []);
  const help = who(b?.help, 'ok'); const avoid = off.has('avoid') ? [] : who(b?.avoid, 'bad');
  if (!ganks.length && !off.has('help')) { if (help.length) add(low, [g(b.help.stay ? 'crowd' : 'help', 'ok', 17), ...help]); }
  if (avoid.length) add(low, [g('alert', 'bad', 17), ...avoid]);
  add(low, kit);
  return [top, low].filter((x) => x.length).map((groups) => ({ groups }));
}

module.exports = { cells, PATHS };
