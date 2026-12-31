// Lettres des compétences : disposition de Windows, choix manuel, affichage.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const clavier = require('../lib/clavier');
const skills = require('../lib/skills');

/** Faux registre, au format de la commande reg. */
const registry = ({ forced, list = [], subs = {} }) => async (key) => {
  const rows = key.endsWith('User Profile') ? (forced ? { InputMethodOverride: forced } : {}) : key.endsWith('Preload') ? Object.fromEntries(list.map((v, i) => [i + 1, v]).reverse()) : subs;
  return Object.keys(rows).length ? `\r\nHKEY_CURRENT_USER\\x\r\n${Object.entries(rows).map(([k, v]) => `    ${k}    REG_SZ    ${v}\r\n`).join('')}\r\n` : '';
};

test('détection : la disposition imposée, sinon la première, variantes comprises', async () => {
  const go = (o) => clavier.detect(registry(o));
  assert.equal(await go({ forced: '040C:0000040C', list: ['00000409'] }), 'azerty'); assert.equal(await go({ forced: '0409:00000409', list: ['0000040c'] }), 'qwerty');
  assert.equal(await go({ list: ['0000040c', '00000409'] }), 'azerty'); assert.equal(await go({ list: ['00000409', '0000040c'] }), 'qwerty');
  for (const id of ['0000080c', '00000813', '0001080C', '0001040c']) assert.equal(await go({ list: [id] }), 'azerty', id);
  // Suisse, Allemagne, Royaume-Uni, Canada : la rangée du haut commence bien par Q, W, E, R.
  for (const id of ['0000100c', '00000407', '00000809', '00000c0c', '00001009']) assert.equal(await go({ list: [id] }), 'qwerty', id);
  assert.equal(await go({ list: ['d001040c'], subs: { d001040c: '0001040c' } }), 'azerty'); assert.equal(await go({ list: ['0000040c'], subs: { '0000040c': '00000409' } }), 'qwerty');
  assert.equal(await go({}), null);
});

test('réglage : automatique par défaut, choix manuel gardé, registre illisible sans effet', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lolcoach-clavier-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); let n = 0; const make = (o) => clavier.create({ dir, read: typeof o === 'function' ? o : registry(o), changed: () => { n++; } });
  const a = make({ list: ['0000040c'] }); assert.deepEqual(a.letters(), ['Q', 'W', 'E', 'R']); await a.refresh(); assert.deepEqual(a.view(), { mode: 'auto', found: 'azerty', letters: ['A', 'Z', 'E', 'R'] }); assert.equal(n, 1); await a.refresh(); assert.equal(n, 1); assert.ok(!fs.existsSync(path.join(dir, clavier.FILE)));
  assert.equal(await a.set('qwerty'), true); assert.equal(a.letters().join(''), 'QWER'); const b = make({ list: ['0000040c'] }); await b.refresh(); assert.equal(b.letters().join(''), 'QWER'); assert.equal(await b.set('dvorak'), false); assert.equal(b.view().mode, 'qwerty');
  await b.set('auto'); assert.equal(b.letters().join(''), 'AZER'); const c = make(async () => { throw new Error('refusé'); }); await c.refresh(); assert.deepEqual(c.view(), { mode: 'auto', found: null, letters: ['Q', 'W', 'E', 'R'] });
});

test('compétences : les lettres suivent le clavier, sans changer les noms ni l’ordre', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lolcoach-clavier-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bin = { a: { RecSpellRankUpInfos: [{ MapId: 11, Position: 'JUNGLE', IsDefaultRecommendation: true, mEarlyLevelOverrides: [2, 0, 1, 2], mDefaultPriority: [3, 2, 0, 1] }] } };
  const json = async (u) => (u.includes('/v1/champions/') ? { alias: 'Chogath', spells: ['q', 'w', 'e', 'r'].map((k) => ({ spellKey: k, name: `sort ${k}` })) } : bin); let L = clavier.LETTERS.qwerty; const book = skills.create({ dir, version: '16.24.1', json, letters: () => L });
  const show = (x) => [x.first.join(' '), x.max.map((y) => `${y.key}=${y.name}`).join(' > ')]; assert.deepEqual(show(await book.get(31, 'JUNGLE', 11)), ['E Q W E', 'E=sort e > Q=sort q > W=sort w']);
  L = clavier.LETTERS.azerty; assert.deepEqual(show(book.peek(31, 'JUNGLE', 11)), ['E A Z E', 'E=sort e > A=sort q > Z=sort w']); // sans relire ni réécrire le fichier du patch
  assert.doesNotMatch(fs.readFileSync(path.join(dir, skills.FILE), 'utf8'), /"key"/);
});
