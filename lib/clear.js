// Ordre du premier clear en jungle, selon le champion, le côté de la carte et la lane à ganker ensuite.
// Aucune source officielle ne publie ces trajets : les listes et les poids ci-dessous sont des choix de l'application.
const { catchable } = require('./gank');
const CAMP = { red: 'Rouge', krugs: 'Krugs', raptors: 'Corbins', wolves: 'Loups', blue: 'Bleu', gromp: 'Gromp' };
const END = 210; // affiché dans le bandeau jusqu'à 3:30

// Forts dès le niveau 3 : trois camps puis un gank.
const EARLY = new Set([64, 59, 60, 5, 35, 421]); // Lee Sin, Jarvan IV, Elise, Xin Zhao, Shaco, Rek'Sai
// Dégâts de zone et peu de survie au départ : les Corbins en premier.
const RAPTORS = new Set([91, 246, 238]); // Talon, Qiyana, Zed
// Gros besoin de mana : départ au Bleu, sauf si l'autre côté est nettement meilleur.
const MANA = new Set([32, 30, 9, 54, 28]); // Amumu, Karthus, Fiddlesticks, Malphite, Evelynn
const SPECIAL = new Set([427]); // Ivern ne tue pas ses camps comme les autres

const ROUTES = {
  full: { red: ['red', 'krugs', 'raptors', 'wolves', 'blue', 'gromp'], blue: ['blue', 'gromp', 'wolves', 'raptors', 'red', 'krugs'] },
  gank: { red: ['red', 'blue', 'gromp'], blue: ['blue', 'gromp', 'red'] },
  raptors: { red: ['raptors', 'red', 'krugs', 'wolves', 'blue', 'gromp'] },
};

/** Intérêt d'une lane pour le premier gank, null si aucun champion n'y est connu. */
function appeal(us, them) {
  if (!us.length && !them.length) return null;
  return (them.length ? Math.max(...them.map((c) => catchable({ c }))) : 2) + 0.4 * (us.length ? Math.max(...us.map((c) => c.cc)) : 1.5);
}

/**
 * mine : champion ; side : 'blue' (en bas à gauche) ou 'red' ; allies et enemies : [{ champ, role }].
 * Renvoie { style, camps: [{ id, name }], lane: 'top' | 'bot', why: [..] } ou null.
 */
function plan({ mine, side, allies = [], enemies = [] }) {
  if (!mine || SPECIAL.has(mine.id) || !['blue', 'red'].includes(side)) return null;
  const at = (l, roles) => l.filter((x) => x.champ && roles.includes(x.role)).map((x) => x.champ);
  const val = (roles) => appeal(at(allies, roles), at(enemies, roles));
  const top = val(['TOP']); const bot = val(['BOTTOM', 'UTILITY']); const diff = (bot ?? top ?? 0) - (top ?? bot ?? 0);
  // Côté bleu : le buff Bleu est vers le top et le Rouge vers le bot. Côté rouge : l'inverse.
  const near = side === 'blue' ? { blue: 'top', red: 'bot' } : { blue: 'bot', red: 'top' };
  const why = []; let style = EARLY.has(mine.id) ? 'gank' : 'full'; let start;
  if (RAPTORS.has(mine.id)) { style = 'raptors'; start = 'red'; why.push('Ses dégâts de zone nettoient vite les Corbins.'); }
  else if (MANA.has(mine.id) && !(Math.abs(diff) >= 1 && near.red !== (diff > 0 ? 'bot' : 'top'))) { start = 'blue'; why.push('Il consomme beaucoup de mana au début : le Bleu en premier.'); }
  else if (Math.abs(diff) >= 0.3) start = near.red === (diff > 0 ? 'bot' : 'top') ? 'blue' : 'red';
  else start = MANA.has(mine.id) ? 'blue' : 'red';
  const lane = near[start === 'red' ? 'blue' : 'red'];
  const best = Math.abs(diff) >= 0.3 && lane === (diff > 0 ? 'bot' : 'top');
  why.push(best ? `Tu finis près du ${lane}, la lane la plus facile à ganker sur le papier.` : `Tu finis près du ${lane}.`);
  why.push(style === 'gank' ? 'Fort tôt : trois camps, puis un gank devient possible.' : 'Les six camps d’affilée, puis le carapateur ou un gank.');
  return { style, start, lane, camps: ROUTES[style][start].map((id) => ({ id, name: CAMP[id] })), why };
}

/** Trajet pendant la partie, d'après le tableau des scores. null hors jungle ou une fois le premier clear passé. */
function current({ rec, champs, role, mode }) {
  if (mode && !mode.clear) return null;
  const b = rec?.board; if (!b?.me || !b.side || !champs || (b.role || role) !== 'JUNGLE' || rec.now.t >= END) return null;
  const of = (p) => ({ champ: champs.find((c) => c.name === p.name), role: p.pos });
  return plan({ mine: of({ name: b.me }).champ, side: b.side, allies: b.mates.map(of), enemies: b.foes.map(of) });
}

module.exports = { plan, current, CAMP, EARLY };
