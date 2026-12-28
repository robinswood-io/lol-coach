// Ganks envisageables en jungle, avant la fin de la phase de lanes.
// Le jeu ne donne aucune position : la note dit si la lane s'y prête, pas si l'adversaire est avancé en ce moment.
// C'est au joueur de le vérifier sur la mini-carte.
// Règle mesurée sur 29 parties, pour les deux junglers (211 passages près d'un laner adverse) : avec une lane en avance d'au moins 3
// et une cible peu mobile déjà morte une fois, le jungler obtient une élimination dans les 45 s 62 % du temps (16 sur 26), contre 35 % en général.
// L'ancienne règle (avance de 3, cible morte 2 fois, toute mobilité) donnait 52 % (17 sur 33) : écart encourageant mais échantillon petit.
// Le niveau de la cible, sa résistance et les contrôles alliés n'apportaient rien de régulier.
const { lanes, force } = require('./board');
const FROM = 150;
const TO = 14 * 60;
const GAP = 3;
const SLOW = 1; // mobilité maximale de la cible
const HOLD = 10; // secondes pendant lesquelles une nouvelle cible doit rester la meilleure avant d'être affichée
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/** Facilité à attraper une cible : peu mobile et fragile. */
const catchable = (p) => 0.8 * (3 - p.c.mobility) + 0.5 * (3 - p.c.tank);

/** Possible pour toi en ce moment ? */
function ready(rec) {
  const n = rec.now; return !n.dead && n.t >= FROM && n.t < TO && n.level >= 3 && (n.hp ?? 1) >= 0.55;
}

/** Toutes les cibles qui passent les seuils, la meilleure d'abord. */
function all({ rec, champs, role, mode, gankLanes }) {
  if (mode && !mode.gank) return [];
  const b = rec?.board; if (!b?.me || !rec.now || (b.role || role) !== 'JUNGLE' || !ready(rec)) return [];
  const of = (p) => champs.find((c) => c.name === p.name); const worth = (x) => (x ? Math.min(6, x.gap) + 10 * (gankLanes?.[x.lane] || 0) : -99);
  return lanes(b).map((l) => {
    const us = l.us.filter((p) => !p.dead); const them = l.them.filter((p) => !p.dead).map((p) => ({ ...p, c: of(p) })).filter((p) => p.c);
    // Sans allié vivant, sans cible, ou à un contre deux sur la lane : pas de gank.
    if (!us.length || !them.length || them.length > us.length || l.gap < GAP) return null;
    return them.filter((p) => p.d >= 1 && p.c.mobility <= SLOW).sort((x, y) => catchable(y) - catchable(x)).map((target) => ({ lane: l.lane, target, gap: l.gap }));
    // À avance proche, passe d'abord la lane où tes ganks réussissent le mieux : 10 points de réussite valent 1 point d'avance.
  }).filter(Boolean).sort((x, y) => worth(y[0]) - worth(x[0])).flat();
}

/** Meilleure lane à ganker, ou liste vide : [{ lane, target, gap }]. La plupart du temps, rien ne se détache. */
const options = (ctx) => all(ctx).slice(0, 1);

/** Cible affichée : gardée tant qu'elle reste valable, remplacée seulement par une cible qui tient HOLD secondes. Même réponse si rappelée au même instant. */
function pick(ctx) {
  const b = ctx.rec?.board; const l = all(ctx); if (!b || !ctx.rec.now) return [];
  const { t } = ctx.rec.now; const m = b.gank; const name = l[0]?.target.name || null;
  const kept = m?.shown && l.find((x) => x.target.name === m.shown); if (kept) return [kept];
  // Premier relevé de la partie ou relance : rien à stabiliser.
  if (!m) { b.gank = { shown: name, next: name, since: t }; return l.slice(0, 1); }
  m.shown = null; if (m.next !== name) { m.next = name; m.since = t; }
  if (!name || t - m.since < HOLD) return [];
  m.shown = name; return l.slice(0, 1);
}

module.exports = { options, pick, ready, catchable };
