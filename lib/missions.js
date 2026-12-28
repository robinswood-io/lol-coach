// Missions courtes affichées dans le bandeau : une à la fois, avec un délai, et la suivante démarre dès qu'une se termine.
// Uniquement mesurées sur TES données. L'état vit dans l'enregistrement de la partie (rec.mission), donc survit à une relance.
const { NORMS, rich, missionsFor } = require('./roles');
const { MODES } = require('./modes');
const PINK = 2055; // balise de contrôle
const FLASH = 8; // secondes d'affichage du résultat
const pinks = (rec) => rec.buys.filter(([, id]) => id === PINK).length;

// value : mesure actuelle ; un succès arrive dès value - base >= target, sauf `hold` (réussi à la fin du délai).
const KINDS = {
  spend: { sec: 150, title: () => 'Rentre dépenser ton or', tip: 'Finis ton camp ou ta vague, puis rentre sans détour.', live: true },
  control: { sec: 180, target: () => 1, value: pinks, title: () => 'Achète une balise de contrôle', tip: 'Elle coûte 75 or. Pose-la près du prochain objectif.' },
  survive: { sec: 180, hold: true, title: (n, sec) => `Reste en vie ${sec / 60 | 0} min${sec % 60 ? ` ${sec % 60}` : ''}`, tip: 'Compte qui peut arriver avant de t’engager.' },
  // Le jeu ne donne ton total que par dizaines : les cibles sont des totaux ronds, comparables au compteur en jeu.
  farm: { sec: 150, abs: true, target: ({ rec, avg }, ease) => rec.now.cs + 10 * Math.max(1, Math.round(((avg?.csMin || 5) * 2.5 * ease + 4.5) / 10)), value: (rec) => rec.now.cs, title: (n) => `Atteins ${n} sbires`, tip: 'Enchaîne camps et vagues sans temps mort.' },
  kp: { sec: 180, target: (ctx) => (modeOf(ctx).short ? 2 : 1), value: (rec) => rec.now.ka, title: (n) => (n > 1 ? `Participe à ${n} éliminations` : 'Participe à une élimination'), tip: 'Cherche un combat où un allié est déjà à portée.' },
  // Support : environ 5 points en 3 min dans tes parties. Proposée seulement si le jeu fait bien évoluer ce score.
  vision: { sec: 180, target: (ctx, ease) => Math.max(3, Math.round(5 * ease)), value: (rec) => rec.now.ward || 0, title: (n) => `Gagne ${n} points de vision`, tip: 'Pose tes balises vers le prochain objectif et détruis celles d’en face.' },
};
// Début de partie : paliers de farm calés sur tes bonnes parties et sur tes adversaires directs.
// Après 5 min, des pas de 10 : sur 20 parties, le retard se creuse entre 6 et 8 min, et un pas de 20 le montrait trop tard.
KINDS.pace = { ...KINDS.farm, live: true, target: ({ rec }) => rec.now.cs + (rec.now.t < 290 ? 20 : 10) };
const PACE_END = 600;
const START = 90; // premiers camps et premières vagues
const modeOf = (ctx) => ctx.mode || MODES.SR;
const refs = new WeakMap();
const NONE = [];
/** Sbires visés à 5 et 10 min pour ce rôle : ton meilleur quart, sans dépasser la médiane adverse. Sans assez de parties : médiane du rôle. */
function paceRef(games, role) {
  if (!role || role === 'UTILITY' || !NORMS[role]) return null;
  games ||= NONE;
  const memo = refs.get(games) || {}; refs.set(games, memo); if (role in memo) return memo[role];
  const l = games.filter((g) => g.role === role).slice(0, 20); const q = (v, p) => { const s = v.filter((x) => x != null).sort((a, b) => a - b); return s.length < 4 ? null : s[Math.floor(p * (s.length - 1))]; };
  const at = (k) => { const me = q(l.map((g) => g.m?.[k]), 0.75); const foe = q(l.map((g) => g.opp?.[k]), 0.5); return me == null ? null : Math.max(q(l.map((g) => g.m?.[k]), 0.5), Math.min(me, foe ?? me)); };
  const a = at('cs5'); const b = at('cs10');
  return (memo[role] = a > 0 && b > a ? { cs5: a, cs10: b } : { cs5: NORMS[role].cs5, cs10: NORMS[role].cs10 });
}
/** Moment où ce total devrait être atteint, sans jamais demander l'impossible si tu es en retard. */
function paceEnd(ref, cs, target, t) {
  const ideal = target <= ref.cs5 ? START + ((300 - START) * target) / ref.cs5 : 300 + (300 * (target - ref.cs5)) / (ref.cs10 - ref.cs5);
  return Math.round(Math.max(ideal, t + (0.75 * 300 * (target - cs)) / (ref.cs10 - ref.cs5)));
}
const scale = (r, ease) => { const f = ease < 1 ? 0.9 : ease > 1 ? 1.08 : 1; return { cs5: r.cs5 * f, cs10: r.cs10 * f }; };
const roleOf = (ctx) => ctx.rec.board?.role || ctx.role;
const classOf = (ctx) => { const me = ctx.rec.board?.me; return me && ctx.champs?.find((c) => c.name === me)?.classes[0]; };

// Difficulté selon ta réussite récente : plus facile si tu échoues presque toujours, plus dur si tu réussis presque toujours.
const easeOf = (ctx, id) => { const r = ctx.stats?.[id]?.rate; return r == null ? 1 : r >= 0.7 ? 1.15 : r <= 0.3 ? 0.8 : 1; };
// En ARAM, on se bat et on meurt bien plus souvent : délais divisés par deux.
const secOf = (ctx, id) => { const e = easeOf(ctx, id); return (KINDS[id].hold ? (e > 1 ? 240 : e < 1 ? 120 : 180) : KINDS[id].sec) * (modeOf(ctx).short ? 0.5 : 1); };

// Défaut récurrent -> mission qui le travaille.
const FIX = { earlyDeaths: 'survive', deaths: 'survive', costly: 'survive', solo: 'survive', outnumbered: 'survive', deep: 'survive', cs: 'farm', early: 'farm', kp: 'kp', contest: 'kp', dmg: 'kp' };

/** Prochaine mission selon la situation, puis celle faite il y a le plus longtemps. */
function choose(ctx, not) {
  const { rec, trends = [] } = ctx; const role = roleOf(ctx); const md = modeOf(ctx); const n = rec.now; const done = rec.mission?.done || [];
  const last = (id) => { for (let i = done.length - 1; i >= 0; i--) if (done[i].id === id) return done[i].t; return -1; };
  if (md.spend && n.gold >= rich(role) && not !== 'spend' && (last('spend') < 0 || n.t - last('spend') > 60)) return 'spend';
  const tier = done.filter((x) => x.id === 'pace').at(-1); const stuck = n.t < PACE_END && !!tier && !tier.ok && n.cs < tier.target;
  if (md.lane && !stuck && n.t < PACE_END - 30 && paceRef(ctx.games, role)) return 'pace';
  // Palier manqué : ne pas redemander le même total en boucle. On passe à autre chose jusqu'à ce qu'il soit atteint.
  const deaths = rec.samples.filter((x, i, s) => i && x[4] && !s[i - 1][4] && n.t - x[0] <= 240).length;
  if (!md.short && deaths >= 2 && not !== 'survive' && (last('survive') < 0 || n.t - last('survive') > 60)) return 'survive';
  if (md.control && n.t > 180 && not !== 'control' && !(rec.have?.[PINK]) && (last('control') < 0 || n.t - last('control') > (role === 'UTILITY' ? 300 : 480))) return 'control';
  // Tes défauts récurrents d'abord, puis l'ordre propre à ton rôle et à ta classe de champion.
  const mine = missionsFor(role, classOf(ctx), n.t < 840).filter((id) => (id !== 'farm' || md.farm) && (id !== 'vision' || md.control));
  const pref = [...new Set([...trends.map((x) => FIX[x.id]).filter((id) => mine.includes(id)), ...mine])];
  const ids = pref.filter((id) => id !== not && !(stuck && id === 'farm') && !(id === 'kp' && n.t < (md.short ? 60 : 180)) && !(id === 'vision' && !(n.ward > 0)));
  // Une mission souvent manquée revient plus vite.
  const turn = (id) => last(id) - (last(id) < 0 ? 0 : 150 * (1 - (ctx.stats?.[id]?.rate ?? 0.5)));
  return ids.sort((a, b) => turn(a) - turn(b) || pref.indexOf(a) - pref.indexOf(b))[0] || 'survive';
}

function start(ctx, id) {
  const { rec } = ctx; const k = KINDS[id]; const n = rec.now; const target = k.target?.(ctx, easeOf(ctx, id)) ?? null;
  // Survie manquée la dernière fois : un délai plus court, atteignable.
  const again = k.hold && rec.mission?.done.filter((x) => x.id === id).at(-1)?.ok === false; const span = again ? Math.min(secOf(ctx, id), modeOf(ctx).short ? 60 : 120) : secOf(ctx, id);
  const end = id === 'pace' ? paceEnd(scale(paceRef(ctx.games, roleOf(ctx)), easeOf(ctx, id)), n.cs, target, n.t) : n.t + span; const sec = end - n.t;
  return { id, target, title: k.title(target, sec), sec, start: n.t, end, base: k.value && !k.abs ? k.value(rec) : 0, gold: n.gold, deaths: n.deaths };
}

/** true : réussie, false : manquée, null : en cours. */
function result(m, rec) {
  const n = rec.now; const k = KINDS[m.id]; const late = n.t >= m.end;
  if (k.hold) return n.deaths > m.deaths ? false : late ? true : null;
  if (m.id === 'spend') return n.gold < 500 || n.gold <= m.gold - 800 ? true : late ? false : null;
  return k.value(rec) - m.base >= m.target ? true : late ? false : null;
}

/** À appeler après chaque relevé. */
function step(ctx) {
  const { rec } = ctx; const n = rec?.now; if (!n || n.t < 60) return;
  const s = rec.mission ||= { cur: null, done: [], t: n.t };
  const dt = Math.max(0, n.t - s.t); s.t = n.t;
  if (n.gold < rich(roleOf(ctx))) s.told = false; // l'alerte d'or n'interrompt qu'une fois, jusqu'à la prochaine dépense
  if (s.cur) {
    // Mort : le délai est suspendu, sauf pour les achats, possibles à la base.
    s.paused = n.dead && !KINDS[s.cur.id].live && !KINDS[s.cur.id].hold;
    if (s.paused) s.cur.end += dt;
    // L'or continue de monter sur le chemin du retour : la dépense se compte depuis le maximum atteint.
    if (s.cur.id === 'spend') s.cur.gold = Math.max(s.cur.gold, n.gold);
    const r = result(s.cur, rec);
    if (r === null) {
      // L'or passe devant : la mission en cours est abandonnée sans être comptée comme manquée.
      if (!n.dead && !s.told && s.cur.id !== 'spend' && choose(ctx) === 'spend') { s.cur = start(ctx, 'spend'); s.told = true; s.paused = false; }
      return;
    }
    s.done.push({ id: s.cur.id, title: s.cur.title, ok: r, t: n.t, target: s.cur.target }); s.cur = null; s.paused = false;
  }
  if (!n.dead) { s.cur = start(ctx, choose(ctx, s.done.at(-1)?.id)); if (s.cur.id === 'spend') s.told = true; }
}

/** Ce que le bandeau affiche. clock : temps de jeu à l'instant, en secondes. */
function view(ctx, clock) {
  const s = ctx.rec?.mission; if (!s) return null;
  const m = s.cur; const l = s.done.at(-1); const k = m && KINDS[m.id];
  const nid = choose(ctx, m ? m.id : l?.id);
  return {
    id: m?.id, nextId: nid, sec: m?.sec || k?.sec, label: m && k.abs ? `${m.target} sbires` : '', count: m && !k.abs && k.value && m.target > 1 ? `${Math.max(0, Math.min(m.target, k.value(ctx.rec) - m.base))}/${m.target}` : '',
    title: m?.title, tip: k?.tip, paused: !!s.paused,
    left: m ? Math.min(m.sec || k.sec, Math.max(0, m.end - (s.paused ? s.t : clock))) : null,
    state: m && k.value && m.target > 1 ? `${Math.max(0, Math.min(m.target, k.value(ctx.rec) - m.base))} sur ${m.target}` : '',
    next: KINDS[nid].title(KINDS[nid].target?.(ctx, easeOf(ctx, nid)), secOf(ctx, nid)),
    flash: l && clock - l.t < FLASH ? { id: l.id, ok: l.ok, title: l.title, won: s.done.filter((x) => x.ok).length, all: s.done.length } : null,
  };
}

module.exports = { step, view, choose, paceRef, paceEnd };
