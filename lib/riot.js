// Accès à l'API officielle de Riot, au rythme autorisé. La clé ne part que vers *.api.riotgames.com et n'est jamais écrite ni affichée.
const REGION = { euw1: 'europe', eun1: 'europe', tr1: 'europe', ru: 'europe', me1: 'europe', na1: 'americas', br1: 'americas', la1: 'americas', la2: 'americas', kr: 'asia', jp1: 'asia', oc1: 'sea', sg2: 'sea', tw2: 'sea', vn2: 'sea' };
// Serveur annoncé par le client League -> nom du serveur dans l'API.
const PLATFORM = { EUW: 'euw1', EUNE: 'eun1', EUN: 'eun1', TR: 'tr1', RU: 'ru', ME1: 'me1', NA: 'na1', BR: 'br1', LAN: 'la1', LA1: 'la1', LAS: 'la2', LA2: 'la2', KR: 'kr', JP: 'jp1', OCE: 'oc1', OC1: 'oc1', SG2: 'sg2', TW2: 'tw2', VN2: 'vn2' };
/** La clé contenue dans un texte collé, ou null. */
const findKey = (t) => /RGAPI-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i.exec(String(t || '').replace(/\0/g, ''))?.[0] || null;
// LOLCOACH_RIOT : fausse API des tests. Seule une adresse de ce PC est acceptée, pour que la clé ne puisse pas partir ailleurs.
const FAKE = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.LOLCOACH_RIOT || '') ? process.env.LOLCOACH_RIOT : null;
const baseOf = (host) => (FAKE ? `${FAKE}/${host}` : `https://${host}.api.riotgames.com`);
const LIMITS = [[20, 1], [100, 120]]; // clé personnelle : 20 requêtes par seconde, 100 toutes les 2 minutes, par région
const MARGIN = 0.95; // la même clé peut servir ailleurs, et les horloges ne sont pas parfaitement d'accord
const TRIES = 5;

class KeyError extends Error {}

/** « 20:1,100:120 » -> [[20, 1], [100, 120]], ou null. */
function parseLimits(h) {
  const l = String(h || '').split(',').map((x) => x.split(':').map(Number)); return l.length && l.every(([n, s]) => n > 0 && s > 0) ? l : null;
}

/** base, now et sleep se remplacent dans les tests. */
function client({ key, platform = 'euw1', base = baseOf, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {} }) {
  const region = REGION[platform]; if (!region) throw new Error(`Serveur inconnu : ${platform}`);
  const hosts = {}; // chaque région a son propre quota

  /** Attend qu'une requête de plus respecte toutes les limites. */
  async function turn(h) {
    for (;;) {
      const t = now(); let wait = 0;
      for (const [n, s] of h.limits) {
        const max = Math.max(1, Math.floor(n * MARGIN)); const span = s * 1000 + 250; const old = h.sent[h.sent.length - max];
        if (old != null && t - old < span) wait = Math.max(wait, span - (t - old));
      }
      if (!wait) break; await sleep(wait);
    }
    h.sent.push(now()); const keep = Math.max(...h.limits.map((x) => x[0])); if (h.sent.length > keep * 2) h.sent = h.sent.slice(-keep);
  }

  async function get(host, url) {
    const h = (hosts[host] ||= { limits: LIMITS, sent: [] });
    for (let i = 1; ; i++) {
      await turn(h); let r;
      try {
        r = await fetch(base(host) + url, { headers: { 'X-Riot-Token': key }, signal: AbortSignal.timeout(20000) });
        h.limits = parseLimits(r.headers.get('x-app-rate-limit')) || h.limits;
        if (r.ok) return await r.json();
      } catch (e) { if (i >= TRIES) throw new Error(`Riot injoignable : ${e.message}`); await sleep(2000 * 2 ** (i - 1)); continue; }
      await r.arrayBuffer().catch(() => {}); // libère la connexion
      if (r.status === 404) return null;
      if (r.status === 401 || r.status === 403) throw new KeyError(`Riot refuse la clé (HTTP ${r.status}) : elle a expiré, est incomplète ou n'a pas accès à cette adresse.`);
      if (r.status !== 429 && r.status < 500) throw new Error(`Riot : HTTP ${r.status}`);
      if (i >= TRIES) throw new Error(`Riot : HTTP ${r.status} après ${TRIES} essais`);
      const pause = r.status === 429 ? (Number(r.headers.get('retry-after')) || 10) + 1 : 2 ** i;
      if (r.status === 429) log(`Riot demande une pause de ${pause} s.`);
      await sleep(pause * 1000);
    }
  }
  return { platform: (url) => get(platform, url), region: (url) => get(region, url) };
}

/** Une seule requête : Riot accepte-t-il cette clé ? Une clé dont le quota est épuisé reste une bonne clé. */
async function probe({ key, platform = 'euw1', base = baseOf }) {
  const r = await fetch(`${base(platform)}/lol/league/v4/entries/RANKED_SOLO_5x5/SILVER/II?page=1`, { headers: { 'X-Riot-Token': key }, signal: AbortSignal.timeout(15000) });
  await r.arrayBuffer().catch(() => {}); if (r.ok || r.status === 429) return true;
  if (r.status === 401 || r.status === 403) return false;
  throw new Error(`Riot : HTTP ${r.status}`);
}

module.exports = { client, probe, findKey, KeyError, parseLimits, REGION, PLATFORM };
