// Historique des LP en classée solo/duo. League ne donne que le rang du moment : chaque changement est noté ici, sur ce PC, et rien n'est reconstitué.
const TIERS = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND'];
const APEX = new Set(['MASTER', 'GRANDMASTER', 'CHALLENGER']); // plus de division, les LP s'ajoutent sans limite
const DIVISIONS = ['IV', 'III', 'II', 'I'];
const TOP = TIERS.length * 400;
const QUEUE = 420; // classée solo/duo
const SLACK = 60000; // écart toléré entre la fin d'une partie et le relevé
const MIN = { gain: 3, need: 5 }; // parties nécessaires pour une moyenne, puis pour le taux de victoire à tenir

/** Place sur l'échelle, 100 LP par division, pour tracer et soustraire. null si le rang est illisible. */
function height(p) {
  if (!Number.isFinite(p?.lp)) return null; if (APEX.has(p.tier)) return TOP + p.lp;
  const t = TIERS.indexOf(p.tier); const d = DIVISIONS.indexOf(p.division); return t < 0 || d < 0 ? null : 400 * t + 100 * d + p.lp;
}

/** Note le rang s'il a changé. rank : { tier, division, lp, wins, losses }. Vrai si le journal a changé. */
function note(log, rank, at) {
  const h = height(rank); if (h == null || !Number.isInteger(rank.wins) || !Number.isInteger(rank.losses)) return false;
  const p = { at, tier: rank.tier, division: APEX.has(rank.tier) ? null : rank.division, lp: rank.lp, w: rank.wins, l: rank.losses };
  const last = log[log.length - 1]; const prev = log[log.length - 2]; const same = (a, b) => a.w === b.w && a.l === b.l;
  if (last && same(last, p)) {
    if (height(last) === h) return false;
    // La partie avait été comptée avant ses LP : c'est le même changement.
    if (prev && !same(prev, last) && height(prev) === height(last)) { log[log.length - 1] = { ...p, at: last.at }; return true; }
  }
  log.push(p); return true;
}

const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;

/** Saison en cours, prête à afficher. games : parties analysées, pour nommer celle de chaque changement. */
function view(log, games) {
  // Moins de victoires ou de défaites qu'avant : une nouvelle saison a commencé.
  let from = 0; for (let i = 1; i < log.length; i++) if (log[i].w < log[i - 1].w || log[i].l < log[i - 1].l) from = i;
  const season = log.slice(from); if (!season.length) return null;
  const solo = games.filter((g) => g.queueId === QUEUE); const end = (g) => g.date + 1000 * (g.duration || 0);
  const points = season.map((p, i) => {
    const a = season[i - 1]; const x = { ...p, v: height(p) }; if (!a) return x;
    Object.assign(x, { d: x.v - height(a), won: p.w - a.w, lost: p.l - a.l });
    if (x.won + x.lost === 1) { const g = solo.filter((y) => !!y.win === (x.won === 1) && end(y) > a.at - SLACK && y.date < p.at).sort((m, n) => end(n) - end(m))[0]; if (g) { x.gameId = g.gameId; x.championId = g.championId; } }
    return x;
  });
  const steps = points.slice(1); const one = (k) => steps.filter((x) => x[k] === 1 && x.won + x.lost === 1);
  // Une défaite arrêtée à 0 LP, ou suivie d'une rétrogradation, ne dit pas ce que coûte une défaite ordinaire.
  const ups = one('won').map((x) => x.d); const downs = one('lost').filter((x) => x.lp > 0 && x.d > -100 && Math.floor(x.v / 100) === Math.floor((x.v - x.d) / 100)).map((x) => -x.d);
  const gain = ups.length >= MIN.gain ? mean(ups) : null; const loss = downs.length >= MIN.gain ? mean(downs) : null; const now = points[points.length - 1];
  const left = now.v < TOP ? 100 - now.lp : null; const up = left == null ? null : now.v - now.lp + 100;
  return {
    points, total: now.v - points[0].v, won: now.w - points[0].w, lost: now.l - points[0].l, gain, loss,
    need: ups.length >= MIN.need && downs.length >= MIN.need && gain + loss > 0 ? loss / (gain + loss) : null,
    next: up == null ? null : { tier: up >= TOP ? 'MASTER' : TIERS[Math.floor(up / 400)], division: up >= TOP ? null : DIVISIONS[Math.floor((up % 400) / 100)], lp: left, wins: gain > 0 ? Math.ceil(left / gain) : null },
  };
}

module.exports = { height, note, view };
