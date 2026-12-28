// Bilan du pick : avec le recul de la partie, un autre de tes champions aurait-il été plus adapté ?
// C'est une estimation par règles : personne ne peut savoir si la partie aurait été gagnée avec un autre champion.
const { score, recommend, buildProfile, matchup, composition } = require('./recommend');

const GAP = 4; // écart de points à partir duquel un autre champion est jugé nettement plus adapté
const LEARN = { n: 40, z: 2.5 }; // preuves exigées avant qu'un critère change de poids

/** Ce qu'il faut retenir des 10 joueurs pour juger les picks. Aucun nom de joueur. */
function draftOf(g, roles, goldAt15) {
  return {
    bans: (g.teams || []).flatMap((t) => (t.bans || []).map((b) => b.championId)).filter((x) => x > 0),
    players: g.participants.map((p) => {
      const s = p.stats;
      return { c: p.championId, team: p.teamId, role: roles[p.participantId] || null, win: !!s.win, ka: (s.kills || 0) + (s.assists || 0), kills: s.kills || 0, deaths: s.deaths || 0,
        phys: s.physicalDamageDealtToChampions || 0, magic: s.magicDamageDealtToChampions || 0, dmg: s.totalDamageDealtToChampions || 0, gold15: goldAt15(p.participantId) ?? null };
    }),
  };
}

const split = (g) => {
  const me = g.draft.players.find((p) => p.c === g.championId && p.team === g.side); if (!me) return null;
  return { me, allies: g.draft.players.filter((p) => p.team === g.side && p !== me), enemies: g.draft.players.filter((p) => p.team !== g.side) };
};
/** La sélection telle que le moteur l'aurait vue, une fois les deux équipes connues. */
function stateOf(g, s) {
  const slim = (l) => l.map((p) => ({ championId: p.c, role: p.role }));
  return { step: 'pick', role: g.role, bans: g.draft.bans, allies: slim(s.allies), enemies: slim(s.enemies), me: { championId: 0, intent: 0 }, bench: null };
}

/** Points d'un champion au vu de ce qui s'est vraiment passé. */
function facts(c, g, s, data) {
  const out = []; const add = (v, t) => out.push({ v, t }); const of = (p) => data.byId.get(p.c);
  const phys = s.allies.reduce((a, p) => a + p.phys, 0); const magic = s.allies.reduce((a, p) => a + p.magic, 0); const pct = Math.round((100 * phys) / Math.max(1, phys + magic));
  if (pct >= 75) add(c.magic ? 4 : -2, `Tes alliés ont fait ${pct} % de dégâts physiques`);
  if (pct <= 25) add(c.magic ? -2 : 4, `Tes alliés ont fait ${100 - pct} % de dégâts magiques`);
  if (!s.allies.some((p) => of(p)?.tank >= 3)) { if (c.tank >= 3) add(3, 'Personne d’autre n’encaissait dans ton équipe'); else if (c.tank === 1) add(-1.5, 'Personne n’encaissait dans ton équipe'); }
  // Le plus dangereux en face, seulement s'il a vraiment dominé.
  const top = [...s.enemies].sort((a, b) => b.kills * 2 + b.ka - (a.kills * 2 + a.ka))[0]; const t = top && of(top);
  if (t && top.kills >= 8 && top.kills >= 1.5 * top.deaths) {
    const n = `${t.name} (${top.kills} éliminations)`;
    if (t.mobility >= 3 && c.cc >= 3) add(2.5, `Des contrôles pour arrêter ${n}`);
    if (t.mobility >= 3 && c.tank === 1 && c.mobility <= 1) add(-2.5, `Fragile et peu mobile face à ${n}`);
    if (t.tank === 1 && t.mobility <= 1 && c.mobility >= 3) add(2, `Assez mobile pour atteindre ${n}`);
  }
  const foe = data.byId.get(g.opponentId);
  if (foe) for (const m of matchup(c, foe, g.role)) add(m.v, m.t);
  return out;
}

/** ctx : { games (même mode, avec draft), mastery, data, factors }. null si la partie ne s'y prête pas. */
function reviewPick(g, ctx) {
  const { data, mastery } = ctx; if (!g.draft || !g.role || !data.byId.has(g.championId)) return null;
  const s = split(g); if (!s || s.enemies.length !== 5 || s.allies.length !== 4) return null;
  const st = stateOf(g, s); const taken = new Set([...g.draft.bans, ...g.draft.players.filter((p) => p !== s.me).map((p) => p.c)]);
  const all = buildProfile(ctx.games.filter((x) => x !== g), mastery, null); const before = buildProfile(ctx.games.filter((x) => x.date < g.date), mastery, null);
  const opponent = data.byId.get(g.opponentId) || null;
  const known = (c) => (all.champ[`${c.id}:${g.role}`]?.n || 0) >= 2 || ((all.mastery[c.id] || 0) >= 20000 && c.share[g.role] >= 0.15);
  const rate = (c) => {
    const perso = score(c, st, { profile: all, data, opponent }).parts.filter((p) => p.kind === 'perso'); const parts = [...perso, ...facts(c, g, s, data)].sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
    return { c, parts, total: parts.reduce((a, p) => a + p.v, 0), draft: score(c, st, { profile: before, data, opponent, factors: ctx.factors }).parts.reduce((a, p) => a + p.v, 0) };
  };
  const mine = rate(data.byId.get(g.championId));
  const rest = data.champs.filter((c) => c.id !== g.championId && !taken.has(c.id) && known(c)).map(rate).sort((a, b) => b.total - a.total);
  const best = rest[0]; const better = !!best && best.total - mine.total >= GAP;
  // Suggestions vraiment affichées si elles ont été notées ; sinon, reconstituées avec les seules parties d'avant.
  const noted = g.live?.suggested; const list = noted || recommend(st, { profile: before, data, pickable: null, factors: ctx.factors }).picks.map((x) => x.id);
  const view = (r) => ({ id: r.c.id, name: r.c.name, icon: r.c.icon });
  const has = new Set(mine.parts.map((p) => p.t));
  return {
    recommended: list.includes(g.championId), noted: !!noted, verdict: better ? 'better' : 'good', gap: Math.round((best ? best.total - mine.total : 0) * 10) / 10,
    mine: { ...view(mine), why: mine.parts.slice(0, 4) },
    best: better ? { ...view(best), why: best.parts.filter((p) => p.v > 0 && !has.has(p.t)).slice(0, 3), seen: best.draft - mine.draft >= 3 } : null,
  };
}

/** Vue d'ensemble de tes picks. */
function summary(games, ctx) {
  const l = games.map((g) => ({ g, r: reviewPick(g, ctx) })).filter((x) => x.r); if (!l.length) return null;
  const n = (f) => l.filter(f).length; const alt = {};
  for (const { r } of l) if (r.best) (alt[r.best.id] ||= { ...r.best, n: 0, seen: 0 }, alt[r.best.id].n++, alt[r.best.id].seen += r.best.seen);
  const part = (f) => ({ n: n(f), w: n((x) => f(x) && x.g.win) });
  // Pas de bilan victoires/défaites par verdict : tes résultats entrent déjà dans le verdict, ce serait circulaire.
  return { n: l.length, rec: part((x) => x.r.recommended), other: part((x) => !x.r.recommended), good: n((x) => x.r.verdict === 'good'), better: n((x) => x.r.verdict === 'better'),
    recBetter: n((x) => x.r.recommended && x.r.best), seen: n((x) => x.r.best?.seen), alts: Object.values(alt).sort((a, b) => b.n - a.n).slice(0, 4).map(({ id, name, icon, n: k, seen }) => ({ id, name, icon, n: k, seen })),
    list: l.map(({ g, r }) => ({ gameId: g.gameId, win: g.win, recommended: r.recommended, mine: { name: r.mine.name, icon: r.mine.icon }, best: r.best && { name: r.best.name, icon: r.best.icon, seen: r.best.seen, why: r.best.why[0]?.t || '' } })) };
}

/** Critères vérifiés sur les 10 joueurs de chaque partie. Un poids ne bouge que si l'effet est net sur assez de cas : avec moins, l'ajuster rendrait le moteur moins bon. */
function learn(games, data) {
  const s = {};
  for (const g of games) for (const p of g.draft?.players || []) {
    const c = data.byId.get(p.c); const foe = g.draft.players.find((x) => x.team !== p.team && x.role && x.role === p.role); if (!c) continue;
    const champs = (l) => l.map((x) => data.byId.get(x.c)).filter(Boolean);
    const o = foe && data.byId.get(foe.c); const parts = [...(o ? matchup(c, o, p.role) : []), ...composition(c, champs(g.draft.players.filter((x) => x.team === p.team && x !== p)), champs(g.draft.players.filter((x) => x.team !== p.team)))];
    for (const x of parts) { if (x.k === 'degats' && x.v < 0) continue; const q = (s[x.k] ||= { n: 0, hit: 0 }); q.n++; if (p.win === x.v > 0) q.hit++; }
  }
  const factors = {};
  for (const [k, q] of Object.entries(s)) { q.z = (q.hit / q.n - 0.5) / (0.5 / Math.sqrt(q.n)); if (q.n >= LEARN.n && Math.abs(q.z) >= LEARN.z) factors[k] = q.z > 0 ? 1.5 : 0; }
  return { factors, seen: s };
}

module.exports = { draftOf, reviewPick, summary, learn, GAP };
