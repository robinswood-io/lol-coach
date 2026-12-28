// Page de runes « LoL Coach » dans le client : la seule chose que l'application écrit, et seulement après validation du joueur.
// Les autres pages ne sont jamais modifiées ni supprimées. Si le joueur retouche la page ou en choisit une autre, le suivi s'arrête.
const lcu = require('./lcu');
const NAME = 'LoL Coach';
const URL = '/lol-perks/v1/pages';
const WAIT = 1500; // une recommandation doit tenir ce délai avant d'être écrite, pour ne pas suivre chaque survol
const CHECK = 5000;
const same = (a, b) => !!a && !!b && a.length === b.length && [...a].sort().join() === [...b].sort().join();

const list = async (conn) => { const l = await lcu.get(conn, URL, 3000); if (!Array.isArray(l)) throw new Error('pages de runes indisponibles'); return l; };
const mine = (l) => l.find((p) => p.name === NAME && p.isEditable !== false);

/** Le joueur a-t-il changé la page depuis notre dernière écriture ? */
const touched = (own, last) => !!last && (!own || !own.current || !same(own.selectedPerkIds, last));

/** Écrit la page et la relit. page : { ids, primary, secondary }. Renvoie 'ok', 'edited' ou 'full'. */
async function write(conn, page, last) {
  const l = await list(conn); const own = mine(l);
  if (touched(own, last)) return 'edited';
  if (own?.current && own.isValid !== false && same(own.selectedPerkIds, page.ids)) return 'ok';
  const body = { name: NAME, primaryStyleId: page.primary, subStyleId: page.secondary, selectedPerkIds: page.ids, current: true };
  if (own) await lcu.writeRunes(conn, 'PUT', `${URL}/${own.id}`, body);
  else {
    const inv = await lcu.get(conn, '/lol-perks/v1/inventory', 3000).catch(() => null);
    if (inv?.canAddCustomPage === false) return 'full';
    await lcu.writeRunes(conn, 'POST', URL, body);
  }
  const now = mine(await list(conn));
  if (!now?.current || now.isValid === false || !same(now.selectedPerkIds, page.ids)) throw new Error('League n’a pas gardé la page');
  return 'ok';
}

/** Suivi pendant une sélection. s : { champion, choice, force, last, wish, wishAt, checkAt, status, error }. */
const start = () => ({ champion: null, choice: null, force: false, last: null, wish: null, wishAt: 0, checkAt: 0, status: 'idle', error: null });

/** Page suivie : celle que le joueur a choisie pour ce champion, sinon la mieux classée. */
const chosen = (s, pages) => pages.find((p) => p.id === s.choice) || pages[0];

/** À appeler à chaque relevé de la sélection. ready : le champion est verrouillé. auto : import validé pour toutes les parties. */
async function follow(conn, s, { champion, pages, ready, auto }, at = Date.now()) {
  if (s.champion !== champion) Object.assign(s, { champion, choice: null, force: false, wish: null });
  if (!pages?.length || !(s.force || (auto && ready))) { if (s.status !== 'edited') s.status = 'idle'; return s; }
  if (s.status === 'edited') return s;
  const page = chosen(s, pages); const wish = page.ids.join();
  if (s.wish !== wish) { s.wish = wish; s.wishAt = at; }
  const done = s.status === 'ok' && same(s.last, page.ids);
  if (done && at - s.checkAt < CHECK) return s;
  if (!done && s.last && at - s.wishAt < WAIT) return s;
  if (s.status === 'error' && at - s.checkAt < CHECK) return s;
  s.checkAt = at;
  try { s.status = await write(conn, page, s.last); s.error = null; if (s.status === 'ok') s.last = page.ids; } catch (e) { s.status = 'error'; s.error = e.message; }
  return s;
}

module.exports = { NAME, start, follow, chosen, write };
