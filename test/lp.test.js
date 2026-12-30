// Historique des LP : relevés, rattachement aux parties et moyennes. Données inventées.
const test = require('node:test');
const assert = require('node:assert');
const lp = require('../lib/lp');

const R = (tier, division, l, wins, losses) => ({ tier, division, lp: l, wins, losses });
const MIN = 60000;

test('LP : échelle continue entre divisions, puis à partir de Maître', () => {
  const h = (t, d, l) => lp.height({ tier: t, division: d, lp: l });
  assert.equal(h('BRONZE', 'III', 10) - h('BRONZE', 'IV', 90), 20); assert.equal(h('SILVER', 'IV', 0) - h('BRONZE', 'I', 99), 1); assert.equal(h('MASTER', 'I', 0) - h('DIAMOND', 'I', 99), 1);
  assert.equal(h('CHALLENGER', 'I', 900) - h('MASTER', 'I', 100), 800); for (const x of [h('NONE', 'NA', 0), h('GOLD', 'NA', 5), h('GOLD', 'I'), lp.height(null)]) assert.equal(x, null);
});

test('LP : un relevé par changement, rien pour un rang absent ou identique', () => {
  const log = []; assert.equal(lp.note(log, null, 1), false); assert.equal(lp.note(log, R('NONE', 'NA', 0, 0, 0), 1), false); assert.equal(lp.note(log, { tier: 'GOLD', division: 'I', lp: 3 }, 1), false);
  assert.equal(lp.note(log, R('BRONZE', 'IV', 68, 47, 69), 1), true); assert.equal(lp.note(log, R('BRONZE', 'IV', 68, 47, 69), 2), false); assert.equal(lp.note(log, R('BRONZE', 'IV', 90, 48, 69), 3), true); assert.equal(log.length, 2);
  // Victoire comptée avant ses LP : un seul changement, à l'heure de la partie.
  lp.note(log, R('BRONZE', 'IV', 90, 49, 69), 4); assert.equal(lp.note(log, R('BRONZE', 'III', 12, 49, 69), 5), true); assert.equal(log.length, 3); assert.equal(log[2].at, 4); assert.equal(lp.view(log, []).points[2].d, 22);
  // LP retirés sans partie : changement à part.
  lp.note(log, R('BRONZE', 'III', 7, 49, 69), 6); const p = lp.view(log, []).points[3]; assert.deepEqual([p.d, p.won, p.lost], [-5, 0, 0]);
});

test('LP : chaque changement retrouve sa partie, sans jamais en deviner une', () => {
  const log = [R('BRONZE', 'IV', 68, 47, 69), R('BRONZE', 'IV', 48, 47, 70), R('BRONZE', 'IV', 92, 49, 70)].reduce((l, r, i) => { lp.note(l, r, i * 60 * MIN); return l; }, []);
  const g = (gameId, date, win, o = {}) => ({ gameId, date: date * MIN, duration: 1800, win, queueId: 420, championId: gameId, ...o });
  const v = lp.view(log, [g(1, 25, false), g(2, 20, true), g(3, 28, false, { queueId: 400 }), g(4, -90, false), g(5, 70, true), g(6, 90, true)]);
  assert.equal(v.points[1].gameId, 1); assert.equal(v.points[1].d, -20); assert.equal(v.points[2].gameId, undefined); assert.deepEqual([v.points[2].won, v.points[2].d], [2, 44]); // deux parties d'un coup : aucune n'est désignée
  assert.equal(lp.view(log, []).points[1].gameId, undefined); assert.deepEqual([v.total, v.won, v.lost], [24, 2, 1]); assert.equal(lp.view([], []), null);
});

test('LP : moyennes, taux de victoire à tenir et prochaine division', () => {
  const log = []; let [h, w, l, t] = [430, 10, 10, 0]; const at = () => R(h >= 800 ? 'SILVER' : 'BRONZE', ['IV', 'III', 'II', 'I'][Math.floor((h % 400) / 100)], h % 100, w, l); const play = (win, d) => { h += d; if (win) w++; else l++; lp.note(log, at(), ++t); };
  lp.note(log, at(), 0); let v = lp.view(log, []); assert.deepEqual([v.gain, v.loss, v.need, v.total], [null, null, null, 0]); assert.deepEqual(v.next, { tier: 'BRONZE', division: 'III', lp: 70, wins: null });
  for (let i = 0; i < 3; i++) { play(true, 24); play(false, -16); } v = lp.view(log, []); assert.equal(v.gain, 24); assert.equal(v.loss, 16); assert.equal(v.need, null); assert.equal(v.next.wins, 2); // 54 LP : 46 à gagner
  play(false, -54); play(false, 0); play(false, -25); assert.equal(h, 375); assert.equal(lp.view(log, []).loss, 16); // arrêt à 0 LP, protection, puis rétrogradation
});

test('LP : pertes au plancher et rétrogradations hors de la moyenne, nouvelle saison à part', () => {
  const log = []; const put = (...x) => lp.note(log, R(...x), log.length);
  put('BRONZE', 'III', 58, 10, 10); put('BRONZE', 'III', 38, 10, 11); put('BRONZE', 'III', 18, 10, 12); put('BRONZE', 'III', 0, 10, 13); put('BRONZE', 'IV', 75, 10, 14); put('BRONZE', 'IV', 55, 10, 15);
  let v = lp.view(log, []); assert.equal(v.loss, 20); assert.equal(v.points[4].d, -25); assert.equal(v.total, -103);
  put('BRONZE', 'I', 20, 3, 2); v = lp.view(log, []); assert.equal(v.points.length, 1); assert.equal(v.total, 0); assert.equal(log.length, 7); // l'ancienne saison reste dans le fichier
  const top = []; lp.note(top, R('DIAMOND', 'I', 90, 5, 5), 1); assert.deepEqual(lp.view(top, []).next, { tier: 'MASTER', division: null, lp: 10, wins: null }); lp.note(top, R('MASTER', 'I', 12, 6, 5), 2); v = lp.view(top, []); assert.equal(v.next, null); assert.equal(v.total, 22);
});
