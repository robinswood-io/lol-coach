// Analyse d'une partie : les mêmes mesures sont calculées pour toi et pour ton adversaire direct.
const { assignRoles } = require('./champions');
const modes = require('./modes');
const { canon } = require('./items');
const { draftOf } = require('./pick');
const { ganksOf } = require('./ganks');
const CLOSE = 4000; // un combat plus loin n'était pas à portée

const SMITE = 11;
const EPIC = { DRAGON: 'dragon', BARON_NASHOR: 'baron', RIFTHERALD: 'héraut', HORDE: 'larves du Néant', ATAKHAN: 'Atakhan' };
const SIZE = 14800; // côté de la Faille, en unités de jeu
const EARLY = 14 * 60000;

const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;
const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/** Position de lane la plus fréquente entre 2 et 8 min. */
function laneHints(frames, pid) {
  const n = { TOP: 0, MIDDLE: 0, BOTTOM: 0 };
  for (const f of frames.slice(2, 9)) {
    const p = f.participantFrames?.[pid]?.position;
    if (!p) continue;
    if (Math.abs(p.x - p.y) < 2200) { if (p.x > 4200 && p.x < 10600) n.MIDDLE++; }
    else if (p.y > p.x && (p.x < 3200 || p.y > 11600)) n.TOP++;
    else if (p.x > p.y && (p.y < 3200 || p.x > 11600)) n.BOTTOM++;
  }
  return n;
}

function detectRoles(parts, frames, data) {
  const roles = {};
  for (const team of [100, 200]) {
    const t = parts.filter((p) => p.teamId === team);
    if (t.length !== 5) continue;
    const hints = t.map((p) => laneHints(frames, p.participantId));
    const cs = t.map((p) => p.stats.totalMinionsKilled || 0);
    const got = assignRoles(t.map((p) => data.byId.get(p.championId)), (i, r) => {
      let b = 0;
      if (t[i].spell1Id === SMITE || t[i].spell2Id === SMITE) b += r === 'JUNGLE' ? 8 : 0;
      else if (r === 'JUNGLE') b -= 4;
      b += (hints[i][r === 'UTILITY' ? 'BOTTOM' : r] || 0) * 0.8;
      if (r === 'UTILITY') b -= cs[i] / 40;
      return b;
    });
    t.forEach((p, i) => { roles[p.participantId] = got[i]; });
  }
  return roles;
}

/** Zone de la carte, du point de vue de l'équipe donnée. */
function zoneOf(p, team) {
  if (!p) return null;
  const { x, y } = p; const s = x + y; const mine = team === 100 ? s < SIZE : s > SIZE;
  if (s < 5200 || s > 2 * SIZE - 5200) return mine ? 'ownBase' : 'enemyBase';
  if (x < 2600 || y > SIZE - 2600) return 'top';
  if (y < 2600 || x > SIZE - 2600) return 'bot';
  if (Math.abs(x - y) < 1400) return 'mid';
  if (Math.abs(s - SIZE) < 2000) return 'river';
  return mine ? 'ownJungle' : 'enemyJungle';
}
const inEnemyHalf = (p, team) => !!p && (team === 100 ? p.x + p.y > SIZE + 2000 : p.x + p.y < SIZE - 2000);
/** Ramène toutes les parties au même côté (ta base en bas à gauche), sans inverser top et bot. */
const asBlue = (p, team) => (team === 100 ? [p.x, p.y] : [SIZE - p.y, SIZE - p.x]);

/** Objectifs épiques ; les larves du Néant prises ensemble comptent pour un seul objectif. */
function epicList(ev, teamOf) {
  const out = [];
  for (const e of ev) {
    if (e.type !== 'ELITE_MONSTER_KILL' || !EPIC[e.monsterType]) continue;
    const same = e.monsterType === 'HORDE' && out.find((x) => x.monsterType === 'HORDE' && teamOf[x.killerId] === teamOf[e.killerId] && e.timestamp - x.timestamp < 120000);
    if (same) same.assistingParticipantIds = [...new Set([...same.assistingParticipantIds, e.killerId, ...(e.assistingParticipantIds || [])])];
    else out.push({ ...e, assistingParticipantIds: [...(e.assistingParticipantIds || [])] });
  }
  return out;
}
const near = (a, b, d) => !!a && !!b && Math.hypot(a.x - b.x, a.y - b.y) <= d;

/** Toutes les mesures d'un joueur. */
function measure(p, ctx) {
  const { g, frames, ev, teamOf, min } = ctx;
  const s = p.stats; const id = p.participantId;
  const side = (x) => x.stats.playerSubteamId || x.teamId; // Arena : petites équipes
  const team = g.participants.filter((x) => side(x) === side(p));
  const share = (k) => { const t = team.reduce((a, x) => a + (x.stats[k] || 0), 0); return t ? Math.round((100 * (s[k] || 0)) / t) : 0; };
  const cs = (s.totalMinionsKilled || 0) + (s.neutralMinionsKilled || 0);
  const kills = team.reduce((a, x) => a + (x.stats.kills || 0), 0);
  const m = {
    kills: s.kills, deaths: s.deaths, assists: s.assists, kda: r1((s.kills + s.assists) / Math.max(1, s.deaths)),
    cs, csMin: r1(cs / min), goldMin: Math.round(s.goldEarned / min), goldShare: share('goldEarned'),
    dmgMin: Math.round((s.totalDamageDealtToChampions || 0) / min), dmgShare: share('totalDamageDealtToChampions'),
    dmgPerGold: s.goldEarned ? r2((s.totalDamageDealtToChampions || 0) / s.goldEarned) : 0,
    kp: kills ? Math.round((100 * (s.kills + s.assists)) / kills) : 0,
    tankShare: share('totalDamageTaken'), mitigMin: Math.round((s.damageSelfMitigated || 0) / min), ccMin: r1((s.timeCCingOthers || 0) / min),
    visionMin: r2((s.visionScore || 0) / min), controlWards: s.visionWardsBoughtInGame || 0, wards: s.wardsPlaced || 0, wardsKilled: s.wardsKilled || 0,
    turretDmg: s.damageDealtToTurrets || 0, objDmg: s.damageDealtToObjectives || 0, deathsMin: r2(s.deaths / min),
  };
  if (!frames.length) return m;
  const at = (n) => frames[n]?.participantFrames?.[id];
  const fcs = (f) => (f.minionsKilled || 0) + (f.jungleMinionsKilled || 0);
  for (const n of [5, 10, 15]) {
    const f = at(n); if (!f) continue;
    m[`cs${n}`] = fcs(f); m[`gold${n}`] = f.totalGold; m[`xp${n}`] = f.xp; m[`lvl${n}`] = f.level;
  }
  const six = frames.findIndex((f) => f.participantFrames?.[id]?.level >= 6);
  if (six > 0) m.lvl6 = six;
  const held = frames.slice(4).map((f) => f.participantFrames?.[id]?.currentGold).filter((x) => x != null);
  if (held.length) {
    m.held = Math.round(held.reduce((a, x) => a + x, 0) / held.length);
    m.heldHigh = Math.round((100 * held.filter((x) => x >= 1300).length) / held.length);
  }
  const enemy = (x) => teamOf[x] && teamOf[x] !== p.teamId;
  const by = (e) => e.killerId === id || (e.assistingParticipantIds || []).includes(id);
  const ks = ev.filter((e) => e.type === 'CHAMPION_KILL');
  const deaths = ks.filter((e) => e.victimId === id);
  const take = ks.filter((e) => by(e) && enemy(e.victimId));
  const { epics } = ctx;
  // Présent = a touché le monstre, a combattu à côté dans les 45 s, ou se trouvait à proximité au relevé le plus proche.
  const present = (e) => (e.assistingParticipantIds || []).includes(id)
    || ks.some((k) => (k.victimId === id || by(k)) && Math.abs(k.timestamp - e.timestamp) <= 45000 && near(k.position, e.position, 3500))
    || near(at(Math.round(e.timestamp / 60000))?.position, e.position, 3000);
  const ours = epics.filter((e) => teamOf[e.killerId] === p.teamId);
  const theirs = epics.filter((e) => enemy(e.killerId));
  const earlyTake = take.filter((e) => e.timestamp < EARLY);
  const lanes = { top: 0, mid: 0, bot: 0 };
  for (const e of earlyTake) { const z = zoneOf(e.position, p.teamId); if (z in lanes) lanes[z]++; }
  const attackers = (e) => (enemy(e.killerId) ? 1 : 0) + (e.assistingParticipantIds || []).filter(enemy).length;
  Object.assign(m, {
    earlyDeaths: deaths.filter((e) => e.timestamp < EARLY).length, earlyTake: earlyTake.length, lanes,
    firstTake: take.length ? r1(take[0].timestamp / 60000) : null,
    solo: deaths.filter((e) => attackers(e) === 1).length, outnumbered: deaths.filter((e) => attackers(e) >= 3).length,
    deep: deaths.filter((e) => inEnemyHalf(e.position, p.teamId)).length,
    epicTeam: ours.length, epicMe: ours.filter(by).length, epicLost: theirs.length,
    epicSeen: theirs.filter(present).length, epicRate: theirs.length ? Math.round((100 * theirs.filter(present).length) / theirs.length) : null,
    turrets: ev.filter((e) => e.type === 'BUILDING_KILL' && e.killerId === id).length,
  });
  return m;
}

/** Médiane des autres joueurs de la partie : la référence quand personne n'est ton adversaire direct. */
function fieldOf(parts, me, ctx) {
  const l = parts.filter((p) => p.participantId !== me).map((p) => measure(p, { ...ctx, frames: [] })); const out = {};
  for (const k of ['kp', 'deaths', 'dmgMin', 'dmgShare', 'goldMin', 'ccMin', 'tankShare']) { const v = l.map((m) => m[k]).sort((a, b) => a - b); if (v.length) out[k] = v[Math.floor((v.length - 1) / 2)]; }
  return out;
}

/** Tes morts face à celles de ton équipe et de l'équipe adverse, sur toute la partie et avant 14 min. */
function tollOf(parts, my, ev) {
  const sum = (l) => l.reduce((a, p) => a + (p.stats.deaths || 0), 0); const team = parts.filter((p) => p.teamId === my.teamId); const foe = parts.filter((p) => p.teamId !== my.teamId);
  const out = { me: my.stats.deaths || 0, team: sum(team), foe: sum(foe), more: team.filter((p) => (p.stats.deaths || 0) > (my.stats.deaths || 0)).length };
  if (ev.length) { const k = ev.filter((e) => e.type === 'CHAMPION_KILL' && e.timestamp < EARLY); const n = (l) => k.filter((e) => l.some((p) => p.participantId === e.victimId)).length; out.early = { me: n([my]), team: n(team), foe: n(foe) }; }
  return out;
}

/** Réduit une partie brute à l'essentiel. Aucun nom de joueur n'est conservé. */
function analyzeGame(g, timeline, me, data, items = null, live = null) {
  const parts = g.participants || [];
  const my = parts.find((p) => p.participantId === me);
  if (!my || g.gameDuration < 300 || my.stats.gameEndedInEarlySurrender) return null;
  if (g.gameType === 'CUSTOM_GAME' || (g.queueId >= 800 && g.queueId < 900)) return null;
  const s = my.stats;
  const mode = modes.of(g);
  const sr = g.mapId === 11 && parts.length === 10;
  const frames = (sr && timeline?.frames) || [];
  const teamOf = Object.fromEntries(parts.map((p) => [p.participantId, p.teamId]));
  const ev = frames.flatMap((f) => f.events || []).sort((a, b) => a.timestamp - b.timestamp);
  const ctx = { g, frames, ev, teamOf, min: g.gameDuration / 60, epics: epicList(ev, teamOf) };
  const ids = [0, 1, 2, 3, 4, 5].map((i) => canon(s[`item${i}`])).filter(Boolean);
  const info = ids.map((i) => items?.byId.get(i)).filter(Boolean);
  const taken = (s.physicalDamageTaken || 0) + (s.magicalDamageTaken || 0) + (s.trueDamageTaken || 0);
  const out = {
    gameId: g.gameId, date: g.gameCreation, duration: g.gameDuration, mapId: g.mapId, queueId: g.queueId, gameMode: g.gameMode, side: my.teamId,
    championId: my.championId, win: !!s.win, k: s.kills, d: s.deaths, a: s.assists,
    role: null, opponentId: null, events: [], curve: [], m: measure(my, ctx), opp: null, live,
    runes: s.perk0 ? { key: s.perk0, style: s.perkPrimaryStyle, sub: s.perkSubStyle } : null,
    build: {
      items: ids, done: info.filter((i) => i.done).length, armor: info.filter((i) => i.armor).length, mr: info.filter((i) => i.mr).length,
      phys: taken ? Math.round((100 * (s.physicalDamageTaken || 0)) / taken) : null, magic: taken ? Math.round((100 * (s.magicalDamageTaken || 0)) / taken) : null,
      tanky: (data.byId.get(my.championId)?.tank || 1) >= 2,
    },
  };
  if (parts.length === 10 && mode.key !== 'ARENA') { out.toll = tollOf(parts, my, ev); out.m.deathShare = out.toll.team ? r1((100 * out.toll.me) / out.toll.team) : 0; }
  if (!mode.lane) out.field = fieldOf(parts, me, ctx);
  if (mode.key === 'ARENA') out.place = s.subteamPlacement || null;
  if (!sr) return out;

  const roles = detectRoles(parts, frames, data);
  out.role = roles[me] || null;
  if (mode.lane) out.draft = draftOf(g, roles, (id) => frames[15]?.participantFrames?.[id]?.totalGold);
  const opp = parts.find((p) => p.teamId !== my.teamId && roles[p.participantId] === out.role);
  if (!out.role || !opp) return out;
  out.opponentId = opp.championId;
  out.opp = measure(opp, ctx);
  out.opp.deathShare = out.toll?.foe ? r1((100 * (opp.stats.deaths || 0)) / out.toll.foe) : 0;
  if (!frames.length) return out;

  const m = out.m; const o = out.opp;
  frames.forEach((f, n) => {
    const a = f.participantFrames?.[me]; const b = f.participantFrames?.[opp.participantId];
    if (a && b) out.curve.push([n, a.totalGold - b.totalGold]);
  });
  for (const n of [10, 15]) {
    if (m[`gold${n}`] == null || o[`gold${n}`] == null) continue;
    m[`csd${n}`] = m[`cs${n}`] - o[`cs${n}`]; m[`gd${n}`] = m[`gold${n}`] - o[`gold${n}`]; m[`xpd${n}`] = m[`xp${n}`] - o[`xp${n}`];
  }

  const champ = (id) => parts.find((p) => p.participantId === id)?.championId;
  const name = (id) => data.byId.get(champ(id))?.name;
  const enemy = (id) => teamOf[id] && teamOf[id] !== my.teamId;
  const { epics } = ctx;
  const lostEpics = epics.filter((e) => enemy(e.killerId));
  const lostTowers = ev.filter((e) => e.type === 'BUILDING_KILL' && e.teamId === my.teamId);
  const deaths = ev.filter((e) => e.type === 'CHAMPION_KILL' && e.victimId === me);
  const after = (list, t) => list.find((e) => e.timestamp > t && e.timestamp - t <= 45000);
  out.deaths = deaths.map((e) => {
    const obj = after(lostEpics, e.timestamp); const tower = after(lostTowers, e.timestamp);
    const foes = [e.killerId, ...(e.assistingParticipantIds || [])].filter(enemy);
    return {
      t: e.timestamp, zone: zoneOf(e.position, my.teamId), xy: e.position ? asBlue(e.position, my.teamId) : null, deep: inEnemyHalf(e.position, my.teamId),
      by: enemy(e.killerId) ? champ(e.killerId) : null, foes: foes.length, jungler: out.role !== 'JUNGLE' && foes.some((x) => roles[x] === 'JUNGLE'),
      obj: obj ? { n: EPIC[obj.monsterType], t: obj.timestamp } : null, tower: !!tower,
    };
  });
  out.takes = ev.filter((e) => e.type === 'CHAMPION_KILL' && enemy(e.victimId) && e.position && (e.killerId === me || (e.assistingParticipantIds || []).includes(me)))
    .map((e) => ({ t: e.timestamp, xy: asBlue(e.position, my.teamId) }));
  if (out.role === 'JUNGLE' && mode.lane) {
    const gc = { ev, frames, teamOf, roles, zone: zoneOf }; const slim = ({ pos, target, ...x }) => ({ ...x, xy: asBlue(pos, my.teamId), target: champ(target) });
    const a = ganksOf(me, gc);
    out.ganks = { me: a.list.map(slim), opp: ganksOf(opp.participantId, gc).list.map(slim), missed: a.missed.filter((x) => x.dist <= CLOSE).map(({ pos, ...x }) => ({ ...x, xy: asBlue(pos, my.teamId) })) };
  }
  m.gank = out.deaths.filter((d) => d.jungler && d.t < EARLY).length;
  m.costly = out.deaths.filter((d) => d.obj).length;
  m.towerLost = out.deaths.filter((d) => d.tower).length;

  // Pire passage de la partie : plus grosse perte d'or relative sur 4 minutes.
  let worst = null;
  for (let i = 0; i + 4 < out.curve.length; i++) {
    const loss = out.curve[i + 4][1] - out.curve[i][1];
    if (!worst || loss < worst.loss) worst = { from: out.curve[i][0], to: out.curve[i + 4][0], loss };
  }
  if (worst) {
    const inside = (t) => t >= worst.from * 60000 && t <= worst.to * 60000;
    out.worst = { ...worst, deaths: out.deaths.filter((d) => inside(d.t)).length, obj: lostEpics.filter((e) => inside(e.timestamp)).map((e) => EPIC[e.monsterType]) };
  }

  for (const e of ev) {
    if (e.type === 'CHAMPION_KILL' && e.victimId === me) out.events.push({ t: e.timestamp, k: 'death', x: `Mort${name(e.killerId) ? ` face à ${name(e.killerId)}` : ''}` });
    else if (e.type === 'CHAMPION_KILL' && e.killerId === me) out.events.push({ t: e.timestamp, k: 'kill', x: `Élimination de ${name(e.victimId)}` });
  }
  for (const e of epics) out.events.push({ t: e.timestamp, k: enemy(e.killerId) ? 'lost' : 'obj', x: `${EPIC[e.monsterType]} ${enemy(e.killerId) ? 'adverse' : 'pour ton équipe'}` });
  out.events.sort((a, b) => a.t - b.t);
  return out;
}

module.exports = { analyzeGame, zoneOf, asBlue, clock, r1, EARLY };
