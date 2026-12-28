// Contenu du bandeau affiché par-dessus le jeu. Règles suivies : tes données et le tableau des scores visible avec Tab,
// des conseils qui laissent le choix. Aucun temps de réapparition, aucune position adverse.
const missions = require('./missions');
const board = require('./board');
const buy = require('./buy');
const { rich } = require('./roles');
const { MODES } = require('./modes');
const EARLY = 14 * 60;
const PINK = 2055; // balise de contrôle
const fr = (x, d = 1) => x.toLocaleString('fr-FR', { maximumFractionDigits: d });
const pl = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
const pinks = (rec) => rec.buys.filter(([, id]) => id === PINK).length;

const mmss = (s) => { const x = Math.ceil(s); return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`; };
/** Temps de jeu à l'instant : dernier relevé + temps écoulé depuis (borné, au cas où la partie est en pause). */
const clockOf = (rec, at = Date.now()) => (rec.clock ? rec.clock.t + Math.min(6, Math.max(0, (at - rec.clock.at) / 1000)) : rec.now.t);

// ---------- objectifs ----------
/** Où en est l'objectif principal, quand il se mesure en jeu. over : le résultat ne peut plus changer. */
function progress(goal, rec) {
  const n = rec?.now; if (!goal || !n) return null;
  const cap = (v) => ({ text: `${pl(v, 'mort')}, maximum ${goal.target}`, c: v > goal.target ? 'bad' : v === goal.target ? 'warn' : 'ok' });
  if (goal.id === 'earlyDeaths') {
    if (n.t <= EARLY) return cap(n.deaths);
    if (rec.d14 == null) return { over: true, text: '', c: 'mute' }; // application ouverte après 14 min
    return rec.d14 <= goal.target ? { text: 'Objectif réussi', c: 'ok', over: true } : { text: 'Objectif manqué', c: 'bad', over: true };
  }
  if (goal.id === 'deaths') return cap(n.deaths);
  if (goal.id === 'control') { const v = pinks(rec); return { text: `${v} sur ${goal.target}`, c: v >= goal.target ? 'ok' : 'warn', over: v >= goal.target }; }
  if (goal.id === 'cs' && n.t >= 180) { const v = (60 * n.cs) / n.t; return { text: `${fr(v)} par minute`, c: v >= goal.target ? 'ok' : 'warn' }; }
  if (goal.id === 'kp' && n.team >= 3) { const v = Math.round((100 * n.ka) / n.team); return { text: `${v} %`, c: v >= goal.target ? 'ok' : 'warn' }; }
  return null;
}

// ---------- conseils ----------
// Un relevé = [t, or, niveau, sbires, mort].
/** Instants de tes morts et de tes retours, d'après les relevés. */
function lives(s) {
  const died = []; const back = [];
  for (let i = 1; i < s.length; i++) { if (s[i][4] && !s[i - 1][4]) died.push(s[i][0]); if (!s[i][4] && s[i - 1][4]) back.push(s[i][0]); }
  return { died, back };
}
// Rappels courts, lisibles d'un coup d'œil. from/to : minutes où ils ont un sens.
const REMIND = {
  earlyDeaths: { to: 14, jg: 'Avant un gank : compte qui peut arriver. Dans le doute, continue ton clear.', text: 'Leur jungler n’est pas visible ? Reste près de ta tourelle.' },
  early: { to: 14, jg: 'Un combat tourne mal ? Pars tôt, tes camps valent plus.', text: 'Un échange tourne mal ? Recule, la vague vaut plus.' },
  costly: { from: 5, jg: 'Un objectif approche ? Reste en vie : ton équipe a besoin du châtiment.', text: 'Un objectif approche ? Reste groupé et en vie.' },
  kp: { from: 14, text: 'Après chaque camp ou vague, regarde la carte : un allié se bat peut-être tout près.' },
  deep: { from: 14, text: 'En territoire adverse, avance avec une vague poussée ou deux alliés.' },
  outnumbered: { text: 'Trois adversaires invisibles ? Attends avant d’engager.' },
  solo: { text: 'Avant un duel : compare les niveaux et les objets.' },
  deaths: { text: 'Après une mort, repars avec un allié plutôt que seul.' },
  cs: { text: 'Un temps mort ? Prends un camp ou une vague.' },
  vision: { from: 3, text: 'Ta relique est prête ? Pose une balise près du prochain objectif.' },
  contest: { from: 5, text: 'Place-toi tôt près de l’objectif, ou prends autre chose en échange.' },
  dmg: { from: 14, text: 'En combat, frappe la cible la plus proche sans te mettre en danger.' },
};
const remind = (id, jg) => { const r = REMIND[id]; return r && ((jg && r.jg) || r.text); };

/** Conseil du moment : le premier dont la situation est vraie. */
function advice({ goal, rec, avg = {}, trends = [], role, mode = MODES.SR }) {
  const n = rec.now; const s = rec.samples; const jg = role === 'JUNGLE'; const sup = role === 'UTILITY';
  const { died, back } = lives(s); const near = jg ? 'le camp le plus proche' : sup ? 'ton ADC' : 'la vague la plus proche';
  const since = (list, sec) => list.filter((t) => n.t - t <= sec).length;
  if (n.dead) {
    if (!mode.short && since(died, 240) >= 2) return { s: ['shield', 'Joue prudent'], text: '2 morts en moins de 4 min. À ton retour, joue la sécurité : farm de ton côté ou suis un allié.', c: 'bad' };
    if (n.gold >= 900) return { gold: true, text: `${fr(n.gold, 0)} or : prépare ton achat${pinks(rec) ? '' : ', avec une balise de contrôle (75 or)'}.`, c: 'warn' };
    return { text: goal?.tip || 'Repère sur la carte où sont tes alliés avant de repartir.', c: 'ink' };
  }
  if (since(back, 25) && role && !jg && n.t < EARLY) return sup ? { s: ['crowd', 'Rejoins ton ADC'], text: 'De retour : rejoins ton ADC par le chemin le plus sûr.', c: 'ink' } : { s: ['coin', 'Reprends ta vague'], text: 'De retour : reprends ta vague avant de chercher un échange.', c: 'ink' };
  if (since(back, 25)) return { s: ['crowd', 'Rejoins un allié'], text: `De retour : rejoins un allié${sup ? '' : ` ou prends ${near}`} avant de chercher un combat.`, c: 'ink' };
  if (mode.spend && n.gold >= 2200) return { s: ['purse', 'Rentre'], gold: true, text: `${fr(n.gold, 0)} or en poche : un retour à la base te rendrait nettement plus fort.`, c: 'bad' };
  if (mode.spend && n.gold >= rich(role)) return { s: ['purse', 'Rentre'], gold: true, text: `${fr(n.gold, 0)} or : rentre acheter${sup ? ' quand ton ADC est à l’abri' : `, ou prends d’abord ${near}`}.`, c: 'warn' };
  if (!mode.short && since(died, 240) >= 2) return board.read(rec, role)?.danger?.many ? { s: ['crowd', 'Jamais seul'], text: 'Tu meurs contre 3 adversaires ou plus : n’avance qu’avec deux alliés à côté de toi.', c: 'bad' } : { s: ['shield', 'Évite le combat'], text: 'Deux morts rapprochées : évite le prochain combat sans avantage du nombre.', c: 'bad' };
  for (const l of [6, 11, 16]) {
    const up = s.find((x) => x[2] >= l);
    if (n.level >= l && up && up !== s[0] && n.t - up[0] <= 25) return { s: ['bolt', l === 6 ? 'Ultime prêt' : 'Ultime amélioré'], text: l === 6 ? 'Niveau 6 : ton sort ultime est prêt. Cherche un combat à avantage, ou assure ton farm.' : `Niveau ${l} : ton sort ultime est plus fort.`, c: 'ok' };
  }
  if (goal?.id === 'earlyDeaths' && n.t < EARLY && n.deaths === goal.target && n.t > 120) {
    // Alterne avec le reste pour ne pas figer le même texte pendant dix minutes.
    if (Math.floor(n.t / 30) % 2 === 0) return { s: ['shield', 'Plus de marge'], text: 'Plus de marge avant 14 min : ne t’engage que si tu vois où sont les adversaires.', c: 'warn' };
  }
  const old = [...s].reverse().find((x) => n.t - x[0] >= 240);
  if (mode.farm && !sup && avg.csMin && old && n.t > 420) {
    const pace = (60 * (n.cs - old[3])) / (n.t - old[0]);
    if (pace < avg.csMin * 0.6) return { s: ['fall', 'Farm lent'], text: `Farm au ralenti : ${fr(pace)} sbires/min depuis 4 min. ${jg ? 'Fais le tour de tes camps' : 'Récupère une vague'} entre deux actions.`, c: 'warn' };
  }
  if (mode.control && n.t > 480 && !pinks(rec) && s[0]?.[0] < 120 && Math.floor(n.t / 30) % 3 === 0) return { s: ['ward', 'Pense à la balise'], text: 'Prochain retour : pense à une balise de contrôle (75 or).', c: 'warn' };
  // Rien de particulier : rappel de tes points à travailler, un différent toutes les 40 s.
  const min = n.t / 60; const ids = [...new Set([...trends.map((x) => x.id), 'cs', 'outnumbered', 'vision'])].filter((id) => !((sup || !mode.farm) && id === 'cs') && !(!mode.control && id === 'vision'));
  const tips = ids.filter((id) => REMIND[id] && min >= (REMIND[id].from || 0) && min < (REMIND[id].to || 999));
  return tips.length ? { text: remind(tips[Math.floor(n.t / 40) % tips.length], jg), c: 'ink' } : null;
}

/** Lignes du bandeau : [{ text, c: 'ink'|'mute'|'ok'|'warn'|'bad', big, time }]. ctx.avg = tes moyennes par partie. */
function rows(ctx) {
  const { goal, rec, role } = ctx; const out = [];
  const add = (text, c = 'ink', big = false, time = '') => { if (text) out.push({ text, c, big, time }); };
  const n = rec?.now;
  if (!n) { if (goal) { add(goal.title, 'ink', true); add(goal.tip); } return out; }
  const clock = clockOf(rec); const m = missions.view(ctx, clock); const a = advice(ctx); const b = board.read(rec, ctx.role);
  if (m?.flash) add(`${m.flash.ok ? 'Réussi' : 'Manqué'} : ${m.flash.title.toLowerCase()} (${m.flash.won} sur ${m.flash.all})`, m.flash.ok ? 'ok' : 'bad');
  if (m?.title) {
    add(m.title + (m.state ? ` : ${m.state}` : ''), 'ink', true, mmss(m.left));
    if (m.paused) add('Délai en pause jusqu’à ta réapparition', 'mute');
  }
  // Un conseil lié à la situation passe avant l'astuce de la mission.
  // Mort ou assez riche pour rentrer : l'achat est détaillé, sinon une seule ligne.
  const shop = ctx.items ? buy.lines(buy.next({ rec, champs: ctx.champs, items: ctx.items, games: ctx.games, role: ctx.role }), n.dead || n.gold >= rich(role)) : [];
  // L'avantage du nombre passe avant tout ; l'astuce ne s'affiche que si le tableau des scores n'a rien à dire.
  if (b?.now) add(b.now.text, b.now.c);
  else if (a && !(a.gold && shop.length) && (a.c !== 'ink' || n.dead || !m?.tip)) add(a.text, a.c);
  else if (m?.tip && !b?.help && !b?.avoid) add(m.tip);
  for (const x of shop) add(x.text, x.c);
  if (b?.help) add(b.help.text, b.help.c);
  if (b?.avoid) add(b.avoid.text, b.avoid.c);
  if (m) add(`Ensuite : ${m.next.toLowerCase()}`, 'mute');
  const p = progress(goal, rec);
  if (goal?.id === 'earlyDeaths') { if (clock < EARLY) add(`${goal.title} : ${p.text.split(',')[0]}`, p.c, false, mmss(EARLY - clock)); else if (p.text && clock < EARLY + 30) add(`${goal.title} : ${p.text.toLowerCase()}`, p.c); } else if (goal && p && !p.over) add(`${goal.title} : ${p.text.toLowerCase()}`, p.c);
  return out;
}

module.exports = { rows, progress, advice, clockOf, mmss };
