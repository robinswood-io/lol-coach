// Modes de jeu : ce qui a un sens dans chacun. Un mode inconnu garde seulement les conseils qui valent partout.
// items : préfixe des objets propres au mode ; rank : compte pour ton profil et ton objectif ; roles : lanes et jungle ; lane : plan de lane et paliers de farm ;
// spend : on peut rentrer à la base pour acheter ; short : partie courte et combats permanents ; map : boutique utilisée.
const OFF = { rank: false, roles: false, lane: false, clear: false, gank: false, control: false, farm: false, spend: false, short: false, band: true, map: 11 };
const RIFT = { ...OFF, roles: true, lane: true, clear: true, gank: true, control: true, farm: true, spend: true };
const MODES = {
  SR: { ...RIFT, name: '', rank: true },
  SWIFT: { ...RIFT, name: 'Partie accélérée', items: 32 },
  URF: { ...OFF, name: 'URF', roles: true, spend: true },
  ARAM: { ...OFF, name: 'ARAM', short: true, map: 12 },
  CHAOS: { ...OFF, name: 'ARAM du chaos', short: true, map: 12 },
  ARENA: { ...OFF, name: 'Arena', band: false, map: 30 },
  OTHER: { ...OFF, name: 'Mode spécial', roles: true, spend: true },
};
for (const k of Object.keys(MODES)) MODES[k].key = k;

const QUEUE = { 480: 'SWIFT', 450: 'ARAM', 720: 'ARAM', 4450: 'ARAM', 2400: 'CHAOS', 3270: 'CHAOS', 3500: 'CHAOS', 4400: 'CHAOS', 900: 'URF', 1010: 'URF', 1900: 'URF', 740: 'URF', 741: 'URF' };
const GAME = { SWIFTPLAY: 'SWIFT', ARAM: 'ARAM', KIWI: 'CHAOS', CHERRY: 'ARENA', URF: 'URF', ARURF: 'URF', CLASSIC: 'SR', PRACTICETOOL: 'SR' };

/** Mode d'une partie, d'après ce que le client, le jeu ou l'historique en disent. Sans aucune information : Faille classique. */
function of({ gameMode, queueId, mapId } = {}) {
  const name = String(gameMode || '').toUpperCase(); let k = QUEUE[queueId] || GAME[name];
  if (!k) k = name ? 'OTHER' : mapId === 30 ? 'ARENA' : mapId === 12 ? 'ARAM' : !mapId || mapId === 11 ? 'SR' : 'OTHER';
  if (k === 'SR' && mapId && mapId !== 11) k = mapId === 12 ? 'ARAM' : 'OTHER';
  // Boutique : celle de la carte réelle pour un mode inconnu.
  return k === 'OTHER' && mapId && mapId !== 11 ? { ...MODES.OTHER, map: mapId } : MODES[k];
}
/** Mode enregistré avec une partie en cours. */
const get = (key, map) => (key === 'OTHER' && map ? { ...MODES.OTHER, map } : MODES[key] || MODES.SR);

module.exports = { MODES, of, get };
