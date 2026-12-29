// Runes : les pages viennent de Riot (recommandations du client pour ce champion et ce rôle).
// L'application les classe, puis remplace au besoin quelques runes par une autre du même emplacement, selon les deux équipes.
// Les règles et les poids sont des choix de l'application, pas des taux de victoire.
const ASSETS = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/';
const icon = (p) => (p ? ASSETS + String(p).replace(/^\/lol-game-data\/assets\//i, '').toLowerCase() : null);
const SPELL = { 1: 'Purge', 3: 'Fatigue', 4: 'Saut éclair', 6: 'Fantôme', 7: 'Soin', 11: 'Châtiment', 12: 'Téléportation', 14: 'Embrasement', 21: 'Barrière', 32: 'Marque' };
const ID = {
  conqueror: 8010, electrocute: 8112, harvest: 8128, firstStrike: 8369, phaseRush: 8230, aftershock: 8439, comet: 8229, grasp: 8437, guardian: 8465, aery: 8214, glacial: 8351, press: 8005, tempo: 8008, fleet: 8021, deathfire: 8992,
  coup: 8014, cutDown: 8017, lastStand: 8299, cheapShot: 8126, taste: 8139, sudden: 8143, conditioning: 8429, wind: 8444, bone: 8473, overgrowth: 8451, revitalize: 8453, unflinching: 8242, approach: 8410,
  flatHp: 5011, tenacity: 5013,
};
const MARGIN = 1; // avantage nécessaire pour remplacer une rune choisie par Riot
const MAX_SWAPS = 3;

const some = (l, n = 2) => l.map((c) => c.name).slice(0, n).join(' et ') + (l.length > n ? '…' : '');
const enchanter = (c) => c?.classes[0] === 'support' && c.tank === 1;

/** Ce que les champions déjà connus disent des deux équipes. */
function read(ctx) {
  const E = ctx.enemies || []; const A = ctx.allies || []; const is = (k) => (c) => c.classes[0] === k;
  return {
    E, A, me: ctx.mine || null, o: ctx.opponent || null, lane: ctx.role && ctx.role !== 'JUNGLE',
    tanks: E.filter((c) => c.tank >= 3), soft: E.filter((c) => c.tank === 1), cc: E.filter((c) => c.cc >= 3), burst: E.filter(is('assassin')),
    divers: E.filter((c) => c.mobility >= 3 && !c.classes.includes('marksman')), ranged: E.filter((c) => c.ranged),
    allyCc: A.filter((c) => c.cc >= 3), front: A.filter((c) => c.tank >= 3), carry: A.find(is('marksman')) || null, healer: A.find(enchanter) || null,
  };
}

/** Intérêt d'une rune secondaire dans cette partie : [points, raison]. 0 si la partie n'y change rien. */
function value(id, s) {
  const { me, o, lane } = s; const melee = me && !me.ranged;
  switch (id) {
    case ID.cutDown: return s.tanks.length >= 2 ? [0.8 * s.tanks.length, `${some(s.tanks)} restent longtemps au-dessus de 60 % de leurs PV`] : [0];
    case ID.coup: return s.soft.length >= 3 ? [0.5 * (s.soft.length - 1), `${s.soft.length} adversaires fragiles à achever`] : [0];
    case ID.lastStand: return melee && me.tank >= 2 && s.A.length >= 3 && !s.front.length ? [1.2, 'Aucun allié n’encaisse à ta place : tu te battras souvent avec peu de PV'] : [0];
    case ID.cheapShot: return s.allyCc.length >= 2 ? [0.6 * s.allyCc.length, `${some(s.allyCc)} entravent tes cibles`] : [0];
    case ID.approach: return s.allyCc.length >= 2 ? [0.5 * s.allyCc.length, `Tu rejoins plus vite les cibles entravées par ${some(s.allyCc)}`] : [0];
    case ID.taste: return lane && o?.ranged ? [0.8, `Compense le harcèlement de ${o.name}`] : [0];
    case ID.wind: return lane && o?.ranged ? [1.6, `Limite le harcèlement à distance de ${o.name}`] : s.ranged.length >= 4 ? [1, `${s.ranged.length} adversaires frappent à distance`] : [0];
    case ID.bone: { const near = lane && o?.classes.includes('assassin'); const v = 0.6 * s.burst.length + (near ? 1 : 0); return v ? [v, near ? `Réduit les dégâts immédiats de ${o.name}` : `Réduit les dégâts immédiats de ${some(s.burst)}`] : [0]; }
    case ID.conditioning: return me?.tank >= 2 && s.A.length >= 3 && !s.front.length ? [1.1, 'Tu es la ligne de front de ton équipe'] : [0];
    case ID.unflinching: return s.cc.length >= 2 ? [0.6 * s.cc.length, `Plus résistant quand ${some(s.cc)} te contrôlent`] : [0];
    case ID.overgrowth: return me?.tank >= 2 && s.E.length >= 4 && s.cc.length <= 1 ? [1.1, 'Peu de contrôles en face : des PV en plus servent davantage'] : [0];
    case ID.revitalize: return enchanter(me) && s.carry ? [1.2, `Renforce tes soins et boucliers sur ${s.carry.name}`] : me?.tank >= 2 && s.healer ? [1, `Renforce les soins et boucliers de ${s.healer.name} sur toi`] : [0];
    case ID.tenacity: return s.cc.length >= 3 ? [0.45 * s.cc.length, `${s.cc.length} adversaires ont de gros contrôles`] : [0];
    case ID.flatHp: return lane && o && o.classes.includes('assassin') ? [1.1, `Des PV dès le niveau 1 face à ${o.name}`] : s.burst.length >= 2 ? [1, `Des PV dès le début face à ${some(s.burst)}`] : [0];
    default: return [0];
  }
}
/** Runes qui n'apportent rien à ce type de champion : jamais proposées en remplacement. */
function unfit(id, me) {
  if (!me) return false;
  if (id === ID.sudden) return me.mobility <= 1;
  if (id === ID.lastStand) return me.ranged || me.tank === 1;
  if (id === ID.approach) return me.ranged;
  return false;
}

/** Remplace au plus MAX_SWAPS runes de la page, chacune par une autre du même emplacement. perks : { styles, byId } du client. */
function adapt(page, s, perks) {
  const list = page.perks.map((p) => ({ ...p })); if (!perks?.styles?.length) return list;
  const styleOf = (id) => perks.styles.find((x) => x.id === id); const shards = (styleOf(page.primaryPerkStyleId)?.slots || []).filter((x) => x.type === 'kStatMod');
  let row = 0; const found = [];
  list.forEach((p, i) => {
    if (p.slotType === 'kKeyStone' || p.id === page.keystone?.id) return;
    const slot = p.slotType === 'kStatMod' ? shards[row++] : styleOf(p.styleId)?.slots.find((x) => x.type !== 'kStatMod' && x.perks.includes(p.id));
    const now = value(p.id, s)[0];
    for (const id of slot?.perks || []) {
      const q = perks.byId.get(id); if (!q || id === p.id || unfit(id, s.me)) continue;
      const [v, t] = value(id, s); if (v - now >= MARGIN) found.push({ i, q, gain: v - now, t });
    }
  });
  const used = new Set(); found.sort((a, b) => b.gain - a.gain);
  for (const f of found) {
    if (used.has(f.i) || used.size >= MAX_SWAPS) continue;
    used.add(f.i); const old = list[f.i];
    list[f.i] = { ...f.q, styleId: old.styleId, slotType: old.slotType, was: old.name, because: f.t };
  }
  return list;
}

/** Points et raisons d'une page. ctx : { enemies, allies, mine, opponent, role, champion, games, stats }. */
function rate(page, list, rank, ctx, s) {
  const why = []; let score = [3, 1.5, 0][rank] ?? 0;
  const add = (v, t) => { score += v; why.push({ v, t }); };
  const key = page.perks[0]?.id; const { E, o, me } = s;
  const tanks = s.tanks.length; const soft = s.soft.length; const divers = s.divers.length;
  if (key === ID.conqueror && tanks >= 2) add(2, `Efficace dans les longs combats face à ${tanks} champions résistants`);
  if (key === ID.conqueror && me && !me.ranged && s.front.length) add(0.8, `${s.front[0].name} encaisse devant : tu as le temps de charger Conquérant`);
  if (key === ID.electrocute && soft >= 3) add(2, `Dégâts immédiats contre ${soft} champions fragiles`);
  if (key === ID.electrocute && s.allyCc.length >= 2) add(1, `${some(s.allyCc)} immobilisent tes cibles : tes trois coups passent plus facilement`);
  if (key === ID.harvest && soft >= 3) add(2, `Se charge vite contre ${soft} champions fragiles`);
  if (key === ID.harvest && tanks >= 2) add(-1.5, `Moins rentable face à ${tanks} champions résistants`);
  if (key === ID.firstStrike && divers >= 2) add(-1.5, `Difficile de frapper en premier face à ${divers} champions très mobiles`);
  if (key === ID.phaseRush && divers >= 2) add(2, `T’aide à t’échapper de ${divers} champions très mobiles`);
  if (key === ID.aftershock && divers >= 2) add(1.5, `Te protège quand ${divers} champions mobiles te sautent dessus`);
  if (key === ID.aftershock && s.A.length >= 3 && !s.front.length) add(1, 'Te rend plus solide : ton équipe n’a personne d’autre pour encaisser');
  if (key === ID.comet && E.filter((c) => c.mobility >= 3).length >= 3) add(-1, 'Facile à esquiver pour cette équipe très mobile');
  if (key === ID.comet && s.allyCc.length >= 2) add(1.2, `Touche plus facilement les cibles entravées par ${some(s.allyCc)}`);
  if (key === ID.guardian && s.carry && (divers || s.burst.length)) add(1.5, `Protège ${s.carry.name} contre ${some(s.divers.length ? s.divers : s.burst)}`);
  if (key === ID.aery && enchanter(me) && s.carry) add(1, `Ajoute un bouclier à ${s.carry.name}`);
  if (key === ID.glacial && s.A.length >= 3 && !s.allyCc.length) add(1, 'Apporte des ralentissements à une équipe qui a peu de contrôles');
  if ((key === ID.press || key === ID.tempo) && tanks >= 2) add(1.2, `Rentable dans la durée face à ${some(s.tanks)}`);
  if (key === ID.deathfire && tanks >= 2) add(1.2, `La brûlure a le temps d’agir sur ${some(s.tanks)}`);
  if (s.lane && o) {
    if (key === ID.grasp && !o.ranged) add(1, `Échanges courts favorables contre ${o.name}`);
    if (key === ID.fleet && o.ranged) add(1, `Soigne et accélère face au harcèlement de ${o.name}`);
  }
  // Runes secondaires de Riot déjà adaptées à cette partie ; les remplacements ont leur propre raison à l'écran.
  for (const p of list) { const [v, t] = value(p.id, s); if (!v) continue; if (p.was) score += v * 0.4; else add(v * 0.7, `${p.name} : ${t}`); }
  const mine = ctx.games.filter((g) => g.championId === ctx.champion && g.runes?.key === key);
  if (mine.length >= 2) {
    const w = mine.filter((g) => g.win).length;
    add(Math.max(-2, Math.min(2, ((w + 2) / (mine.length + 4) - 0.5) * 8)), `${w} V, ${mine.length - w} D avec cette rune principale sur ce champion`);
  }
  const world = ctx.role ? ctx.stats?.rune(ctx.champion, ctx.role, key) : null;
  if (world) add(Math.max(-2.5, Math.min(2.5, world.delta * 60)), `${Math.round(100 * world.win)} % de victoires avec cette rune principale (${world.n.toLocaleString('fr-FR')} parties classées)`);
  if (rank === 0) why.push({ v: 0, t: `Premier choix de Riot pour ce champion${ctx.role ? ' à ce rôle' : ''}` });
  return { score, why };
}

/** Pages prêtes à afficher, la plus adaptée en premier. `raw` = réponse du client. */
function rank(raw, ctx) {
  if (!Array.isArray(raw)) return [];
  const s = read(ctx);
  return raw.filter((p) => p?.perks?.length && p.keystone).map((p, i) => {
    const list = adapt(p, s, ctx.perks); const r = rate(p, list, i, ctx, s);
    const line = (x) => ({ name: x.name, icon: icon(x.iconPath), ...(x.was ? { was: x.was } : {}) });
    const own = list.filter((x) => x.slotType !== 'kStatMod');
    return {
      ids: list.map((x) => x.id), primary: p.primaryPerkStyleId, secondary: p.secondaryPerkStyleId, // pour l'import dans le client
      id: p.recommendationId, score: r.score, why: r.why.sort((a, b) => Math.abs(b.v) - Math.abs(a.v)),
      key: { ...line(p.keystone), note: p.keystone.recommendationDescriptor || '' },
      main: own.filter((x) => x.styleId === p.primaryPerkStyleId && x.id !== p.keystone.id).map(line),
      sub: own.filter((x) => x.styleId === p.secondaryPerkStyleId).map(line),
      shards: list.filter((x) => x.slotType === 'kStatMod').map(line),
      swaps: list.filter((x) => x.was).map((x) => ({ ...line(x), because: x.because })),
      spells: (p.summonerSpellIds || []).map((x) => SPELL[x]).filter(Boolean),
    };
  }).sort((a, b) => b.score - a.score);
}

module.exports = { rank };
