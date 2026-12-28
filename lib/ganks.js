// Ganks d'un jungler avant 14 min, reconstitués après la partie.
// Riot donne la position exacte de chaque élimination, mais celle des joueurs une fois par minute seulement :
// les combats sont donc fiables, les passages sans élimination sont en partie manqués.
const END = 14 * 60000;
const FROM = 2 * 60000;
const LANE = { TOP: 'top', MIDDLE: 'mid', BOTTOM: 'bot', UTILITY: 'bot' };
const dist = (a, b) => (a && b ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity);
const uniq = (l) => [...new Set(l)];

/** Éliminations proches dans le temps et l'espace = un seul combat. */
function fights(ev) {
  const out = [];
  for (const e of ev) {
    if (e.type !== 'CHAMPION_KILL' || e.timestamp >= END || !e.position) continue;
    const f = out.find((x) => e.timestamp - x.to <= 25000 && dist(x.at, e.position) <= 3500);
    if (f) { f.to = e.timestamp; f.at = e.position; f.kills.push(e); } else out.push({ from: e.timestamp, to: e.timestamp, at: e.position, start: e.position, kills: [e] });
  }
  return out;
}
const cast = (e) => [e.killerId, ...(e.assistingParticipantIds || [])].filter(Boolean);

/** Position estimée entre deux relevés. Une mort entre les deux la rend inutilisable : null. */
function where(frames, id, t, ev) {
  const i = Math.floor(t / 60000); const a = frames[i]?.participantFrames?.[id]?.position; const b = frames[i + 1]?.participantFrames?.[id]?.position;
  if (!a) return null;
  if (ev.some((e) => e.type === 'CHAMPION_KILL' && e.victimId === id && e.timestamp > t - 30000 && e.timestamp <= (i + 1) * 60000 + 1000)) return null;
  const k = b ? (t - i * 60000) / 60000 : 0; return b ? { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k } : a;
}

/** Forces d'une lane juste avant t, comme sur le tableau des scores : écart = tes alliés moins ceux d'en face. */
function laneState(lane, team, t, { ev, teamOf, roles, frames }) {
  const ids = Object.keys(roles).map(Number).filter((i) => LANE[roles[i]] === lane); const f = {}; const d = {}; for (const i of ids) { f[i] = 0; d[i] = 0; }
  for (const e of ev) {
    if (e.type !== 'CHAMPION_KILL' || e.timestamp >= t) continue;
    if (e.killerId in f) f[e.killerId]++; if (e.victimId in f) { f[e.victimId]--; d[e.victimId]++; }
    for (const a of e.assistingParticipantIds || []) if (a in f) f[a] += 0.4;
  }
  const sum = (own, g) => ids.filter((i) => (teamOf[i] === team) === own).reduce((s, i) => s + g(i), 0); const gold = (i) => frames[Math.floor(t / 60000)]?.participantFrames?.[i]?.totalGold || 0;
  return { gap: Math.round(10 * (sum(true, (i) => f[i]) - sum(false, (i) => f[i]))) / 10, gold: sum(true, gold) - sum(false, gold), deaths: Math.max(0, ...ids.filter((i) => teamOf[i] !== team).map((i) => d[i])) };
}

/**
 * { list, missed } pour le jungler `id`. list : { t, lane, res, pos, target, us, them, gap, gold }.
 * res : win (élimination sans y mourir), trade (élimination et mort), lost (mort seule), none (passage sans résultat).
 * missed : combats de tes lanes livrés sans toi alors que tu étais vivant, avec ta distance estimée.
 */
function ganksOf(id, ctx) {
  const { ev, frames, teamOf, roles, zone } = ctx; const team = teamOf[id]; const list = []; const missed = [];
  const all = fights(ev); const laneAt = (p) => { const z = zone(p, team); return ['top', 'mid', 'bot', 'river'].includes(z) ? z : null; };
  for (const f of all) {
    if (f.from < FROM) continue;
    const who = uniq(f.kills.flatMap((e) => [...cast(e), e.victimId])); const foes = who.filter((i) => teamOf[i] !== team); const mates = who.filter((i) => teamOf[i] === team);
    const laners = foes.filter((i) => LANE[roles[i]]); const spot = laneAt(f.start); if (!spot || !laners.length) continue;
    // Un combat dans la rivière compte pour la lane dont les joueurs y participent le plus.
    const votes = {}; for (const i of who) if (LANE[roles[i]]) votes[LANE[roles[i]]] = (votes[LANE[roles[i]]] || 0) + 1;
    const lane = spot === 'river' ? Object.entries(votes).sort((a, b) => b[1] - a[1])[0][0] : spot;
    const takes = f.kills.filter((e) => teamOf[e.victimId] !== team && cast(e).includes(id)); const died = f.kills.some((e) => e.victimId === id);
    const base = { t: f.from, lane, pos: f.start, us: mates.length, them: foes.length, ...laneState(lane, team, f.from, ctx) };
    if (takes.length || died) { list.push({ ...base, res: takes.length ? (died ? 'trade' : 'win') : 'lost', n: takes.length, target: takes[0]?.victimId ?? laners[0], us: Math.max(1, mates.length) }); continue; }
    if (!mates.some((i) => LANE[roles[i]])) continue;
    const me = where(frames, id, f.from, ev); if (!me) continue;
    const got = f.kills.filter((e) => teamOf[e.victimId] !== team).length;
    missed.push({ t: f.from, lane, pos: f.start, dist: Math.round(dist(me, f.start)), got, lost: f.kills.length - got, foe: foes.some((i) => roles[i] === 'JUNGLE') });
  }
  // Passages vus au relevé de chaque minute, sans combat autour.
  for (let m = 3; m < 14 && m < frames.length; m++) {
    const P = frames[m].participantFrames || {}; const at = P[id]?.position; const t = m * 60000; const lane = at && laneAt(at); if (!lane || lane === 'river') continue;
    if (list.some((g) => Math.abs(g.t - t) < 60000 || (g.res === 'none' && g.lane === lane && t - g.t <= 60000))) continue;
    const foe = Object.keys(roles).map(Number).filter((i) => teamOf[i] !== team && LANE[roles[i]] === lane).map((i) => [i, dist(P[i]?.position, at)]).sort((a, b) => a[1] - b[1])[0];
    if (foe?.[1] <= 2500) list.push({ t, lane, pos: at, res: 'none', n: 0, target: foe[0], us: 0, them: 0, ...laneState(lane, team, t, ctx) });
  }
  return { list: list.sort((a, b) => a.t - b.t), missed };
}

const SURE = 8; // ganks fictifs à la moyenne : une lane peu gankée ne fait pas de tendance
/** Bilan sur plusieurs parties : toi, les junglers affrontés, tes lanes et l'état de la lane à ton arrivée. */
function summary(games) {
  const l = games.filter((g) => g.ganks); if (l.length < 4) return null;
  const sum = (a) => ({ n: a.length, win: a.filter((x) => x.res === 'win').length, died: a.filter((x) => x.res === 'lost' || x.res === 'trade').length });
  const side = (k) => { const a = l.flatMap((g) => g.ganks[k]); return { ...sum(a), per: a.length / l.length, wins: sum(a).win / l.length, early: a.filter((x) => x.t < 6 * 60000 && x.res === 'win').length / l.length }; };
  const mine = l.flatMap((g) => g.ganks.me); const avg = mine.length ? sum(mine).win / mine.length : 0;
  const lanes = ['top', 'mid', 'bot'].map((lane) => { const s = sum(mine.filter((x) => x.lane === lane)); return { lane, ...s, rate: (s.win + SURE * avg) / (s.n + SURE) }; });
  const fight = mine.filter((x) => x.res !== 'none');
  return {
    games: l.length, me: side('me'), opp: side('opp'), avg, lanes,
    ahead: sum(mine.filter((x) => x.gap >= 1)), even: sum(mine.filter((x) => x.gap > -1 && x.gap < 1)), behind: sum(mine.filter((x) => x.gap <= -1)),
    fewer: sum(fight.filter((x) => x.them > x.us)), equal: sum(fight.filter((x) => x.them <= x.us)),
    missed: l.reduce((s, g) => s + g.ganks.missed.length, 0) / l.length,
  };
}

module.exports = { summary, ganksOf, laneState, fights, where, LANE, END };
