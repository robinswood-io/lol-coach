// Champions adaptés à ton style de jeu, d'après les parties classées recueillies (lib/stats.js).
// 1. Ton style : ce que tu fais de différent des joueurs du même champion, au même rôle, avec la même issue. Jouer des tanks n'est donc pas un style.
// 2. De quoi dépendent les victoires de chaque champion : un même écart coûte cher à l'un et presque rien à l'autre.
// L'accord est la somme des deux. Appris sur une moitié des parties, il se retrouve sur l'autre ; la vision a été écartée, elle n'y arrivait pas.
const KEYS = ['kp', 'cs', 'dmg', 'deaths', 'finish'];
const QUEUE = 420; const SHORT = 900; // classée solo/duo, d'au moins 15 min
const MIN = { games: 10, last: 30, champ: 150, role: 1000, kills: 5 };
const CALM = 300; // parties fictives « comme les autres champions » : freine les champions peu vus
const NORM_PRIOR = 20; // parties fictives à la moyenne du rôle, pour un champion peu vu
const NET = 2; // trait jugé régulier : moyenne / erreur type
const SIZE = 0.2; // et assez grand pour être dit : en écarts types
const KNOWN = { games: 2, mastery: 20000 };

const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
const values = ({ k, d, a, min, cs, kp, dmg }) => [kp, cs, dmg, (30 * d) / min, (100 * (k + 1)) / (k + a + 2)];
const zero = () => ({ n: [0, 0], s: [KEYS.map(() => 0), KEYS.map(() => 0)], q: KEYS.map(() => KEYS.map(() => 0)) });

/** Ajoute une partie recueillie aux sommes : acc[rôle][champion]. */
function add(acc, g, roles) {
  if (!(g.d >= SHORT) || g.p.some((x) => x.length < 15)) return;
  const min = g.d / 60; const kills = [0, 0]; const dmg = [0, 0]; for (const x of g.p) { kills[x[2]] += x[8]; dmg[x[2]] += x[14]; }
  for (const [c, r, t, win, , , , , k, d, a, cs, , , x] of g.p) {
    if (kills[t] < MIN.kills || !dmg[t]) continue; // presque aucun combat : les parts n'ont pas de sens
    const v = values({ k, d, a, min, cs: cs / min, kp: (100 * (k + a)) / kills[t], dmg: (100 * x) / dmg[t] }); const o = ((acc[roles[r]] ||= {})[c] ||= zero());
    o.n[win]++; for (let i = 0; i < v.length; i++) { o.s[win][i] += v[i]; for (let j = 0; j < v.length; j++) o.q[i][j] += v[i] * v[j]; }
  }
}

/** Résout A·x = b (petite matrice symétrique ; un léger appoint évite une division par zéro). */
function solve(A, b) {
  const M = A.map((r, i) => [...r.map((x, j) => (i === j ? x * 1.000001 + 1e-9 : x)), b[i]]); const n = b.length;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (j !== i) { const k = M[j][i] / M[i][i]; for (let q = i; q <= n; q++) M[j][q] -= k * M[i][q]; }
  return M.map((r, i) => r[n] / r[i]);
}

/**
 * Résumé à enregistrer, par rôle : sd (écart type de chaque mesure à champion égal), norm (moyennes en défaite puis en victoire)
 * et, par champion, b : points de victoire gagnés ou perdus par écart type, par rapport aux autres champions du rôle.
 */
function finish(acc) {
  const out = {}; const r4 = (x) => Math.round(1e4 * x) / 1e4; const r2 = (x) => Math.round(100 * x) / 100;
  const norm = (o) => o.n.map((n, w) => (n ? [n, ...o.s[w].map((x) => r2(x / n))] : null));
  for (const [role, champs] of Object.entries(acc)) {
    const all = zero(); const S = zero().q; const T = KEYS.map(() => 0); const own = new Map();
    for (const [c, o] of Object.entries(champs)) {
      const n = o.n[0] + o.n[1]; const m = KEYS.map((_, i) => (o.s[0][i] + o.s[1][i]) / n); const win = o.n[1] / n;
      const A = o.q.map((l, i) => l.map((x, j) => x - n * m[i] * m[j])); const b = o.s[1].map((x, i) => x - n * m[i] * win); own.set(c, { n, A, b });
      A.forEach((l, i) => { T[i] += b[i]; l.forEach((x, j) => { S[i][j] += x; }); }); for (const w of [0, 1]) { all.n[w] += o.n[w]; o.s[w].forEach((x, i) => { all.s[w][i] += x; }); }
    }
    const N = all.n[0] + all.n[1]; if (N < MIN.role) continue;
    const sd = S.map((l, i) => Math.sqrt(l[i] / N) || 1); const usual = solve(S, T); const res = { sd: sd.map(r4), norm: norm(all), champs: {} };
    for (const [c, { n, A, b }] of own) { if (n < NORM_PRIOR) continue; res.champs[c] = { norm: norm(champs[c]) }; if (n >= MIN.champ) res.champs[c].b = solve(A, b).map((x, i) => r4(((x - usual[i]) * sd[i] * n) / (n + CALM))); }
    out[role] = res;
  }
  return out;
}

// [plutôt moins, plutôt plus] : ton trait, puis ce qu'un champion en fait quand il s'en accommode, puis quand il en souffre.
const TEXT = {
  kp: { trait: ['tu participes à moins de combats', 'tu participes à plus de combats'], good: ['Gagne même en participant à moins de combats', 'Profite de ta présence dans les combats'], bad: ['Demande d’être plus présent dans les combats', 'Tire peu parti de ta présence dans les combats'] },
  cs: { trait: ['tu farmes moins', 'tu farmes plus'], good: ['Se passe mieux de farm que les autres', 'Profite bien de ton farm'], bad: ['Demande plus de farm que tu n’en fais', 'Tire peu parti de ton farm'] },
  dmg: { trait: ['tu fais une plus petite part des dégâts de ton équipe', 'tu fais une plus grosse part des dégâts de ton équipe'], good: ['Gagne même sans faire beaucoup de dégâts', 'Profite de tes gros dégâts'], bad: ['Demande plus de dégâts que tu n’en fais', 'Tire peu parti de tes gros dégâts'] },
  deaths: { trait: ['tu meurs moins', 'tu meurs plus'], good: ['Récompense bien le fait de peu mourir', 'Pardonne mieux les morts'], bad: ['Profite peu du fait que tu meurs moins', 'Pardonne mal les morts'] },
  finish: { trait: ['tu finis moins souvent les éliminations', 'tu finis plus souvent les éliminations'], good: ['Utile même quand tes alliés finissent les éliminations', 'Récompense ceux qui finissent les éliminations'], bad: ['Doit finir les éliminations lui-même', 'Profite peu des éliminations que tu finis'] },
};

/** Ton style à ce rôle, et l'accord de chaque champion. games : de la plus récente à la plus ancienne. null sans assez de données. */
function profile(games, role, stats) {
  const st = stats?.style?.(role); if (!st) return null;
  const ref = (c, win) => { const all = st.norm[win]; const own = st.champs[c]?.norm[win]; const n = own?.[0] || 0; return all && KEYS.map((_, i) => ((own?.[i + 1] || 0) * n + NORM_PRIOR * all[i + 1]) / (n + NORM_PRIOR)); };
  const z = games.filter((g) => g.queueId === QUEUE && g.role === role && g.m && g.duration >= SHORT).slice(0, MIN.last).map((g) => {
    const to = ref(g.championId, g.win ? 1 : 0); const v = values({ k: g.k, d: g.d, a: g.a, min: g.duration / 60, cs: g.m.csMin, kp: g.m.kp, dmg: g.m.dmgShare });
    return to && v.every(Number.isFinite) ? v.map((x, i) => (x - to[i]) / st.sd[i]) : null;
  }).filter(Boolean);
  if (z.length < MIN.games) return null;
  const traits = KEYS.map((key, i) => {
    const l = z.map((x) => x[i]); const avg = mean(l); const se = Math.sqrt(l.reduce((s, x) => s + (x - avg) ** 2, 0) / (l.length - 1) / l.length) || 1e-9;
    // Seuls les traits annoncés comptent, un peu moins quand ils sont encore incertains.
    const clear = Math.abs(avg) >= Math.max(SIZE, NET * se);
    return { key, z: avg, use: clear ? avg * (1 - (se / avg) ** 2) : 0, clear, text: TEXT[key].trait[avg > 0 ? 1 : 0] };
  });
  return {
    role, n: z.length, traits, ids: Object.keys(st.champs).filter((c) => st.champs[c].b).map(Number),
    /** Points de victoire estimés que ton style apporte ou coûte avec ce champion, et pourquoi. null s'il est trop peu vu. */
    fit(id) {
      const b = st.champs[id]?.b; if (!b) return null;
      const parts = traits.map((t, i) => { const v = 100 * b[i] * t.use; return { v, t: TEXT[t.key][v > 0 ? 'good' : 'bad'][t.use > 0 ? 1 : 0] }; }).sort((x, y) => Math.abs(y.v) - Math.abs(x.v));
      return { v: parts.reduce((s, p) => s + p.v, 0), parts };
    },
  };
}

const r1 = (x) => Math.round(10 * x) / 10;
/** Points de victoire estimés avec ce champion : accord avec ton style, plus sa force à ce rôle. */
function gain(p, stats, id) {
  const s = stats?.champ(id, p.role); const f = p.fit(id); if (!s || !f) return null;
  const force = 100 * (s.rate - 0.5); return { s, f, force, style: r1(f.v), total: r1(f.v + force) };
}
const good = (x) => x.total >= 1 && x.style >= 0; // sans trait marqué, l'accord est nul partout : la force du champion décide
const mastered = (n, points) => (n || 0) >= KNOWN.games || (points || 0) >= KNOWN.mastery;
const TRY = 5;
/** Champions à essayer, les mêmes que dans le profil. played et points : fonctions qui donnent tes parties à ce rôle et ta maîtrise. */
const toTry = (p, stats, { played, points }) => p.ids.filter((id) => !mastered(played(id), points(id))).map((id) => ({ id, ...gain(p, stats, id) })).filter((x) => x.f && good(x)).sort((a, b) => b.total - a.total).slice(0, TRY).map((x) => x.id);

/** Ce que l'interface affiche : ton style, puis les champions que tu joues déjà, ceux à essayer et ceux qui te vont le moins. */
function view(p, { stats, data, games, mastery }) {
  if (!p) return null; const points = new Map((mastery || []).map((m) => [m.championId, m.championPoints]));
  const mine = {}; for (const g of games) if (g.role === p.role) { const m = (mine[g.championId] ||= { n: 0, w: 0 }); m.n++; if (g.win) m.w++; }
  const all = p.ids.map((id) => {
    const c = data.byId.get(id); const q = c && gain(p, stats, id); if (!q) return null;
    const { s, f, force } = q; const parts = [...f.parts, { v: force, t: `${(100 * s.win).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} % de victoires à ce rôle (${s.n.toLocaleString('fr-FR')} parties classées)` }];
    return { id, name: c.name, icon: c.icon, classes: c.classes, hard: c.hard || null, played: mine[id] || null, known: mastered(mine[id]?.n, points.get(id)), style: q.style, total: q.total, parts: parts.map((x) => ({ ...x, v: r1(x.v) })).filter((x) => Math.abs(x.v) >= 0.3).sort((x, y) => Math.abs(y.v) - Math.abs(x.v)) };
  }).filter(Boolean).sort((a, b) => b.total - a.total);
  return {
    role: p.role, n: p.n, traits: p.traits.map(({ key, clear, text, z }) => ({ key, clear, text, up: z > 0 })), seen: all.length,
    known: all.filter((x) => x.known && good(x)).slice(0, 4), learn: all.filter((x) => !x.known && good(x)).slice(0, TRY), avoid: all.filter((x) => (x.known || x.played) && x.style < 0 && x.total <= -1).reverse().slice(0, 3),
  };
}

module.exports = { KEYS, add, finish, profile, view, toTry };
