// Statistiques mondiales : parties classées agrégées par patch, lues dans data/stats.json (produit par collecte/collecte.js).
// Sans ce fichier, l'application fonctionne comme avant. Un petit échantillon est ramené vers la valeur attendue :
// 3 victoires sur 4 ne doivent jamais passer devant 5 200 sur 10 000.
const fs = require('fs');
const path = require('path');
const style = require('./style');

const FORMAT = 1;
const FILE = 'stats.json';
const ROLES = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
const MIN = { matches: 500, champ: 50, duel: 30, rune: 50, spells: 50, roles: 100, norm: 200 }; // en dessous, le chiffre n'est pas montré
const COMMON = 0.15; // part des parties à partir de laquelle une paire de sorts est un choix courant
const PRIOR = [150, 5000]; // bornes du nombre de parties fictives à la valeur attendue (voir prior)
// Repères de jeu, dans l'ordre où ils sont enregistrés. Les parties de moins de 15 min ne comptent pas : tout y est atypique.
const METRICS = ['deaths30', 'csMin', 'goldMin', 'visionMin', 'dmgMin', 'kp'];
const SHORT = 900; const NORM_PRIOR = 20; // parties fictives à la moyenne du rôle, pour un champion peu vu
const MAX_AGE = 2; // patchs de retard acceptés
const LAST = 24; // patchs par saison, pour comparer deux saisons

const patchOf = (v) => { const m = /^(\d+)\.(\d+)/.exec(String(v || '')); return m ? `${m[1]}.${m[2]}` : null; };
/** Nombre de patchs entre a et b : positif si a est plus ancien. NaN si l'un des deux est illisible. */
function age(a, b) {
  const [x, y] = [a, b].map((v) => (patchOf(v) || '').split('.').map(Number)); if (x.length < 2 || y.length < 2) return NaN;
  if (x[0] === y[0]) return y[1] - x[1];
  return x[0] < y[0] ? (y[0] - x[0] - 1) * LAST + Math.max(0, LAST - x[1]) + y[1] : -age(b, a);
}

/** Ajoute une partie aux repères : par rôle, et par champion à ce rôle ; défaites puis victoires ; [parties, somme de chaque mesure]. */
function addNorms(norms, g) {
  if (!(g.d >= SHORT) || g.p.some((x) => x.length < 15)) return;
  const min = g.d / 60; const kills = [0, 0]; for (const x of g.p) kills[x[2]] += x[8];
  for (const [c, r, team, win, , , , , k, d, a, cs, gold, vision, dmg] of g.p) {
    const v = [(30 * d) / min, cs / min, gold / min, vision / min, dmg / min, kills[team] ? (100 * (k + a)) / kills[team] : 0];
    for (const o of [norms.roles, (norms.champs[c] ||= {})]) { const cell = ((o[ROLES[r]] ||= [null, null])[win] ||= [0, ...v.map(() => 0)]); cell[0]++; v.forEach((x, i) => { cell[i + 1] += x; }); }
  }
}

/** Partie réduite : { i, v: patch, b: rang, d: durée, x: bans, p: [[champion, rôle, équipe, victoire, rune principale, ...]] }. */
function aggregate(list, { patch, now = Date.now() }) {
  const out = { format: FORMAT, patch, patches: [], made: new Date(now).toISOString(), matches: 0, tiers: {}, champs: {}, duels: {}, bans: {}, norms: { roles: {}, champs: {} } };
  const patches = new Set(); const styles = {};
  for (const g of list) {
    addNorms(out.norms, g); style.add(styles, g, ROLES); out.matches++; patches.add(g.v); out.tiers[g.b] = (out.tiers[g.b] || 0) + 1;
    for (const c of new Set(g.x || [])) out.bans[c] = (out.bans[c] || 0) + 1;
    const at = {};
    for (const [c, r, team, win, key, , duo] of g.p) {
      const s = ((out.champs[c] ||= {})[ROLES[r]] ||= { n: 0, w: 0, runes: {}, spells: {} }); s.n++; s.w += win;
      if (duo?.length === 2) { const p = (s.spells[duo.join(':')] ||= [0, 0]); p[0]++; p[1] += win; }
      const k = (s.runes[key] ||= [0, 0]); k[0]++; k[1] += win; (at[r] ||= [])[team] = [c, win];
    }
    for (const [r, [a, b]] of Object.entries(at)) {
      if (!a || !b || a[0] === b[0]) continue; const [lo, hi] = a[0] < b[0] ? [a, b] : [b, a];
      const d = ((out.duels[ROLES[r]] ||= {})[`${lo[0]}:${hi[0]}`] ||= [0, 0]); d[0]++; d[1] += lo[1];
    }
  }
  // Les cas trop rares alourdissent le fichier sans jamais servir.
  for (const l of Object.values(out.duels)) for (const k of Object.keys(l)) if (l[k][0] < 5) delete l[k];
  for (const c of Object.values(out.champs)) for (const s of Object.values(c)) for (const l of [s.runes, s.spells]) for (const k of Object.keys(l)) if (l[k][0] < 10) delete l[k];
  const round = (l) => l.map((cell) => cell && cell.map((x) => Math.round(10 * x) / 10));
  for (const [r, l] of Object.entries(out.norms.roles)) out.norms.roles[r] = round(l);
  for (const [c, o] of Object.entries(out.norms.champs)) { for (const [r, l] of Object.entries(o)) { const keep = l.map((cell) => (cell?.[0] >= 5 ? cell : null)); if (keep.some(Boolean)) o[r] = round(keep); else delete o[r]; } if (!Object.keys(o).length) delete out.norms.champs[c]; }
  out.styles = style.finish(styles);
  out.patches = [...patches].sort((a, b) => age(a, b) > 0 ? 1 : -1); return out;
}

const logit = (p) => Math.log(p / (1 - p));
const shrink = (w, n, to, k) => (w + k * to) / (n + k);
/**
 * Combien de parties fictives ajouter, d'après les données : on retire de la dispersion observée celle que le hasard explique seul.
 * Si les écarts ne dépassent pas le hasard, le frein est maximal. l : [parties, victoires, taux attendu].
 */
function prior(l) {
  let sum = 0; let luck = 0; let all = 0; for (const [n, w, to] of l) { if (n < 20) continue; sum += n * (w / n - to) ** 2; luck += to * (1 - to); all += n; }
  const spread = all ? (sum - luck) / all : 0; return spread > 0 ? Math.max(PRIOR[0], Math.min(PRIOR[1], 0.25 / spread)) : PRIOR[1];
}

/** Prépare la lecture. null si le fichier est absent, d'un autre format, trop petit ou trop ancien pour le patch du jeu. */
function open(raw, version) {
  if (raw?.format !== FORMAT || !(raw.matches >= MIN.matches) || !raw.champs || !raw.duels) return null;
  if (version && !(age(raw.patch, version) <= MAX_AGE)) return null;
  const at = (id, role) => raw.champs[id]?.[role] || null;
  const each = Object.entries(raw.champs).flatMap(([id, c]) => Object.entries(c).map(([role, s]) => ({ id: Number(id), role, s })));
  const kChamp = prior(each.map(({ s }) => [s.n, s.w, 0.5]));
  const base = (id, role) => { const s = at(id, role); return s ? shrink(s.w, s.n, 0.5, kChamp) : 0.5; };
  /** Résultat attendu d'un duel d'après la seule force des deux champions. */
  const expect = (id, foe, role) => 1 / (1 + Math.exp(logit(base(foe, role)) - logit(base(id, role))));
  const kDuel = prior(Object.entries(raw.duels).flatMap(([role, l]) => Object.entries(l).map(([k, [n, w]]) => { const [a, b] = k.split(':').map(Number); return [n, w, expect(a, b, role)]; })));
  const kRune = prior(each.flatMap(({ id, role, s }) => Object.values(s.runes).map(([n, w]) => [n, w, base(id, role)])));
  const kSpell = prior(each.flatMap(({ id, role, s }) => Object.values(s.spells || {}).map(([n, w]) => [n, w, base(id, role)])));
  return {
    patch: raw.patch, patches: raw.patches || [raw.patch], matches: raw.matches, tiers: raw.tiers || {},
    /** win : taux brut, à montrer ; rate : taux prudent, à utiliser ; presence : part des places de ce rôle. */
    champ(id, role) { const s = at(id, role); return s && s.n >= MIN.champ ? { n: s.n, win: s.w / s.n, rate: base(id, role), presence: s.n / (2 * raw.matches) } : null; },
    /** delta : écart avec les résultats habituels du champion, une fois la force de l'adversaire prise en compte. */
    duel(id, foe, role) {
      const d = raw.duels[role]?.[id < foe ? `${id}:${foe}` : `${foe}:${id}`]; if (!d || d[0] < MIN.duel) return null;
      const [n, lo] = d; const w = id < foe ? lo : n - lo; const mine = base(id, role); const rate = shrink(w, n, expect(id, foe, role), kDuel);
      return { n, win: w / n, rate, usual: mine, delta: rate - mine };
    },
    rune(id, role, key) {
      const k = at(id, role)?.runes[key]; if (!k || k[0] < MIN.rune) return null; const mine = base(id, role);
      return { n: k[0], win: k[1] / k[0], delta: shrink(k[1], k[0], mine, kRune) - mine };
    },
    /** Paires de sorts courantes, la meilleure d'abord : 10 points de popularité valent 1 point de victoires, car un taux seul reflète surtout qui les choisit. */
    spells(id, role) {
      const s = at(id, role); const mine = base(id, role);
      return Object.entries(s?.spells || {}).filter(([, [n]]) => n >= MIN.spells && n / s.n >= COMMON).map(([k, [n, w]]) => ({ ids: k.split(':').map(Number), n, share: n / s.n, win: w / n, score: (10 * n) / s.n + 100 * (shrink(w, n, mine, kSpell) - mine) })).sort((a, b) => b.score - a.score);
    },
    /** Ce que fait en moyenne un joueur de ces rangs avec ce champion, dans une victoire ou une défaite. null si le rôle est trop peu vu. */
    norm(id, role, win) {
      const all = raw.norms?.roles?.[role]?.[win ? 1 : 0]; if (!(all?.[0] >= MIN.norm)) return null; const own = raw.norms.champs[id]?.[role]?.[win ? 1 : 0]; const n = own?.[0] || 0;
      return { n, ...Object.fromEntries(METRICS.map((k, i) => [k, ((own?.[i + 1] || 0) + (NORM_PRIOR * all[i + 1]) / all[0]) / (n + NORM_PRIOR)])) };
    },
    /** De quoi dépendent les victoires de chaque champion à ce rôle (lib/style.js). */
    style: (role) => raw.styles?.[role] || null,
    /** Tous les champions vus assez souvent à ce rôle. */
    list(role) { return Object.keys(raw.champs).map(Number).map((id) => ({ id, ...this.champ(id, role) })).filter((x) => x.n); },
    /** Parties par rôle, pour savoir où un champion se joue vraiment. */
    roles(id) { const c = raw.champs[id] || {}; return Object.fromEntries(ROLES.map((r) => [r, c[r]?.n || 0])); },
  };
}

function read(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8')); } catch { return null; } }
const load = (dir, version) => open(read(dir), version);

/** Remplace les taux de présence par rôle par ceux qui ont été mesurés. Sans statistiques, remet ceux d'origine. */
function applyRoles(champs, st) {
  for (const c of champs) {
    c.origin ||= { roles: c.roles, share: c.share }; Object.assign(c, c.origin);
    const n = st?.roles(c.id); const total = n ? ROLES.reduce((s, r) => s + n[r], 0) : 0; if (total < MIN.roles) continue;
    c.roles = Object.fromEntries(ROLES.map((r) => [r, (100 * n[r]) / (2 * st.matches)])); c.share = Object.fromEntries(ROLES.map((r) => [r, n[r] / total]));
  }
}

/** Ce que l'interface affiche : d'où viennent les chiffres. */
const describe = (st) => (st ? { matches: st.matches, patches: st.patches, tiers: Object.keys(st.tiers) } : null);

module.exports = { FORMAT, FILE, ROLES, MIN, patchOf, age, prior, aggregate, open, read, load, applyRoles, describe };
