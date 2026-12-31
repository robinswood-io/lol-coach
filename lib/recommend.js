// Moteur de recommandation : chaque point ajouté ou retiré est accompagné de sa raison.
const { assignRoles, ROLE_FR } = require('./champions');
const { toTry } = require('./style');

const wr = (w, n) => Math.round((100 * w) / n);
const pts = (x) => Math.round(x * 10) / 10;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/** Agrège l'historique analysé en statistiques personnelles. */
function buildProfile(games, mastery, map = 11) {
  const p = { n: 0, w: 0, champ: {}, vs: {}, duo: {}, roles: {}, mastery: {}, gold: {}, goldAll: [] };
  for (const m of mastery || []) p.mastery[m.championId] = m.championPoints;
  const add = (o, k, win) => { (o[k] ||= { n: 0, w: 0 }).n++; if (win) o[k].w++; };
  for (const g of games) {
    if (map && g.mapId !== map) continue; // map null : parties déjà triées par mode
    p.n++; if (g.win) p.w++;
    add(p.champ, g.championId, g.win);
    if (typeof g.m?.gd15 === 'number') { (p.gold[g.championId] ||= []).push(g.m.gd15); p.goldAll.push(g.m.gd15); }
    if (g.role) { add(p.roles, g.role, g.win); add(p.champ, `${g.championId}:${g.role}`, g.win); }
    if (g.opponentId) {
      add(p.vs, `${g.role}:${g.opponentId}`, g.win);
      add(p.duo, `${g.championId}:${g.opponentId}`, g.win);
    }
  }
  p.base = (p.w + 10) / (p.n + 20);
  return p;
}

/** Le client ne rafraîchit la session qu'aux changements : on retire le temps écoulé depuis sa dernière mise à jour. */
function timeLeft(t) {
  const age = t?.internalNowInEpochMs ? clamp(Date.now() - t.internalNowInEpochMs, 0, 120000) : 0;
  return Math.max(0, (t?.adjustedTimeLeftInPhase ?? 0) - age);
}

/** Traduit la session brute du client en état simple. */
function readSession(s, data, roleOverride) {
  const id = (x) => x.championId || 0;
  const me = s.myTeam.find((x) => x.cellId === s.localPlayerCellId) || {};
  const actions = (s.actions || []).flat();
  const mine = actions.filter((a) => a.actorCellId === s.localPlayerCellId);
  const active = mine.find((a) => a.isInProgress && !a.completed);
  const locked = mine.some((a) => a.type === 'pick' && a.completed);
  const bans = [...new Set([
    ...(s.bans?.myTeamBans || []), ...(s.bans?.theirTeamBans || []),
    ...actions.filter((a) => a.type === 'ban' && a.completed).map((a) => a.championId),
  ])].filter((x) => x > 0);
  const phase = s.timer?.phase || '';
  let step = 'wait';
  if (locked) step = 'locked';
  else if (active?.type === 'ban') step = 'ban';
  else if (active?.type === 'pick') step = 'pick';
  else if (phase === 'PLANNING') step = 'planning';
  const role = roleOverride || (me.assignedPosition || '').toUpperCase() || null;
  const allies = s.myTeam.filter((x) => x !== me).map((x) => ({
    championId: id(x) || x.championPickIntent || 0,
    intent: !id(x) && !!x.championPickIntent,
    role: (x.assignedPosition || '').toUpperCase() || null,
  }));
  const enemies = (s.theirTeam || []).map((x) => ({ championId: id(x), role: null }));
  const known = enemies.filter((e) => data.byId.has(e.championId));
  assignRoles(known.map((e) => data.byId.get(e.championId))).forEach((r, i) => { known[i].role = r; });
  return {
    step, role, bans, allies, enemies, phase,
    bench: s.benchEnabled ? (s.benchChampions || []).map((b) => b.championId) : null,
    me: { championId: id(me), intent: me.championPickIntent || 0 },
    timer: {
      left: timeLeft(s.timer), total: s.timer?.totalTimeInPhase ?? 0,
      infinite: !!s.timer?.isInfinite,
    },
  };
}

function matchup(c, opp, role) {
  const out = [];
  const add = (v, t, k) => out.push({ v, t, k });
  const squishy = (x) => x.tank === 1 && x.mobility <= 1;
  const assassin = (x) => x.classes.includes('assassin');
  if (assassin(c) && squishy(opp)) add(3, `${opp.name} est fragile et peu mobile, une bonne cible pour toi`, 'proie');
  if (squishy(c) && assassin(opp)) add(-3, `Fragile et peu mobile face à l'assassin ${opp.name}`, 'assassin');
  if (role !== 'JUNGLE' && c.ranged && !opp.ranged && opp.mobility <= 1) add(2, `Portée supérieure à ${opp.name} en lane`, 'portee');
  if (role !== 'JUNGLE' && !c.ranged && opp.ranged && c.mobility <= 1) add(-2.5, `Mêlée peu mobile face à ${opp.name}, qui joue à distance`, 'melee');
  // Seul écart de profil qui se retrouve sur les deux moitiés des parties vérifiées : 63 % de victoires sur 56 duels. Poids volontairement faible.
  if (c.damage !== opp.damage) add(c.damage > opp.damage ? 1.5 : -1.5, c.damage > opp.damage ? `Plus de dégâts que ${opp.name}` : `Moins de dégâts que ${opp.name}`, 'degats');
  if (c.cc >= 3 && opp.mobility >= 3) add(1.5, `Tes contrôles limitent la mobilité de ${opp.name}`, 'ccLane');
  return out;
}

function composition(c, allies, enemies) {
  const out = [];
  const add = (v, t, k) => out.push({ v, t, k });
  if (allies.length >= 2) {
    const magic = allies.filter((a) => a.magic).length;
    const phys = allies.length - magic;
    if (magic === 0 && c.magic) add(4 + allies.length * 0.5, 'Apporte les dégâts magiques qui manquent à ton équipe', 'magie');
    if (phys === 0 && !c.magic) add(4 + allies.length * 0.5, 'Apporte les dégâts physiques qui manquent à ton équipe', 'physique');
    if (allies.length >= 3 && magic === 0 && !c.magic) add(-4, 'Ton équipe ne ferait que des dégâts physiques', 'toutPhysique');
    if (allies.length >= 3 && phys === 0 && c.magic) add(-4, 'Ton équipe ne ferait que des dégâts magiques', 'toutMagique');
    const front = allies.some((a) => a.tank >= 3);
    if (!front && c.tank >= 3) add(4, 'Donne à ton équipe la ligne de front qui lui manque', 'front');
    if (allies.length >= 4 && !front && c.tank === 1) add(-2, 'Ton équipe resterait sans ligne de front', 'sansFront');
    if (c.cc >= 3 && allies.reduce((s, a) => s + a.cc, 0) / allies.length < 1.8) add(3, 'Ajoute des contrôles à une équipe qui en a peu', 'cc');
  }
  if (enemies.length >= 2) {
    const divers = enemies.filter((e) => e.mobility >= 3 && !e.classes.includes('marksman')).length;
    if (divers >= 2 && c.mobility <= 1 && c.tank === 1) add(-3, `${divers} adversaires très mobiles peuvent te sauter dessus`, 'plongeurs');
    if (divers >= 2 && c.cc >= 3) add(2, 'Tes contrôles arrêtent leurs champions mobiles', 'ccPlongeurs');
  }
  return out;
}

const pct = (x, d = 0) => (100 * x).toLocaleString('fr-FR', { maximumFractionDigits: d });
const count = (n) => n.toLocaleString('fr-FR');

/** ctx.stats : statistiques mondiales (lib/stats.js), ou null ; ctx.style : ton style à ce rôle (lib/style.js), ou null. */
function score(c, st, ctx) {
  const { profile: p, data, opponent, factors = {}, stats } = ctx; const f = (m) => m.v * (factors[m.k] ?? 1);
  const parts = [];
  const add = (v, t, kind) => { if (Math.abs(v) >= 0.4) parts.push({ v: pts(v), t, kind }); };
  const rec = (st.role && p.champ[`${c.id}:${st.role}`]) || p.champ[c.id];
  if (rec) {
    // Quelques parties ne prouvent presque rien : 3 victoires sur 4 ne doivent pas écraser tout le reste.
    const shrunk = (rec.w + 20 * p.base) / (rec.n + 20);
    add(clamp((shrunk - p.base) * 50, -5, 5), `${wr(rec.w, rec.n)} % de victoires en ${rec.n} partie${rec.n > 1 ? 's' : ''} (ta moyenne : ${wr(p.w, p.n)} %)`, 'perso');
    // Jouer souvent un champion n'annonçait pas de meilleurs résultats : simple départage.
    add(Math.min(2, rec.n * 0.4), `Champion joué récemment (${rec.n} partie${rec.n > 1 ? 's' : ''})`, 'perso');
  }
  const gold = p.gold[c.id] || [];
  if (gold.length >= 2 && p.goldAll.length >= 6) {
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const diff = mean(gold) - mean(p.goldAll);
    add(clamp((diff * gold.length) / (gold.length + 8) / 200, -3, 3), `${mean(gold) >= 0 ? '+' : ''}${Math.round(mean(gold))} or en moyenne à 15 min avec ce champion (tous champions : ${Math.round(mean(p.goldAll))})`, 'perso');
  }
  const mp = p.mastery[c.id] || 0;
  add(clamp(Math.log10(mp / 1000 + 1) * 5 - 3, -3, 9),
    mp ? `${Math.round(mp / 1000)} k points de maîtrise` : 'Aucune maîtrise sur ce champion', 'perso');
  if (st.role && c.share[st.role] < 0.15 && !(p.champ[`${c.id}:${st.role}`]?.n >= 3)) add(-2, `Rarement joué ${ROLE_FR[st.role]}`, 'meta');
  const world = st.role ? stats?.champ(c.id, st.role) : null;
  if (world) add(clamp((world.rate - 0.5) * 80, -4, 4), `${pct(world.win, 1)} % de victoires à ce rôle (${count(world.n)} parties classées)`, 'meta');
  // Même échelle que le taux de victoire du champion : 0,8 point pour 1 % de victoires.
  const fit = ctx.style?.role === st.role ? ctx.style?.fit(c.id) : null; const why = fit?.parts.find((x) => x.v * fit.v > 0);
  if (why) add(clamp(fit.v * 0.8, -3, 3), `${fit.v > 0 ? 'Va bien avec' : 'Va moins avec'} ton style : ${why.t[0].toLowerCase()}${why.t.slice(1)}`, 'style');
  if (opponent) {
    const duo = p.duo[`${c.id}:${opponent.id}`];
    if (duo) add(clamp(((duo.w + 8 * p.base) / (duo.n + 8) - p.base) * 45, -4, 4), `${duo.w} V / ${duo.n - duo.w} D contre ${opponent.name} avec ce champion`, 'lane');
    const real = stats?.duel(c.id, opponent.id, st.role);
    if (real) add(clamp(real.delta * 70, -4, 4), `${pct(real.win)} % de victoires contre ${opponent.name}, ${pct(real.usual)} % en général (${count(real.n)} parties classées)`, 'lane');
    // Les règles de profil ne servent que tant que le duel n'a pas été assez mesuré.
    if (!(real?.n >= 100)) for (const m of matchup(c, opponent, st.role)) add(f(m), m.t, 'lane');
  }
  const get = (l) => l.map((x) => data.byId.get(x.championId)).filter(Boolean);
  for (const m of composition(c, get(st.allies), get(st.enemies))) add(f(m), m.t, 'compo');
  if (st.short) {
    if (c.ranged && c.damage >= 2) add(2.5, 'Frappe à distance, un atout sur un couloir unique', 'compo');
    if (c.tank >= 3 && c.cc >= 2) add(2.5, 'Encaisse et engage, utile quand les combats s’enchaînent', 'compo');
  }
  parts.sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  return {
    id: c.id, name: c.name, icon: c.icon, parts,
    score: Math.round(clamp(50 + parts.reduce((s, x) => s + x.v, 0) * 1.4, 1, 99)),
  };
}

function recommend(st, { profile, data, pickable, limit = 5, factors, stats = null, style = null }) {
  const enemyLaner = st.enemies.find((e) => e.role && e.role === st.role);
  const opponent = enemyLaner ? data.byId.get(enemyLaner.championId) : null;
  const taken = new Set([...st.bans,
    ...st.allies.filter((a) => a.championId).map((a) => a.championId),
    ...st.enemies.map((e) => e.championId)]);
  let pool; let wide = [];
  if (st.bench) {
    const ids = new Set([...st.bench, st.me.championId]);
    pool = data.champs.filter((c) => ids.has(c.id));
  } else {
    const ok = pickable?.length ? new Set(pickable) : null;
    pool = data.champs.filter((c) => {
      if (c.id === st.me.championId && st.step === 'locked') return true;
      if (taken.has(c.id) || (ok && !ok.has(c.id))) return false;
      if (!st.role) return !!profile.champ[c.id] || (profile.mastery[c.id] || 0) >= 10000;
      return (c.share[st.role] >= 0.08 && c.roles[st.role] >= 0.2) || (profile.champ[`${c.id}:${st.role}`]?.n || 0) >= 2;
    });
    // Avant tout, proposer des champions que tu sais jouer ; élargir seulement s'il en reste trop peu.
    wide = pool; const played = pool.filter((c) => profile.champ[c.id] || (profile.mastery[c.id] || 0) >= 5000);
    if (played.length >= 3) pool = played;
  }
  const all = pool.map((c) => score(c, st, { profile, data, opponent, factors, stats, style })).sort((a, b) => b.score - a.score);
  const picks = all.slice(0, limit);
  // Un champion que ton profil conseille d'essayer, à part des autres : seulement s'il vaut au moins le dernier champion affiché.
  const ids = style && stats && st.role && style.role === st.role ? new Set(toTry(style, stats, { played: (id) => profile.champ[`${id}:${st.role}`]?.n, points: (id) => profile.mastery[id] })) : new Set();
  const fresh = wide.filter((c) => ids.has(c.id) && !picks.some((p) => p.id === c.id)).map((c) => score(c, st, { profile, data, opponent, factors, stats, style })).sort((a, b) => b.score - a.score).find((x) => x.score >= picks.at(-1).score) || null;
  if (fresh) fresh.parts.sort((a, b) => (b.kind === 'style') - (a.kind === 'style')); // la raison de sa présence en premier
  const mineId = st.me.championId || st.me.intent;
  const mine = mineId ? all.find((x) => x.id === mineId) || (data.byId.has(mineId) ? score(data.byId.get(mineId), st, { profile, data, opponent, factors, stats, style }) : null) : null;
  // Un écart de quelques points ne départage pas vraiment deux champions.
  const close = picks.slice(1).filter((x) => picks[0].score - x.score <= 4).map((x) => x.name);
  return { picks, fresh, close, mine, opponent: opponent && { id: opponent.id, name: opponent.name, icon: opponent.icon }, banTips: suggestBans(st, profile, data, taken, stats) };
}

/** Bans : les adversaires directs qui te battent le plus, d'après ton historique, puis d'après les parties classées. */
function suggestBans(st, p, data, taken, stats) {
  if (st.bench || !st.role) return [];
  const own = Object.entries(p.vs)
    .filter(([k, v]) => k.startsWith(`${st.role}:`) && v.n >= 2)
    .map(([k, v]) => ({ c: data.byId.get(Number(k.split(':')[1])), ...v, gap: p.base - (v.w + 3 * p.base) / (v.n + 3) }))
    .filter((x) => x.c && x.gap > 0.05 && !taken.has(x.c.id))
    .sort((a, b) => b.gap - a.gap).slice(0, 3)
    .map((x) => ({ id: x.c.id, name: x.c.name, icon: x.c.icon, reason: `${x.w} V / ${x.n - x.w} D contre lui` }));
  if (!stats || own.length >= 3) return own;
  const mine = data.byId.get(st.me.championId || st.me.intent);
  // Un ban vaut par ce qu'il évite : la fréquence de l'adversaire et ce qu'il te coûte.
  const rest = stats.list(st.role).filter((x) => data.byId.has(x.id) && x.id !== mine?.id && !taken.has(x.id) && !own.some((o) => o.id === x.id)).map((x) => {
    const d = mine && stats.duel(mine.id, x.id, st.role);
    return { c: data.byId.get(x.id), cost: d ? -d.delta : x.rate - 0.5, presence: x.presence, reason: d ? `${mine.name} gagne ${pct(d.win)} % contre lui, ${pct(d.usual)} % en général` : `${pct(x.win, 1)} % de victoires à ce rôle` };
  }).filter((x) => x.cost > 0.01).sort((a, b) => b.cost * b.presence - a.cost * a.presence).slice(0, 3 - own.length);
  return [...own, ...rest.map((x) => ({ id: x.c.id, name: x.c.name, icon: x.c.icon, reason: x.reason }))];
}

module.exports = { buildProfile, readSession, recommend, score, matchup, composition };
