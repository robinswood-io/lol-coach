// Conseils par partie et profil sur les dernières parties.
// La référence est la moyenne de TES adversaires directs (même rôle, même niveau, mêmes parties).
const { clock, r1, EARLY } = require('./analyze');

const { NORMS, KP, DMG } = require('./roles');
const ganks = require('./ganks');

// Repli tant qu'il y a moins de 8 parties au même rôle : médianes mesurées (lib/roles.js).
const FALLBACK = { ...NORMS, JUNGLE: { ...NORMS.JUNGLE, epicRate: 45 } };
const OPP = { TOP: 'tops', JUNGLE: 'junglers', MIDDLE: 'mids', BOTTOM: 'ADC', UTILITY: 'supports' };
const ZONE = {
  ownBase: 'dans ta base', enemyBase: 'dans la base adverse', top: 'sur la lane du haut', mid: 'au milieu', bot: 'sur la lane du bas',
  river: 'dans la rivière', ownJungle: 'dans ta jungle', enemyJungle: 'dans la jungle adverse',
};
const MIN_REF = 8;
const LANES = { top: 'en haut', mid: 'au milieu', bot: 'en bas' };

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const fr = (x, d = 1) => x.toLocaleString('fr-FR', { maximumFractionDigits: d });
const sg = (x) => (x < 0 ? '−' : x > 0 ? '+' : '') + fr(Math.abs(x), 0);
const pl = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
const values = (games, side, k) => games.map((g) => g[side]?.[k]).filter((x) => typeof x === 'number');

// Part habituelle des morts de l'équipe selon le rôle : médianes des joueurs de 27 parties. Le jungler meurt un peu moins que les autres.
const DEATH_SHARE = { TOP: 21, JUNGLE: 16, MIDDLE: 18, BOTTOM: 22, UTILITY: 21 };
/** Tes morts en perspective : ta part dans l'équipe, et l'équipe face à l'adversaire. ratio > 1 : plus que la part habituelle du rôle. */
function perspective(t, role) {
  if (!t) return null; const norm = DEATH_SHARE[role] || 20; const share = t.team ? (100 * t.me) / t.team : 0; const ratio = share / norm;
  // Sur très peu de morts, une part ne veut rien dire.
  const you = t.team < 8 ? 'even' : ratio >= 1.25 && t.me >= 4 ? 'more' : ratio <= 0.75 ? 'less' : 'even';
  const side = t.team >= 1.3 * t.foe && t.team - t.foe >= 6 ? 'behind' : t.foe >= 1.3 * t.team && t.foe - t.team >= 6 ? 'ahead' : 'even';
  return { ...t, share: Math.round(share), norm, ratio, you, side };
}
/** Un défaut de survie pèse moins quand toute l'équipe meurt autant, et plus quand tu te détaches. */
const weigh = (me, team, role) => (team >= 5 ? Math.max(0.5, Math.min(1.4, (100 * me) / team / (DEATH_SHARE[role] || 20))) : 1);

// Part des éliminations de l'équipe auxquelles un jungler participe, avant et après 14 min : junglers adverses de 41 parties.
const JG_KP = { early: 39, late: 51, gap: 0.25, min: 4 };
/** Ta présence avant et après 14 min, en pourcentage. weak : la période où tu es le plus loin de l'habitude ; null si les deux se valent. */
function presence(g) {
  const e = g.toll?.early?.foe; const l = g.toll?.foe - e; if (!g.takes || !(e >= JG_KP.min) || !(l >= JG_KP.min)) return null;
  const n = g.takes.filter((x) => x.t < EARLY).length; const share = (a, b) => Math.min(100, Math.round((100 * a) / b)); const early = share(n, e); const late = share(g.takes.length - n, l);
  const d = late / JG_KP.late - early / JG_KP.early; return { early, late, weak: d >= JG_KP.gap ? 'early' : d <= -JG_KP.gap ? 'late' : null };
}
const JG_TIP = {
  early: 'C’est surtout en début de partie que tu aides peu tes lanes : prévois un gank à la fin de chaque clear, vers la lane où l’adversaire est le plus avancé.',
  late: 'C’est surtout après 14 min que tu es moins présent : reste à portée de ton équipe entre deux camps.',
  even: 'À la fin de chaque camp, regarde où se trouvent tes alliés : si un combat se prépare à portée, il passe avant le camp suivant.',
};

/** Objets de fin de partie face aux dégâts réellement subis. */
function adapt(g, add) {
  const b = g.build;
  if (b?.tanky && b.done >= 2) {
    if (b.phys >= 60 && !b.armor) add(3, 'build', 'Objets mal adaptés à l’adversaire', `${b.phys} % des dégâts que tu subis sont physiques et tu finis sans objet d’armure.`, 'Regarde le tableau des scores avant ton deuxième objet et réponds à l’adversaire le plus en avance.');
    if (b.magic >= 55 && !b.mr) add(3, 'build', 'Objets mal adaptés à l’adversaire', `${b.magic} % des dégâts que tu subis sont magiques et tu finis sans résistance magique.`, 'Regarde le tableau des scores avant ton deuxième objet et réponds à l’adversaire le plus en avance.');
  }
}

/**
 * Conseils quand il n'y a pas d'adversaire direct (ARAM, URF) : la référence est la médiane des autres joueurs de la partie.
 * Les seuils sont des choix de l'application.
 */
function adviseField(g, champ, mode) {
  const bad = []; const good = []; const m = g.m; const f = g.field; if (!f || mode.key === 'ARENA') return { bad, good };
  const add = (l, sev, id, title, fact, tip) => l.push({ sev, id, title, fact, tip }); const ref = (k, d = 0, u = '') => `les autres joueurs de la partie : ${fr(f[k], d)}${u}`;
  if (m.deaths >= 6 && m.deaths >= f.deaths + 3) add(bad, (m.deaths - f.deaths) * 0.8, 'deaths', 'Trop de morts au total', `${m.deaths} morts (${ref('deaths')}).`, mode.short ? 'Après ta réapparition, attends que tes alliés soient revenus avant d’engager : une mort isolée laisse les autres en infériorité.' : 'Après chaque mort, rejoins un allié avant de reprendre un combat.');
  else if (m.deaths <= f.deaths - 3) add(good, 2, 'deaths', 'Peu de morts', `${m.deaths} morts (${ref('deaths')}).`);
  if (m.kp <= f.kp - 12) add(bad, (f.kp - m.kp) / 6, 'kp', 'Peu présent dans les combats', `Tu participes à ${m.kp} % des éliminations (${ref('kp', 0, ' %')}).`, mode.short ? 'Reste à portée de sort de ton équipe, et ne pars chercher un bonus de soin que si elle est à l’abri.' : 'Rejoins le combat le plus proche dès que ta vague est poussée.');
  else if (m.kp >= f.kp + 10) add(good, (m.kp - f.kp) / 6, 'kp', 'Très présent dans les combats', `${m.kp} % de participation (${ref('kp', 0, ' %')}).`);
  const light = g.build?.tanky || champ?.classes?.[0] === 'support';
  if (!light && m.dmgMin < 0.7 * f.dmgMin) add(bad, 5 * (1 - m.dmgMin / f.dmgMin), 'dmg', 'Peu de dégâts infligés', `${fr(m.dmgMin, 0)} dégâts par minute (${ref('dmgMin')}).`, DMG[champ?.classes?.[0]] || DMG.marksman);
  else if (m.dmgMin >= 1.3 * f.dmgMin) add(good, 3 * (m.dmgMin / f.dmgMin - 1), 'dmg', 'Gros impact en dégâts', `${fr(m.dmgMin, 0)} dégâts par minute (${ref('dmgMin')}).`);
  adapt(g, (...a) => add(bad, ...a));
  const by = (p, q) => q.sev - p.sev; return { bad: bad.sort(by), good: good.sort(by) };
}

/** Conseils pour une partie. `history` = tes autres parties au même rôle ; `champ` = champion joué, pour adapter à sa classe. */
function advise(g, history, champ) {
  const bad = []; const good = [];
  const F = FALLBACK[g.role]; const m = g.m; const o = g.opp;
  if (!F || !o || !g.build) return { bad, good }; // sans `build` : ancienne analyse, pas encore recalculée
  const jg = g.role === 'JUNGLE'; const sup = g.role === 'UTILITY'; const min = g.duration / 60;
  const who = jg ? 'le jungler adverse' : 'ton adversaire direct';
  const add = (l, sev, id, title, fact, tip) => l.push({ sev, id, title, fact, tip });
  const usual = (k) => { const v = values(history, 'm', k); return v.length >= 4 ? mean(v) : null; };
  const ref = (k) => { const v = values(history, 'opp', k); return v.length >= MIN_REF ? { v: mean(v), real: true } : { v: F[k], real: false }; };
  /** Phrase de comparaison : adversaire du jour, moyenne des adversaires, ta moyenne. */
  const compare = (k, d, unit = '') => {
    const R = ref(k); const u = usual(k); const out = [`${who} : ${fr(o[k], d)}${unit}`];
    if (R.real) out.push(`${OPP[g.role]} que tu affrontes : ${fr(R.v, d)}${unit} en moyenne`);
    if (u != null) out.push(`toi d’habitude : ${fr(u, d)}${unit}`);
    return ` (${out.join(' ; ')})`;
  };
  const low = (k, tol) => { const R = ref(k); return R.v != null && m[k] < R.v * (1 - tol) ? (R.v - m[k]) / R.v : 0; };
  const high = (k, tol) => { const R = ref(k); return R.v != null && m[k] > R.v * (1 + tol) ? (m[k] - R.v) / R.v : 0; };
  let x;

  if (!sup) {
    if ((x = low('csMin', 0.12))) {
      const early = m.csd10 != null && m.csd10 <= -8;
      add(bad, x * 12, 'cs', 'Farm trop faible', `${fr(m.csMin)} sbires/min${compare('csMin', 1)}.${early ? ` Le retard se crée tôt : ${sg(m.csd10)} à 10 min.` : m.csd15 != null && m.csd15 > -5 ? ' Tu es à égalité à 15 min : le retard se crée ensuite.' : ''}`,
        jg ? (early ? 'Termine ton premier clear avant de chercher un gank, puis reviens sur tes camps dès qu’ils réapparaissent.' : 'Après 15 min, prends les camps et la vague la plus proche entre deux objectifs au lieu d’attendre en groupe.')
          : (early ? 'Vise d’abord les sbires sous tourelle et ceux à distance : 7 sur 10 par vague suffit à rattraper l’écart.' : 'Après la phase de lane, récupère une vague latérale avant chaque regroupement.'));
    } else if ((x = high('csMin', 0.08))) add(good, x * 10, 'cs', 'Bon farm', `${fr(m.csMin)} sbires/min${compare('csMin', 1)}.`);
  }

  if (m.gd10 != null) {
    if (m.gd10 <= -400) add(bad, Math.min(7, -m.gd10 / 200), 'early', 'Début de partie perdu', `${sg(m.gd10)} or, ${sg(m.csd10)} sbires et ${sg(m.xpd10)} d’expérience à 10 min face ${jg ? 'au jungler adverse' : 'à ton adversaire direct'}. Avant 14 min : ${pl(m.earlyTake, 'élimination')} ou assistance${m.earlyTake > 1 ? 's' : ''} contre ${o.earlyTake} pour lui, ${pl(m.earlyDeaths, 'mort')} contre ${o.earlyDeaths}.`,
      m.earlyDeaths > o.earlyDeaths ? 'Tes morts pèsent plus que ton farm ici : abandonne un combat dès que tu perds l’avantage du nombre ou des points de vie.'
        : m.csd10 <= -10 ? (jg ? 'L’écart vient surtout des camps : évite les longs trajets sans gank réussi.' : 'L’écart vient surtout des sbires : échange des coups quand l’adversaire va en chercher un.')
          : (jg ? 'L’écart vient des ganks réussis par l’autre jungler : suis son côté de la carte et réponds sur le côté opposé.' : 'L’écart vient des éliminations autour de ta lane : recule quand leur jungler n’est pas visible.'));
    else if (m.gd10 >= 400) add(good, m.gd10 / 250, 'early', jg ? 'Meilleur départ que le jungler adverse' : 'Lane gagnée', `${sg(m.gd10)} or et ${sg(m.csd10)} sbires à 10 min.`);
  }
  if (g.worst && g.worst.loss <= -900) {
    const why = [g.worst.deaths && pl(g.worst.deaths, 'mort'), g.worst.obj.length && `${g.worst.obj.join(', ')} pour l’adversaire`].filter(Boolean);
    add(bad, Math.min(6, -g.worst.loss / 350), 'swing', 'Le moment où la partie t’échappe', `Entre ${g.worst.from} et ${g.worst.to} min, tu perds ${-g.worst.loss} or sur ${who}${why.length ? ` : ${why.join(', ')}` : ', sans mort de ta part'}.`,
      g.worst.deaths >= 2 ? 'Regarde ces 4 minutes en rediffusion : après la première mort, attends ton équipe avant de reprendre un combat.' : g.worst.deaths ? 'Regarde cette mort en rediffusion et demande-toi ce que tu savais de la position adverse.' : 'Regarde ce passage en rediffusion : cherche les camps, vagues ou combats où tu n’étais pas.');
  }

  const early = g.deaths?.filter((d) => d.t < EARLY) || []; const T = perspective(g.toll, g.role); const te = g.toll?.early;
  const mates = (n, team, foe) => ` Ton équipe : ${team} mort${team > 1 ? 's' : ''} en tout, soit ${Math.round((100 * n) / Math.max(1, team))} % pour toi ; en face : ${foe}.`;
  if (early.length >= 2) {
    const zones = top(early.map((d) => d.zone)); const jl = early.filter((d) => d.jungler).length;
    add(bad, (early.length * 1.3 + Math.max(0, early.length - o.earlyDeaths)) * (te ? weigh(te.me, te.team, g.role) : 1), 'earlyDeaths', 'Trop de morts avant 14 min',
      `${early.map((d) => `${clock(d.t)} ${ZONE[d.zone] || ''}${d.foes > 1 ? ` contre ${d.foes}` : ''}`.trim()).join(' ; ')}.${jl ? ` Leur jungler participe à ${jl}.` : ''}${te ? mates(te.me, te.team, te.foe) : ''}`,
      zones[0] === 'enemyJungle' ? 'N’entre dans la jungle adverse que si tes deux lanes proches peuvent arriver avant les leurs.'
        : zones[0] === 'ownJungle' ? 'Tu te fais envahir : place une balise à l’entrée de ta jungle et cède le camp si tu es seul contre plusieurs.'
          : jl ? 'Place une balise avant de pousser au-delà de la moitié de la lane, et recule quand leur jungler n’est pas visible.'
            : jg ? 'Avant un gank, compte les adversaires qui peuvent arriver. Si tu n’en vois pas deux, continue ton clear.' : 'Après une première mort, joue près de ta tourelle jusqu’à ton prochain objet.');
  }
  const late = g.deaths?.filter((d) => d.t >= EARLY) || [];
  const deep = late.filter((d) => d.deep);
  if (deep.length >= 2) add(bad, deep.length * 1.3, 'deep', 'Morts en territoire adverse', `${deep.length} de tes ${late.length} morts après 14 min : ${deep.map((d) => `${clock(d.t)} ${ZONE[d.zone]}`).join(' ; ')}.`, 'Passe la rivière seulement avec une vague poussée ou au moins deux alliés à côté de toi.');
  const alone = g.deaths?.filter((d) => d.foes >= 3) || [];
  // Mourir contre 3 adversaires est courant (environ une mort sur deux) : seul un excès net est signalé.
  if (alone.length >= 4 && alone.length / g.d >= 0.7) add(bad, alone.length * 0.9, 'outnumbered', 'Pris par plusieurs adversaires', `${alone.length} de tes ${g.d} morts impliquent au moins 3 adversaires (${alone.map((d) => clock(d.t)).join(', ')}).`, 'Avant d’engager, compte les adversaires visibles sur la carte : s’il en manque trois, attends.');
  if (m.solo >= 2) add(bad, m.solo * 1.1, 'solo', 'Duels perdus', `${m.solo} morts en un contre un.`, 'Avant un duel, vérifie trois choses : niveau, objets terminés et sort ultime adverse.');
  const costly = g.deaths?.filter((d) => d.obj) || [];
  if (costly.length >= 2) add(bad, costly.length * 1.8, 'costly', 'Morts juste avant un objectif', `${costly.map((d) => `mort à ${clock(d.t)}, ${d.obj.n} pour l’adversaire à ${clock(d.obj.t)}`).join(' ; ')}.`,
    jg ? 'Sans toi, ton équipe n’a plus de châtiment. Dans la minute avant un objectif, évite les combats isolés.' : 'Dans la minute avant un objectif, reste groupé : rentre à la base plus tôt et arrive en avance.');
  // Mourir autant que tout le monde dans une partie très meurtrière n'est pas un défaut personnel.
  if (g.d >= 6 && T?.you !== 'less' && (x = high('deathsMin', 0.35) || (T?.you === 'more' ? T.ratio - 1 : 0))) add(bad, Math.min(5, x * 4) * (T ? weigh(T.me, T.team, g.role) : 1), 'deaths', T?.you === 'even' && T.side === 'behind' ? 'Toute l’équipe est trop morte' : 'Trop de morts au total', `${g.d} morts, contre ${o.deaths} pour ${who}.${T ? mates(T.me, T.team, T.foe) : ''}`, 'Après chaque mort, attends d’avoir dépensé ton or et rejoint un allié avant de reprendre un combat.');
  else if (T?.you === 'less' && T.team >= 20) add(good, 2.2, 'deaths', 'Tu meurs moins que tes alliés', `${pl(g.d, 'mort')} sur les ${T.team} de ton équipe (${T.share} %, part habituelle à ce rôle : ${T.norm} %).`);
  else if (m.deathsMin <= 0.12 && !early.length) add(good, 2, 'deaths', 'Très peu de morts', `${pl(g.d, 'mort')} en ${Math.round(min)} min.`);

  if (jg && g.ganks) {
    const G = g.ganks; const few = G.me.filter((y) => y.res !== 'none' && y.them > y.us); const won = G.me.filter((y) => y.res === 'win').length; const his = G.opp.filter((y) => y.res === 'win').length;
    if (few.length >= 2) add(bad, 1.6 * few.length, 'gankFew', 'Combats de lane en infériorité', `${few.map((y) => `${clock(y.t)} ${LANES[y.lane]}, ${y.us} contre ${y.them}`).join(' ; ')}.`, 'Avant d’entrer, compte les adversaires visibles et ajoute leur jungler s’il a disparu. À un de moins, repars sur tes camps.');
    if (his - won >= 2) add(bad, 1.2 * (his - won), 'gankLess', 'Moins de ganks réussis que lui', `Avant 14 min : ${won} pour toi, ${his} pour le jungler adverse.${G.missed.length ? ` ${pl(G.missed.length, 'combat')} de tes lanes ${G.missed.length > 1 ? 'ont' : 'a'} eu lieu près de toi, sans toi.` : ''}`, 'À la fin de chaque camp, regarde la lane la plus proche. Si elle est en avance et que la cible est peu mobile, vas-y avant le camp suivant.');
    else if (won >= 3) add(good, won, 'gankLess', 'Ganks efficaces', `${won} ganks réussis sans y mourir avant 14 min, contre ${his} pour le jungler adverse.`);
  }
  const pr = jg ? presence(g) : null;
  if ((x = low('kp', 0.2))) add(bad, x * 7, 'kp', 'Peu présent dans les combats', `Tu participes à ${m.kp} % des éliminations${compare('kp', 0, ' %')}.${pr ? ` Avant 14 min : ${pr.early} % ; ensuite : ${pr.late} %.` : ''}`,
    jg ? JG_TIP[pr?.weak || 'even'] : KP[g.role]);
  else if ((x = high('kp', 0.15))) add(good, x * 6, 'kp', 'Très présent dans les combats', `${m.kp} % de participation aux éliminations.`);

  if (m.epicLost >= 3 && jg && (x = low('epicRate', 0.3))) add(bad, 1 + x * m.epicLost * 0.7, 'contest', 'Objectifs laissés sans dispute', `L’adversaire prend ${m.epicLost} objectifs et tu es près de ${m.epicSeen} seulement${ref('epicRate').real ? ` (${m.epicRate} % ; junglers que tu affrontes : ${fr(ref('epicRate').v, 0)} % en moyenne)` : ''}.`, 'Arrive 45 secondes avant l’apparition. Si tu ne peux pas le disputer, prends en échange ses camps ou une tourelle de l’autre côté.');
  else if (!jg && m.epicTeam >= 3 && m.epicMe / m.epicTeam < 0.35 && g.role !== 'TOP') add(bad, 2, 'contest', 'Absent des objectifs', `Présent sur ${m.epicMe} des ${m.epicTeam} objectifs pris par ton équipe.`, 'Commence à te déplacer 45 secondes avant l’apparition de l’objectif.');
  else if (jg && m.epicTeam > m.epicLost + 1) add(good, 2, 'contest', 'Objectifs bien contrôlés', `${m.epicTeam} pour ton équipe, ${m.epicLost} pour l’adversaire.`);

  if (m.controlWards === 0 && min >= 20) add(bad, 2.4, 'control', 'Aucune balise de contrôle', `0 achetée en ${Math.round(min)} min${o.controlWards ? `, contre ${o.controlWards} pour ${who}` : ''}.`, jg ? 'Achètes-en une dès ton premier ou deuxième retour à la base et pose-la à l’entrée du prochain objectif.' : sup ? 'C’est ton rôle qui en achète le plus : une dès le premier retour, puis à chaque retour où ton or le permet.' : 'Achètes-en une à ton premier ou deuxième retour et pose-la dans la rivière, côté où leur jungler peut arriver.');
  if ((x = low('visionMin', 0.25))) add(bad, x * 6, 'vision', 'Vision insuffisante', `Score de ${fr(m.visionMin, 2)}/min${compare('visionMin', 2)}, ${pl(m.wards, 'balise')} placée${m.wards > 1 ? 's' : ''} et ${m.wardsKilled} détruite${m.wardsKilled > 1 ? 's' : ''}.`, jg ? 'Passe à la lentille après ton premier retour et nettoie la zone de l’objectif avant qu’il apparaisse.' : sup ? 'Passe à la lentille dès que ton objet de support pose des balises, et prépare la zone de l’objectif une minute avant.' : 'Utilise ta relique dès qu’elle est disponible.');
  else if ((x = high('visionMin', 0.2))) add(good, x * 5, 'vision', 'Bonne vision', `Score de ${fr(m.visionMin, 2)}/min${compare('visionMin', 2)}.`);

  if (m.heldHigh >= 25 && m.heldHigh > (o.heldHigh || 0) + 8) add(bad, m.heldHigh / 14, 'held', 'Or gardé trop longtemps', `Tu as au moins 1 300 or non dépensé pendant ${m.heldHigh} % de la partie, contre ${o.heldHigh} % pour ${who}.`, 'Rentre dès que tu peux acheter ton prochain composant important, surtout avant un objectif.');
  const b = g.build; adapt(g, (...a) => add(bad, ...a));
  if (!sup && (x = low('dmgShare', b?.tanky ? 0.55 : 0.35))) add(bad, x * (b?.tanky ? 3 : 5), 'dmg', 'Peu de dégâts infligés', `${m.dmgShare} % des dégâts de l’équipe avec ${m.goldShare} % de l’or${compare('dmgShare', 0, ' %')}.`, DMG[b?.tanky ? 'tank' : champ?.classes?.[0]] || DMG.marksman);
  else if ((x = high('dmgShare', 0.3))) add(good, x * 5, 'dmg', 'Gros impact en dégâts', `${m.dmgShare} % des dégâts de l’équipe${compare('dmgShare', 0, ' %')}.`);
  if (g.live?.deadPct >= 12) add(bad, g.live.deadPct / 5, 'dead', 'Beaucoup de temps mort', `${Math.round(g.live.deadSec / 60)} min passées mort, soit ${fr(g.live.deadPct)} % de la partie.`, 'Plus la partie avance, plus une mort coûte cher : après 25 min, ne combats plus sans ton équipe.');

  const by = (p, q) => q.sev - p.sev;
  return { bad: bad.sort(by), good: good.sort(by) };
}

function top(list) {
  const n = {}; for (const x of list) if (x) n[x] = (n[x] || 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0] || [null, 0];
}

// Mesures comparées sur le profil. better : 1 = plus haut est mieux, -1 = plus bas est mieux, 0 = descriptif.
const TABLE = [
  ['Début de partie', [['cs5', 'Sbires à 5 min', 0, 1], ['cs10', 'Sbires à 10 min', 0, 1], ['lvl6', 'Niveau 6 atteint (min)', 1, -1], ['xp10', 'Expérience à 10 min', 0, 1], ['gold10', 'Or à 10 min', 0, 1], ['gold15', 'Or à 15 min', 0, 1], ['earlyTake', 'Éliminations et assistances avant 14 min', 1, 1], ['earlyDeaths', 'Morts avant 14 min', 1, -1]]],
  ['Économie', [['csMin', 'Sbires par minute', 1, 1], ['goldMin', 'Or par minute', 0, 1], ['held', 'Or non dépensé en moyenne', 0, -1], ['heldHigh', 'Temps avec 1 300 or ou plus (%)', 0, -1]]],
  ['Combat', [['kp', 'Participation aux éliminations (%)', 0, 1], ['deaths', 'Morts', 1, -1], ['deathShare', 'Part des morts de l’équipe (%)', 0, -1], ['solo', 'Morts en un contre un', 1, -1], ['outnumbered', 'Morts contre 3 adversaires ou plus', 1, -1], ['deep', 'Morts en territoire adverse', 1, -1], ['dmgMin', 'Dégâts par minute', 0, 1], ['dmgShare', 'Part des dégâts de l’équipe (%)', 0, 1], ['dmgPerGold', 'Dégâts par pièce d’or', 2, 1], ['tankShare', 'Part des dégâts subis de l’équipe (%)', 0, 0], ['ccMin', 'Contrôles infligés (s/min)', 1, 1]]],
  ['Carte et objectifs', [['visionMin', 'Score de vision par minute', 2, 1], ['controlWards', 'Balises de contrôle achetées', 1, 1], ['wards', 'Balises placées', 1, 1], ['wardsKilled', 'Balises détruites', 1, 1], ['epicMe', 'Objectifs pris avec ta participation', 1, 1], ['epicRate', 'Présence sur les objectifs adverses (%)', 0, 1], ['objDmg', 'Dégâts aux objectifs', 0, 1], ['turretDmg', 'Dégâts aux tourelles', 0, 1]]],
];

// Que faire quand une mesure est nettement en dessous de tes adversaires.
const TIPS = {
  goldMin: 'Conséquence des autres écarts : camps manqués, peu d’éliminations et de tourelles.', gold10: 'Suis un parcours fixe pour tes premiers camps ou vagues.', gold15: 'Suis un parcours fixe pour tes premiers camps ou vagues.',
  xp10: 'Évite les trajets sans camp, vague ni combat pendant les 10 premières minutes.', lvl6: 'Ne combats pas l’adversaire direct entre son niveau 6 et le tien.', cs10: 'Compte tes sbires à 10 min et note le total après chaque partie.', csMin: 'Remplis chaque temps mort avec un camp ou une vague.',
  kp: 'Regarde la carte à la fin de chaque camp ou vague et rejoins le combat le plus proche.', earlyTake: 'Prévois un gank ou un déplacement à la fin de chaque cycle.', earlyDeaths: 'Abandonne plus tôt les combats mal engagés.', deaths: 'Vise 5 morts au maximum.', deathShare: 'Quand ton équipe recule, recule avec elle : ne reste pas le dernier dans un combat perdu.', solo: 'Refuse les duels sans avantage de niveau ou d’objet.',
  visionMin: 'Passe à la lentille et nettoie la zone de l’objectif avant qu’il apparaisse.', controlWards: 'Achètes-en une à tes deux premiers retours à la base.', wards: 'Utilise ta relique dès qu’elle est disponible.', wardsKilled: 'Utilise la lentille près des objectifs.',
  turretDmg: 'Après un combat gagné, frappe la tourelle la plus proche avant de repartir.', objDmg: 'Enchaîne un objectif après chaque combat gagné.', epicMe: 'Déplace-toi 45 secondes avant l’apparition.', epicRate: 'Déplace-toi 45 secondes avant l’apparition.', heldHigh: 'Rentre dès que tu peux acheter ton prochain composant.', held: 'Rentre plus souvent pour dépenser ton or.',
};
const SAME = { gold10: 'gold', gold15: 'gold', xp10: 'gold', lvl6: 'gold', goldMin: 'gold', dmgMin: 'dmg', dmgShare: 'dmg', dmgPerGold: 'dmg', held: 'held', heldHigh: 'held', deaths: 'deaths', deathShare: 'deaths' };
const DAMAGE = ['dmgMin', 'dmgShare', 'dmgPerGold'];

/** Garde la mesure la plus nette de chaque famille, pour ne pas répéter cinq fois le même écart. */
function distinct(rows) {
  const seen = new Set();
  return rows.filter((r) => { const k = SAME[r.key] || r.key; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** Écart moyen par partie entre toi et ton adversaire direct, avec sa netteté (moyenne / erreur type). */
function gap(games, key, better) {
  const pairs = games.map((g) => [g.m?.[key], g.opp?.[key]]).filter(([a, b]) => typeof a === 'number' && typeof b === 'number');
  if (!pairs.length) return null;
  const d = pairs.map(([a, b]) => a - b); const avg = mean(d); const n = d.length;
  const sd = n > 1 ? Math.sqrt(d.reduce((s, x) => s + (x - avg) ** 2, 0) / (n - 1)) : 0;
  const net = n >= MIN_REF ? avg / Math.max(sd / Math.sqrt(n), 1e-9) : 0;
  return { me: mean(pairs.map((p) => p[0])), opp: mean(pairs.map((p) => p[1])), n, score: net * better, clear: better !== 0 && Math.abs(net) >= 2.2 };
}

/** Morts moyennes par partie : toi, un allié, un adversaire. */
function tollAvg(games) {
  const l = games.filter((g) => g.toll); if (l.length < 4) return null;
  const line = (a) => (a.length ? { n: a.length, me: mean(a.map((g) => g.toll.me)), ally: mean(a.map((g) => (g.toll.team - g.toll.me) / 4)), foe: mean(a.map((g) => g.toll.foe / 5)), opp: mean(a.map((g) => g.opp?.deaths ?? 0)), share: (100 * a.reduce((s, g) => s + g.toll.me, 0)) / Math.max(1, a.reduce((s, g) => s + g.toll.team, 0)) } : null);
  return { norm: DEATH_SHARE[l[0].role] || 20, all: line(l), win: line(l.filter((g) => g.win)), loss: line(l.filter((g) => !g.win)), most: l.filter((g) => perspective(g.toll, g.role).you === 'more').length };
}

/** Profil sur tes 20 dernières parties à ton rôle principal. */
function profile(all, byId) {
  const recent = all.filter((g) => g.role && g.opp && g.build).slice(0, 20);
  const role = top(recent.map((g) => g.role))[0];
  const games = recent.filter((g) => g.role === role);
  if (!games.length) return null;
  const table = TABLE.map(([title, rows]) => ({
    title,
    rows: rows.map(([key, label, d, better]) => ({ key, label, d, better, ...gap(games, key, better) })).filter((r) => r.n),
  }));
  const tanky = games.filter((g) => g.build?.tanky).length / games.length >= 0.6;
  // Avec des champions résistants, infliger moins de dégâts est attendu : ce n'est pas présenté comme un défaut.
  const clear = table.flatMap((t) => t.rows).filter((r) => r.clear && !(tanky && r.score < 0 && DAMAGE.includes(r.key))).map((r) => ({ ...r, tip: TIPS[r.key] }));

  const deaths = games.flatMap((g) => (g.deaths || []).map((d) => ({ ...d, win: g.win })));
  const count = (f) => deaths.filter(f).length;
  const zones = Object.keys(ZONE).map((z) => ({ zone: ZONE[z], n: count((d) => d.zone === z) })).filter((z) => z.n).sort((a, b) => b.n - a.n);
  const killers = {}; for (const d of deaths) if (d.by) killers[d.by] = (killers[d.by] || 0) + 1;

  const issues = {};
  for (const g of games) {
    for (const b of advise(g, games.filter((x) => x !== g), byId?.get(g.championId)).bad) {
      const c = (issues[b.id] ||= { id: b.id, title: b.title, n: 0, losses: 0, sev: 0, tips: {} });
      c.n++; c.sev += b.sev; if (!g.win) c.losses++; c.tips[b.tip] = (c.tips[b.tip] || 0) + 1;
    }
  }
  const items = Object.values(issues).filter((c) => c.n >= 3 && c.n / games.length >= 0.25 && c.id !== 'swing')
    .sort((a, b) => b.sev - a.sev).slice(0, 5)
    .map((c) => ({ id: c.id, title: c.title, n: c.n, losses: c.losses, tip: Object.entries(c.tips).sort((a, b) => b[1] - a[1])[0][0] }));

  const champs = {};
  for (const g of games) (champs[g.championId] ||= []).push(g);
  const avgOf = (l, k) => { const v = values(l, 'm', k); return v.length ? Math.round(10 * mean(v)) / 10 : null; };
  const form = games.length >= 10 ? ['csMin', 'kp', 'deaths', 'visionMin', 'gd15'].map((k) => ({ key: k, last: avgOf(games.slice(0, 5), k), before: avgOf(games.slice(5), k) })) : null;
  return {
    role, n: games.length, w: games.filter((g) => g.win).length, table, tanky,
    weak: distinct(clear.filter((r) => r.score < 0).sort((a, b) => a.score - b.score)).slice(0, 5),
    strong: distinct(clear.filter((r) => r.score > 0).sort((a, b) => b.score - a.score)).slice(0, 5),
    trends: { total: games.length, items },
    deaths: {
      total: deaths.length, zones, points: deaths.filter((d) => d.xy).map((d) => ({ xy: d.xy, t: d.t })),
      early: count((d) => d.t < EARLY), mid: count((d) => d.t >= EARLY && d.t < 25 * 60000), late: count((d) => d.t >= 25 * 60000),
      deep: count((d) => d.deep), outnumbered: count((d) => d.foes >= 3), solo: count((d) => d.foes === 1), objective: count((d) => d.obj), tower: count((d) => d.tower),
      killers: Object.entries(killers).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, n]) => ({ id: Number(id), n })),
    },
    toll: tollAvg(games), ganks: role === 'JUNGLE' ? ganks.summary(games) : null,
    champs: Object.entries(champs).map(([id, l]) => ({ id: Number(id), n: l.length, w: l.filter((g) => g.win).length, kda: avgOf(l, 'kda'), csMin: avgOf(l, 'csMin'), kp: avgOf(l, 'kp'), gd15: avgOf(l, 'gd15'), dmgMin: avgOf(l, 'dmgMin') })).sort((a, b) => b.n - a.n),
    form,
  };
}

module.exports = { advise, adviseField, profile, perspective, ZONE, r1 };
