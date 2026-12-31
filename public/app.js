const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ROLE = { TOP: 'Top', JUNGLE: 'Jungle', MIDDLE: 'Mid', BOTTOM: 'ADC', UTILITY: 'Support' };
const OPPS = { TOP: 'tops', JUNGLE: 'junglers', MIDDLE: 'mids', BOTTOM: 'ADC', UTILITY: 'supports' };
const TIER = { IRON: 'Fer', BRONZE: 'Bronze', SILVER: 'Argent', GOLD: 'Or', PLATINUM: 'Platine', EMERALD: 'Émeraude', DIAMOND: 'Diamant', MASTER: 'Maître', GRANDMASTER: 'Grand Maître', CHALLENGER: 'Challenger' };
const num = (x, d = 1) => (x == null ? '–' : x.toLocaleString('fr-FR', { maximumFractionDigits: d }));
const sign = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + num(Math.abs(x));
const cls = (x) => (x > 0 ? 'up' : x < 0 ? 'down' : '');
const mmss = (t) => `${Math.floor(t / 60000)}:${String(Math.floor(t / 1000) % 60).padStart(2, '0')}`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);
/** Rangs en clair, du plus bas au plus haut. */
const tiers = (l) => Object.keys(TIER).filter((t) => l.includes(t)).map((t) => TIER[t]).join(', ').replace(/, ([^,]*)$/, ' et $1');
/** Provenance des statistiques mondiales. */
const source = (s) => `${num(s.matches, 0)} parties classées (patch ${s.patches.map(esc).join(' et ')}, ${tiers(s.tiers)})`;
/** « de ton rang » si les statistiques le couvrent, sinon les rangs réels. */
const ofRank = () => (S.stats?.near ? 'de ton rang' : tiers(S.stats?.tiers || []));
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
const img = (c) => (c?.icon ? `<img src="${esc(c.icon)}" alt="">` : '<span class="ph"></span>');
const art = (c) => { const id = c?.icon?.match(/(\d+)\.png/)?.[1]; return id ? `<img class="art" src="https://cdn.communitydragon.org/latest/champion/${id}/splash-art/centered" alt="">` : ''; };
const seg = (name, opts, val, label) => `<div class="seg" role="group" aria-label="${label}">${Object.entries(opts).map(([k, v]) => `<button data-seg="${name}" data-val="${k}" aria-pressed="${k === val}">${v}</button>`).join('')}</div>`;

let S = {}, view = 'live', list = null, sel = null, detail = null, deadline = null, lastLatest, lastPhase, drawn = '';
const ui = { prof: 'sum', game: 'sum', lp: 'last', when: 'all', key: false };

/** Redessine sans perdre la position de la liste ni l'élément actif au clavier. */
function set(html) {
  if (html === drawn) return;
  const top = $('.list')?.scrollTop || 0; const a = document.activeElement;
  const key = a?.closest?.('#view') && Object.entries(a.dataset).map(([k, v]) => `[data-${k}="${CSS.escape(v)}"]`).join('');
  $('#view').innerHTML = html; drawn = html;
  if ($('.list')) $('.list').scrollTop = top;
  if (key) $('#view').querySelector(key)?.focus({ preventScroll: true });
}

function status() {
  if (!S.connected) return 'Client League non détecté';
  const { me } = S; const r = me.rank; const apex = ['MASTER', 'GRANDMASTER', 'CHALLENGER'].includes(r?.tier);
  const busy = S.sync ? `Analyse de l’historique, ${S.sync.done} sur ${S.sync.total}` : S.pending ? 'Récupération des statistiques' : '';
  return `${busy ? `<span class="busy">${busy}</span>` : ''}<b>${esc(me.name)}</b>${r ? `<span class="rank" title="${esc(TIER[r.tier] || r.tier)} ${apex ? '' : esc(r.division)}"><img src="https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-static-assets/global/default/images/ranked-mini-crests/${esc(String(r.tier).toLowerCase())}.svg" alt="${esc(TIER[r.tier] || r.tier)}">${apex ? '' : `<b>${esc(r.division)}</b>`}${r.lp} LP</span>${r.losses ? `<span>${r.wins} V, ${r.losses} D</span>` : ''}` : ''}`;
}

// ---------- sélection des champions ----------
// Un point négatif important reste toujours visible, même quand la liste est courte.
const keyParts = (l, n) => { const a = l.slice(0, n), neg = l.find((x) => x.v < 0); return neg && !a.includes(neg) ? [...a.slice(0, n - 1), neg] : a; };
const why = (p, n) => `<ul class="why">${keyParts(p.parts, n).map((x) => `<li><span class="${cls(x.v)}">${sign(x.v)}</span>${esc(x.t)}</li>`).join('')}</ul>`;
const lead = (p) => `<article class="splash lead">${art(p)}<div><h2>${esc(p.name)}</h2>${why(p, 5)}</div><div class="score">${p.score}<small>sur 100</small></div></article>`;
const pickRow = (p) => `<article class="pick">${img(p)}<div><h3>${esc(p.name)}</h3>${why(p, 2)}</div><div class="num" title="Score d’adéquation sur 100">${p.score}</div></article>`;

const rune = (x, big) => `<span class="rune ${big || ''} ${x.was ? 'new' : ''}"><img src="${esc(x.icon)}" alt="">${esc(x.name)}${x.was ? `<small>au lieu de ${esc(x.was)}</small>` : ''}</span>`;
/** Import de la page dans League : validation, état et coupure. */
function importHtml(r) {
  const i = r.import; if (!i || !r.own) return i?.auto ? '<p class="mute sm">Ta page « LoL Coach » se chargera quand ton champion sera verrouillé.</p>' : '';
  const off = i.auto ? '<button class="lk2" data-runes="auto=0">Couper l’import automatique</button>' : '';
  if (!i.active) return '<div class="imp"><button class="btn go" data-runes="auto=1">Importer dans League à chaque partie</button><span class="mute sm">Crée une page « LoL Coach », puis la met à jour quand les champions se dévoilent. Tes autres pages ne changent pas.</span></div>';
  const x = { ok: ['up', '✓ Chargée dans League. Elle suit la sélection.'], idle: ['mute', i.auto ? 'Se chargera quand ton champion sera verrouillé.' : 'Chargement…'], edited: ['warn', 'Tu as modifié la page ou choisi une autre : le suivi est arrêté pour cette partie.'], full: ['down', 'Plus de place pour une page. Supprime une de tes pages dans League, puis réessaie.'], error: ['down', `League a refusé la page : ${i.error}. Nouvel essai dans quelques secondes.`] }[i.status];
  const again = i.status === 'edited' || i.status === 'full' ? `<button class="btn" data-runes="page=${encodeURIComponent(r.pages[0].id)}">${i.status === 'full' ? 'Réessayer' : 'Remettre les runes conseillées'}</button>` : '';
  return `<div class="imp" role="status"><span class="${x[0]}">${esc(x[1])}</span>${again}${off}</div>`;
}
/** Pages de Riot, la plus adaptée en premier. */
function runesHtml(r) {
  if (!r?.pages.length) return '';
  const [p, ...others] = r.pages; const reasons = (x, n) => x.why.slice(0, n).map((y) => `<li>${esc(y.t)}</li>`).join('');
  const basis = r.enemies || r.allies ? `Adaptées à ${[r.allies && plural(r.allies, 'allié'), r.enemies && plural(r.enemies, 'adversaire')].filter(Boolean).join(' et ')} pour l’instant` : 'S’adapteront dès que des champions seront connus';
  return `<section class="runes"><h2>Runes pour ${esc(r.champion.name)} <small class="mute">${basis}</small></h2>${importHtml(r)}<div class="rp">${rune(p.key, 'kst')}<div><div class="rl">${p.main.map((x) => rune(x)).join('')}</div><div class="rl">${p.sub.map((x) => rune(x)).join('')}</div><div class="rl sh">${p.shards.map((x) => rune(x)).join('')}</div></div></div>
  ${p.swaps.length ? `<ul class="swaps">${p.swaps.map((x) => `<li><b>${esc(x.name)}</b> : ${esc(x.because)}.</li>`).join('')}</ul>` : ''}
  <ul class="rw">${reasons(p, 3)}</ul>
  ${others.map((x) => `<div class="ro">${rune(x.key)}${r.own && r.import ? `<button class="lk2" data-runes="page=${encodeURIComponent(x.id)}">Utiliser</button>` : ''}<span class="mute sm">avec ${x.sub.map((y) => esc(y.name)).join(', ')}${x.swaps.length ? `, ${plural(x.swaps.length, 'rune')} à changer` : ''}${x.why[0] ? `. ${esc(x.why[0].t)}` : ''}</span></div>`).join('')}
  <p class="mute sm">${r.import?.active ? '' : `Sans import, choisis la page dans les runes recommandées de League${p.swaps.length ? ', puis change toi-même les runes encadrées' : ''}. `}Les remplacements suivent les règles de LoL Coach, pas des taux de victoire.</p></section>${kitHtml(r)}`;
}
/** Sorts d'invocateur et ordre des compétences, sous les runes. */
function kitHtml(r) {
  const l = r.spells || []; const k = r.skills; if (!l.length && !k) return '';
  const i = r.own && l.length ? r.spellImport : null; const pc = (x) => `${Math.round(100 * x)} %`; const pick = (x) => `pick=${x.ids.join('-')}`;
  const fact = (x) => (x.n ? `Pris dans ${pc(x.share)} des parties, ${pc(x.win)} de victoires (${x.n.toLocaleString('fr-FR')} parties classées)` : 'Choix de Riot pour ce champion');
  const state = { ok: ['up', '✓ Choisis dans League.'], idle: ['mute', 'Se choisiront quand ton champion sera verrouillé et ton rôle connu.'], edited: ['warn', 'Tu as changé tes sorts : LoL Coach n’y touche plus pour cette partie.'], error: ['down', `League a refusé les sorts : ${i?.error}. Nouvel essai dans quelques secondes.`] }[i?.status];
  const imp = !i ? '' : !i.active ? '<div class="imp"><button class="btn go" data-spells="auto=1">Choisir ces sorts à chaque partie</button><span class="mute sm">Un sort déjà choisi garde sa touche, D ou F.</span></div>'
    : `<div class="imp" role="status"><span class="${state[0]}">${esc(state[1])}</span>${i.status === 'edited' ? `<button class="btn" data-spells="${pick(l[0])}">Remettre les sorts conseillés</button>` : ''}${i.auto ? '<button class="lk2" data-spells="auto=0">Ne plus choisir mes sorts</button>' : ''}</div>`;
  const pairs = l.map((x, n) => `<div class="sp">${n ? '<b class="mute sm">Autre choix courant</b>' : ''}<div class="rl">${x.spells.map((y) => rune(y)).join('')}${n && i ? `<button class="lk2" data-spells="${pick(x)}">Utiliser</button>` : ''}</div><p class="mute sm">${fact(x)}</p></div>`).join('');
  const order = k ? `<div><h3>Compétences</h3><div class="sk">${k.max.map((x) => `<span class="rune" title="${esc(x.name)}">${x.icon ? `<img src="${esc(x.icon)}" alt="">` : ''}<b>${x.key}</b></span>`).join('<i aria-hidden="true">›</i>')}</div><p class="mute sm">À améliorer dans cet ordre${k.ult ? ', et R dès qu’il est disponible' : ''}.${k.from ? ` Riot n’a rien prévu pour ton rôle : c’est l’ordre du rôle ${ROLE[k.from]}.` : ''}</p><p class="sm">Premiers niveaux : <b>${k.first.join(', ')}</b></p><p class="mute sm">Ordre recommandé par Riot.</p></div>` : '';
  return `<section class="runes"><h2>Sorts et compétences</h2><div class="kit">${l.length ? `<div><h3>Sorts d’invocateur</h3>${imp}${pairs}</div>` : ''}${order}</div></section>`;
}

/** Ordre du premier clear, en jungle. */
function clearHtml(c) {
  if (!c) return '';
  return `<section class="runes"><h2>Premier clear possible avec ${esc(c.champion)}</h2><ol class="way">${c.camps.map((x) => `<li class="k-${x.id}">${x.name}</li>`).join('')}<li class="k-end">Vers le ${c.lane}</li></ol>
  <ul class="rw">${c.why.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p class="mute sm">Trajet établi par des règles de LoL Coach, pas par des statistiques. Il peut changer quand les équipes se dévoilent.</p></section>`;
}

/** Plan de lane, pour les autres rôles. */
function laneHtml(l) {
  if (!l) return '';
  return `<section class="runes"><h2>Plan de lane avec ${esc(l.champion)}</h2>${l.style ? `<p class="do ${l.c}">${esc(l.style)}</p>` : ''}
  <ul class="rw">${l.why.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p class="mute sm">Plan établi par des règles de LoL Coach à partir du profil des champions, pas par des statistiques.</p></section>`;
}

/** Place chaque joueur sur la ligne de son rôle, pour voir les face-à-face. */
function lines(players) {
  const out = Object.fromEntries(Object.keys(ROLE).map((r) => [r, null])); const rest = [];
  for (const p of players) if (p.role in out && !out[p.role]) out[p.role] = p; else rest.push(p);
  for (const p of rest.filter((x) => x.name)) { const r = Object.keys(out).find((k) => !out[k]); if (r) out[r] = { ...p, role: null }; }
  return out;
}
function team(title, players, s, side) {
  const byRole = !s.aram; const l = byRole ? Object.entries(lines(players)) : players.map((p) => [null, p]);
  return `<section class="team ${side}"><h2>${title}</h2><ul>${l.map(([r, p]) => {
    const mine = side === '' && p?.me; const foe = side === 'r' && r && r === s.role;
    return `<li class="${mine ? 'me' : foe ? 'foe' : ''} ${p?.intent ? 'int' : ''}">${img(p)}<span>${p?.name ? esc(p.name) : '<span class="mute">À venir</span>'}<small>${r ? ROLE[r] : ''}${mine ? ' (toi)' : p?.intent && p?.name ? ' (envisagé)' : ''}</small></span></li>`;
  }).join('')}</ul></section>`;
}
function live() {
  const s = S.select;
  if (!s) return home();
  const title = { planning: 'Annonce ton champion', ban: 'À toi de bannir', pick: 'À toi de choisir', locked: 'Champion verrouillé', wait: 'En attente de ton tour' }[s.step];
  const sub = s.aram ? `${esc(s.mode || 'ARAM')}${s.bench ? ' : champions disponibles sur le banc' : ''}` : s.opponent ? `${s.role === 'JUNGLE' ? 'Jungler adverse' : 'Adversaire direct'} probable : ${esc(s.opponent.name)}` : 'Ton adversaire direct n’est pas encore connu';
  const locked = s.step === 'locked' && s.mine; // une fois verrouillé, c'est ton champion qui compte
  const top = locked ? s.mine : s.picks[0]; const others = locked ? [] : s.picks.slice(1).filter((p) => p.id !== s.mine?.id);
  const current = !locked && s.mine && s.mine.id !== top?.id ? `<h2 class="cur">Ton choix actuel</h2>${pickRow(s.mine)}` : '';
  const fresh = !locked && s.fresh && s.fresh.id !== s.mine?.id ? `<h2 class="cur">À essayer</h2>${pickRow(s.fresh)}<p class="mute sm">Conseillé dans ton profil, mais tu le joues peu : compte quelques parties d’adaptation avant de le prendre en classée.</p>` : '';
  const rn = runesHtml(s.runes) + clearHtml(s.clear) + laneHtml(s.lane);
  const tips = s.banTips?.length && ['planning', 'ban', 'wait'].includes(s.step) && !s.opponent
    ? `<section class="banrow"><h2>Bans conseillés</h2>${s.banTips.map((b) => `<div class="chip">${img(b)}<span>${esc(b.name)}<small>${esc(b.reason)}</small></span></div>`).join('')}</section>` : '';
  return `<div id="sel"><div class="clock"><div class="n" id="n"></div><div><h1>${title}</h1><p class="mute">${sub}</p></div>${s.aram ? '' : seg('role', ROLE, s.role, 'Ton rôle')}</div><div class="bar"><i id="b"></i></div>
  <div class="draft">${team('Ton équipe', [{ ...s.me, me: true }, ...s.allies], s, '')}
  <div class="mid">${tips}${top ? lead(top) + current + (s.runes?.own ? rn : '') + (others.length ? `${current || (s.runes?.own && rn) ? '<h2 class="cur">Autres choix</h2>' : ''}${others.map(pickRow).join('')}` : '') + (s.runes?.own ? '' : rn) : '<div class="empty"><h1>Choisis ton rôle</h1><p class="mute">Les suggestions en dépendent. Le client ne l’a pas communiqué pour ce mode.</p></div>'}
  ${s.close?.length ? `<p class="sm" style="margin-top:14px">${esc([s.picks[0].name, ...s.close].join(', '))} se valent : prends celui que tu maîtrises le mieux.</p>` : ''}${fresh}
  <p class="mute sm" style="margin-top:14px;max-width:70ch">Score calculé sur ${plural(s.games, 'partie')} de ton historique, ta maîtrise, les compositions${S.stats && !s.aram ? ` et ${source(S.stats)}` : ''}. Ce n’est pas une probabilité de victoire.</p></div>
  ${s.enemies.length ? team('Équipe adverse', s.enemies, s, 'r') : '<section class="team r"><h2>Équipe adverse</h2><p class="mute">Cachée dans ce mode</p></section>'}</div>
  ${s.bans.length ? `<div class="bans" aria-label="Champions bannis">${s.bans.map((b) => `<img src="${esc(b.icon)}" alt="${esc(b.name)}" title="${esc(b.name)} (banni)">`).join('')}</div>` : ''}</div>`;
}

// ---------- types de remarques ----------
// Une couleur par catégorie, une icône par remarque. Le bleu et le corail restent réservés à favorable / défavorable.
const CATS = { survie: 'Survie', eco: 'Or et farm', combat: 'Combats', vision: 'Vision', objectif: 'Objectifs' };
const KIND = {
  earlyDeaths: ['survie', 'skull'], deaths: ['survie', 'tomb'], deathShare: ['survie', 'tomb'], gankFew: ['combat', 'crowd'], gankLess: ['combat', 'gank'], dead: ['survie', 'hourglass'], deep: ['survie', 'pin'], outnumbered: ['survie', 'crowd'], solo: ['survie', 'swords'],
  cs: ['eco', 'coin'], early: ['eco', 'fall'], swing: ['eco', 'bolt'], held: ['eco', 'purse'], build: ['eco', 'shield'],
  kp: ['combat', 'target'], dmg: ['combat', 'burst'], vision: ['vision', 'eye'], control: ['vision', 'ward'], contest: ['objectif', 'flag'], costly: ['objectif', 'alarm'],
};
// Mesures du profil rattachées à la remarque la plus proche.
for (const [k, like] of Object.entries({ csMin: 'cs', cs5: 'cs', cs10: 'cs', goldMin: 'cs', heldHigh: 'held', gold10: 'early', gold15: 'early', xp10: 'early', lvl6: 'early', earlyTake: 'kp', dmgMin: 'dmg', dmgShare: 'dmg', dmgPerGold: 'dmg', ccMin: 'dmg', visionMin: 'vision', controlWards: 'control', wards: 'control', wardsKilled: 'control', epicMe: 'contest', epicRate: 'contest', objDmg: 'contest' })) KIND[k] = KIND[like];
KIND.turretDmg = ['objectif', 'tower'];
const kind = (id) => KIND[id] || ['combat', 'target'];
const ico = (id) => { const [c, g] = kind(id); return `<span class="ico c-${c}"><svg viewBox="0 0 24 24" aria-hidden="true">${GLYPH[g]}</svg></span>`; };
/** Regroupe par catégorie. La liste arrive triée : la catégorie de la remarque la plus coûteuse passe en premier. */
function byCat(items, draw) {
  const m = new Map(); for (const x of items) { const c = kind(x.id)[0]; m.set(c, [...(m.get(c) || []), x]); }
  return [...m].map(([c, l]) => `<div class="cat"><h3 class="ct c-${c}">${CATS[c]}</h3>${l.map(draw).join('')}</div>`).join('');
}
const note = (x, fact, muted) => `<div class="tip">${ico(x.id)}<div><h4>${esc(x.title)}</h4><p class="${muted ? 'mute' : ''}">${fact}</p>${x.tip ? `<p class="do">${esc(x.tip)}</p>` : ''}</div></div>`;

// ---------- objectif ----------
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg>';
const steps = (streak, need) => `<span class="steps" role="img" aria-label="${plural(streak, 'réussite')} de suite sur ${need}">${Array.from({ length: need }, (_, i) => `<i class="${i < streak ? 'on' : ''}">${i < streak ? CHECK : ''}</i>`).join('')}</span>`;
const kindTag = (id) => `<p class="ct c-${kind(id)[0]}">${CATS[kind(id)[0]]}</p>`;
const goalHead = (o) => `<div class="fh">${ico(o.id)}<div>${kindTag(o.id)}<h1>${esc(o.title)}</h1></div></div>`;
const goalSteps = (o) => `<div class="gs">${steps(o.streak, o.need)}<span>${o.streak ? `${plural(o.streak, 'réussite')} de suite. Encore ${o.need - o.streak} pour valider.` : `Réussis-le ${o.need} parties de suite pour le valider.`}</span></div>`;
/** Une colonne par partie, avec la limite à respecter. Les parties d'avant l'objectif sont estompées. */
function goalChart(o) {
  const mx = Math.max(o.target, ...o.series.map((x) => x.v), 1e-9) * 1.08;
  return `<div class="gc" role="group" aria-label="Résultat de chaque partie">${o.series.map((x) => `<button data-g="${x.gameId}" class="${x.ok ? 'ok' : 'ko'} ${x.counts ? '' : 'old'}" title="${esc(x.text)}, ${new Date(x.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}" aria-label="${esc(x.text)}, ${x.ok ? 'réussi' : 'manqué'}"><b>${num(x.v, 1)}</b><i style="height:${(100 * x.v / mx).toFixed(1)}%"></i></button>`).join('')}<span class="gl" style="bottom:${(100 * o.target / mx).toFixed(1)}%"></span></div>
  <div class="key"><span><i class="sw ok"></i>Réussi</span><span><i class="sw ko"></i>Manqué</span><span><i class="sw line"></i>${o.max ? 'Maximum' : 'Minimum'} : ${num(o.target, 1)}</span>${o.series.some((x) => !x.counts) ? '<span>Estompé : avant le choix de l’objectif</span>' : ''}</div>`;
}
function goalPage(p) {
  const { current: o, done } = list.goal;
  return `<div class="cols"><section>${o ? `<h2>Objectif en cours</h2>${goalHead(o)}<p class="do">${esc(o.tip)}</p>${goalSteps(o)}
    <p class="mute">${o.played ? `${plural(o.played, 'partie')} depuis le début de cet objectif.` : 'Il commence à ta prochaine partie.'} Avant, tu le réussissais ${o.base.ok} fois sur ${o.base.n}. Seules les parties ${ROLE[o.role]} comptent.</p>
    <button class="btn" data-goal="next">Choisir un autre objectif</button>` : '<h2>Aucun objectif</h2><p class="mute">Tu tiens déjà tous les paliers liés à tes défauts récurrents. Un nouvel objectif apparaîtra si un défaut revient.</p>'}</section>
    <div class="stack">${o ? `<section><h2>Tes ${o.series.length} dernières parties</h2>${goalChart(o)}</section>` : ''}
    <section><h2>Objectifs validés</h2>${done.length ? done.map((x) => `<div class="cr">${ico(x.id)}<span>${esc(x.title)}</span><span class="mute">${new Date(x.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}, en ${plural(x.n, 'partie')}</span></div>`).join('') : '<p class="mute">Aucun pour l’instant. Chaque objectif validé s’ajoute ici.</p>'}</section></div></div>`;
}
const goalResult = (r) => `<section class="gr ${r.ok ? 'ok' : 'ko'}">${ico(r.id)}<div><h2>${r.streak >= r.need ? 'Objectif validé' : r.ok ? 'Objectif réussi' : 'Objectif manqué'}</h2><p>${esc(r.title)}. Résultat : ${esc(r.text)}.</p></div>${steps(r.streak, r.need)}</section>`;

// ---------- accueil ----------
const wl = (games) => `<div class="wl" role="group" aria-label="Résultats, du plus ancien au plus récent">${games.slice().reverse().map((g) => `<button class="${g.win ? 'w' : 'l'}" data-g="${g.gameId}" aria-label="${g.win ? 'Victoire' : 'Défaite'} avec ${esc(g.champion?.name)}" title="${g.win ? 'Victoire' : 'Défaite'} avec ${esc(g.champion?.name)}, ${g.k}/${g.d}/${g.a}"></button>`).join('')}</div>`;
const trendFact = (x, t) => `Dans ${x.n} de tes ${t.total} dernières parties, dont ${plural(x.losses, 'défaite')}`;

const LEGEND = [['crowd', 'up', 'La phrase en haut à gauche signale ce qui compte maintenant, par exemple « Bot en avance face à Jinx » ou « Jax est en forme ». La décision reste la tienne'], ['purse', 'c-eco', 'Or à dépenser'], ['coin', 'c-eco', 'Total de sbires à atteindre, ou prix d’un achat'], ['ward', 'c-vision', 'Balise de contrôle à acheter'], ['skull', 'c-survie', 'Survie : ne pas mourir pendant le délai'], ['target', 'c-combat', 'Participation à une élimination'], ['eye', 'c-vision', 'Support : score de vision à faire monter'], ['next', 'mute', 'Ce qui vient ensuite'], ['gank', 'c-combat', 'Gank envisageable : lane nettement en avance et cible peu mobile, déjà morte au moins une fois. Vérifie la mini-carte avant d’y aller'], ['help', 'up', 'Allié en avance'], ['next', 'mute', 'Avant 3:30 en jungle : un ordre de camps possible, puis la lane la plus proche'], ['up', 'c-vision', 'Avant 3:30 : compétences des premiers niveaux, puis l’ordre dans lequel les améliorer, selon Riot'], ['alert', 'down', 'Adversaire dangereux. Avant 14 min : le jungler adverse si tu joues jungle, sinon ton adversaire de lane s’il a pris l’avantage'], ['tower', 'up', 'Plus nombreux : moment favorable pour une tourelle ou un objectif'], ['shield', 'down', 'Danger, ou joueur dont cet achat te protège'], ['cut', 'down', 'Achat qui réduit les soins de ce joueur'], ['flag', 'mute', 'Ton objectif suivi']];
/** Paliers d'allègement du bandeau, celui du rang actuel mis en avant. */
function fadeHtml() {
  const now = fadeLevel(S.me?.rank?.tier);
  return `<details class="leg fade"><summary>Il s’allège avec ton rang : ${now ? `palier ${FADE[now].name}` : 'tout est affiché jusqu’à Or'}</summary><ol>${FADE.map((x, i) => `<li${i === now ? ' aria-current="step"' : ''}><b>${x.name}</b><span>${x.text}</span></li>`).join('')}</ol><p class="mute">Chaque palier garde les retraits des précédents. Seul ton rang en solo/duo compte.</p></details>`;
}
/** Réglages du bandeau affiché par-dessus le jeu. */
function bandHtml() {
  if (!S.band) return '';
  return `<section><h2>Bandeau en jeu</h2><p class="mute sm">Il enchaîne des missions courtes et lit le tableau des scores pour signaler ce qui compte : un achat possible, un allié en avance, un adversaire dangereux. Il informe, tu décides, et il ne bloque pas tes clics.</p>
  <details class="leg"><summary>Que veulent dire les icônes ?</summary><ul>${LEGEND.map(([g, c, x]) => `<li><span class="${c}"><svg viewBox="0 0 24 24" aria-hidden="true">${GLYPH[g]}</svg></span>${x}</li>`).join('')}</ul></details>
  ${fadeHtml()}
  ${S.windowed === false ? '<p class="warn">League est en plein écran : le bandeau risque de rester caché. Dans les options vidéo du jeu, choisis « Sans bordure ».</p>' : ''}
  <div class="bs">${seg('band', { 1: 'Activé', 0: 'Désactivé' }, S.band.on ? '1' : '0', 'Bandeau en jeu')}${S.band.on ? seg('bandpos', { tl: 'Haut gauche', tc: 'Haut centre', ml: 'Milieu gauche' }, S.band.pos, 'Position du bandeau') : ''}</div>
  ${S.band.on ? '<p class="mute sm">Clique sur une position pour voir un aperçu de 8 secondes sur ton écran.</p>' : ''}</section>`;
}

/** Partie accélérée : tes champions choisis dans le salon. */
function slotsHtml() {
  return S.slots?.length ? `<div class="cols" style="margin-bottom:24px">${S.slots.map((x) => `<div>${runesHtml(x.runes) || `<section class="runes"><h2>${esc(x.name)}</h2><p class="mute">Aucune page de runes proposée par Riot.</p></section>`}${laneHtml(x.lane)}</div>`).join('')}</div>` : '';
}

/** Premier lancement : connexion, analyse des vraies parties, puis direct. */
function welcome(step, title, text, part) {
  const steps = ['Connexion à League', 'Analyse de tes parties', 'En direct'];
  return `<div class="empty"><ol class="steps">${steps.map((x, i) => `<li class="${i < step ? 'ok' : i === step ? 'on' : ''}"${i === step ? ' aria-current="step"' : ''}><span class="gi">${i < step ? svg('check') : i + 1}</span>${x}</li>`).join('')}</ol>
  <h1>${title}</h1>${part == null ? '' : `<div class="load" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(100 * part)}"><i style="width:${(100 * part).toFixed(1)}%"></i></div>`}<p class="mute">${text}</p></div>`;
}
function home() {
  if (!S.connected) return welcome(0, 'Ouvre le client League of Legends', 'La connexion se fait toute seule dès que tu es identifié. Aucun mot de passe ni clé Riot n’est nécessaire.');
  const playing = ['InProgress', 'GameStart', 'Reconnect'].includes(S.phase);
  const phase = playing ? (S.playing ? `Partie en cours avec ${esc(S.playing.name)}. ` : 'Partie en cours. ') + 'L’analyse s’ouvrira ici dès la fin.' : S.pending ? 'Partie terminée. Récupération des statistiques…' : 'Les suggestions s’ouvriront dès la sélection des champions.';
  const p = list?.profile; const g = list?.games?.[0]; const side = playing && S.mode && !S.mode.rank;
  if (!g && (S.sync || !S.synced)) return welcome(1, 'Analyse de tes dernières parties', S.sync?.total ? `${S.sync.done} sur ${S.sync.total}. Tes conseils partent de tes vraies parties ; le direct s’ouvre juste après.` : 'Lecture de ton historique dans le client League…', S.sync?.total ? S.sync.done / S.sync.total : 0);
  if (!g) return welcome(2, S.syncFailed ? 'Historique indisponible pour l’instant' : 'Prêt pour ta première partie', S.syncFailed ? 'Le client League n’a pas donné tes parties. Nouvel essai automatique dans quelques minutes ; le direct fonctionne déjà.' : `Aucune partie récente à analyser. ${phase}`);
  const t = p?.trends; const o = list.goal?.current; const first = t?.items[0];
  const rest = (t?.items || []).filter((x) => x.id !== (o || first)?.id);
  return `<section class="splash focus">${art((playing && S.playing) || p?.champs[0] || g.champion)}<p class="mute">${phase}</p>${side ? `<p class="mute">${esc(S.mode.name)} : cette partie ne compte ni pour ton objectif ni pour ton profil.${S.mode.band ? '' : ' Le bandeau reste masqué dans ce mode.'}</p>` : ''}
  ${o ? `<p class="obj">${playing && !side ? 'Ton objectif pour cette partie' : 'Ton objectif pour la prochaine partie'}</p>${goalHead(o)}<p class="do">${esc(o.tip)}</p>${goalSteps(o)}` : first ? `${goalHead(first)}<p>${trendFact(first, t)}. C’est ta priorité pour la prochaine partie.</p><p class="do">${esc(first.tip)}</p>` : '<h1>Aucun défaut récurrent</h1><p>Continue comme ça, l’analyse se met à jour après chaque partie.</p>'}</section>
  ${slotsHtml()}
  <div class="home"><section>${rest.length ? `<h2>À travailler ensuite</h2>${byCat(rest, (x) => note(x, trendFact(x, t), true))}` : ''}</section>
  <div class="stack"><section><h2>Dernière partie</h2><button class="splash last" data-g="${g.gameId}">${art(g.champion)}<h3 class="${g.win ? 'up' : 'down'}">${g.win ? 'Victoire' : 'Défaite'}</h3><p>${esc(g.champion?.name)}${g.role ? ', ' + ROLE[g.role] : ''}</p><p class="num" style="font-size:24px;margin-top:10px">${g.k} / ${g.d} / ${g.a}</p></button></section>
  ${bandHtml()}
  <section><h2>Tes ${Math.min(20, list.games.length)} derniers résultats</h2>${wl(list.games.slice(0, 20))}<p class="mute sm" style="margin-top:6px">En haut, une victoire. En bas, une défaite. La plus récente est à droite.</p></section>
  ${p ? `<section><h2>Tes champions</h2>${p.champs.slice(0, 4).map((c) => `<div class="cr">${img(c)}<span>${esc(c.name)}</span><span class="mute">${c.w} V, ${c.n - c.w} D</span></div>`).join('')}</section>` : ''}</div></div>`;
}

// ---------- carte ----------
const X = (x, y, s = 230) => `M${x - s} ${y - s}L${x + s} ${y + s}M${x - s} ${y + s}L${x + s} ${y - s}`;
/** Carte vue avec ta base en bas à gauche. */
function mapHtml(deaths, takes, label) {
  const p = (xy) => [xy[0], 14800 - xy[1]];
  return `<div class="map"><img src="${esc(list.map)}" alt=""><svg viewBox="0 0 14800 14800" role="img" aria-label="${label}">
  ${takes.map((t) => { const [x, y] = p(t.xy); return `<g data-t="${t.t}"><circle class="o" cx="${x}" cy="${y}" r="240"/></g>`; }).join('')}
  ${deaths.map((d) => { const q = X(...p(d.xy)); return `<g data-t="${d.t}"><path class="xb" d="${q}"/><path class="x" d="${q}"/></g>`; }).join('')}</svg></div>
  <div class="key"><span><svg viewBox="0 0 14 14"><path d="M2 2L12 12M2 12L12 2" stroke="var(--downf)" stroke-width="2.6"/></svg>Mort</span>${takes.length ? '<span><svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="5" fill="var(--upf)"/></svg>Élimination ou assistance</span>' : ''}<span>Ta base est en bas à gauche</span></div>`;
}

// ---------- profil ----------
/** Barre d'écart relatif entre toi et la référence : à droite = au-dessus, bleu = favorable. */
function dv(me, ref, better) {
  if (me == null || ref == null) return '';
  const raw = ref ? (me - ref) / Math.abs(ref) : me ? 1 : 0, r = Math.max(-1, Math.min(1, raw / 0.6)); // barre pleine à 60 % d'écart
  const bar = Math.abs(raw) < 0.01 ? '' : `<i class="${r > 0 ? 'pos' : 'neg'} ${better ? (r * better > 0 ? 'fav' : 'unf') : ''}" style="width:${(Math.abs(r) * 48).toFixed(1)}%"></i>`;
  return `<div class="dvw"><div class="dv">${bar}</div><span>${ref ? sign(Math.round(100 * raw)) + ' %' : ''}</span></div>`;
}
function gapRow(r) {
  const mx = Math.max(r.me, r.opp, 1e-9); const w = (x) => `${Math.max(0, 100 * x / mx).toFixed(1)}%`;
  return `<div class="gap ${r.score > 0 ? 'good' : ''}"><h3>${ico(r.key)}${esc(r.label)}</h3><div class="pair"><span>Toi</span><i class="i-me" style="width:${w(r.me)}"></i><b>${num(r.me, r.d)}</b><span class="mute">Eux</span><i class="i-opp" style="width:${w(r.opp)}"></i><b class="mute">${num(r.opp, r.d)}</b></div>${r.score < 0 && r.tip ? `<p class="do">${esc(r.tip)}</p>` : ''}</div>`;
}
/** Toi face aux joueurs des rangs collectés, à champion et résultat égaux. */
function peersHtml(r, who) {
  return r ? `<section style="margin-top:34px"><h2>Face aux ${who} ${tiers(r.tiers)}</h2><p class="mute" style="max-width:76ch;margin-bottom:12px">Tes ${r.n} dernières parties classées solo (${plural(r.w, 'victoire')}). Chacune est comparée à la moyenne des joueurs du même champion, victoires avec victoires et défaites avec défaites. En gras coloré, un écart régulier ; les autres peuvent être dus au hasard.${S.stats && !S.stats.near ? ' Ton rang n’est pas encore couvert : ces rangs sont les plus proches, donc une partie de l’écart peut venir de là.' : ''}</p>
    <div class="scroll"><table><thead><tr><th></th><th>Toi</th><th>Eux</th><th>Écart</th></tr></thead><tbody>${r.rows.map((x) => `<tr><td>${esc(x.label)}</td><td class="v ${x.clear ? cls(x.score) : ''}">${num(x.me, x.d)}</td><td>${num(x.ref, x.d)}</td><td>${dv(x.me, x.ref, x.better)}</td></tr>`).join('')}</tbody></table></div></section>` : '';
}
const PROF = {
  lp: () => lpHtml(list.lp),
  gank: (p) => gankProfile(p.ganks),
  goal: (p) => goalPage(p),
  sum: (p, who) => `<div class="cols"><section><h2>À travailler en priorité</h2>${byCat(p.trends.items, (x) => note(x, trendFact(x, p.trends), true)) || `<p class="mute">Aucun défaut récurrent sur ${p.trends.total} parties.</p>`}</section>
    <section><h2>Tes écarts les plus nets avec les autres ${who}</h2>${[...p.weak, ...p.strong].map(gapRow).join('') || '<p class="mute">Aucun écart net pour l’instant. Il faut au moins 8 parties au même rôle.</p>'}</section></div>${peersHtml(p.peers, who)}${S.stats ? '' : peersHint(who)}`,
  deaths: (p, who) => {
    const d = p.deaths; const T = p.toll; const W = { all: [0, 1e9], early: [0, 14], mid: [14, 25], late: [25, 1e9] }[ui.when];
    const pts = d.points.filter((x) => x.t == null || (x.t >= W[0] * 60000 && x.t < W[1] * 60000));
    const row = ([a, n]) => { const v = Math.round(100 * n / Math.max(1, d.total)); return `<li><span>${esc(a)}</span><span class="t"><i style="width:${v}%"></i></span><b>${v} %</b></li>`; };
    const col = (x, t) => (x ? `<div><h3>${t} (${x.n})</h3>${tollRows([['Toi', x.me, 'me'], ['Un allié', x.ally, 'ally'], ['Un adversaire', x.foe, 'foe'], [who === 'junglers' ? 'Le jungler adverse' : 'Ton adversaire direct', x.opp, 'foe']])}</div>` : '');
    const persp = T ? `<section style="margin-bottom:28px"><h2>Tes morts à côté de celles des autres</h2><p>Tu représentes ${num(T.all.share, 0)} % des morts de ton équipe (part habituelle à ton rôle : ${T.norm} %). Tu es mort nettement plus que ta part dans ${T.most} parties sur ${T.all.n}.</p><div class="cols" style="margin-top:12px">${col(T.win, 'Victoires')}${col(T.loss, 'Défaites')}</div><p class="mute sm" style="margin-top:8px">Morts par partie, en moyenne.</p></section>` : '';
    return `${persp}<div class="cols"><section><div class="head" style="margin-bottom:14px">${seg('when', { all: `Toutes (${d.total})`, early: `Avant 14 min (${d.early})`, mid: `14 à 25 min (${d.mid})`, late: `Après (${d.late})` }, ui.when, 'Moment de la partie').replace('class="seg"', 'class="seg" style="margin:0"')}</div>${mapHtml(pts, [], 'Position de tes morts sur la carte')}</section>
    <div class="stack"><section><h2>Où tu meurs</h2><ul class="facts">${d.zones.slice(0, 5).map((z) => row([cap(z.zone), z.n])).join('')}</ul></section>
    <section><h2>Dans quelles conditions</h2><ul class="facts">${[['Contre 3 adversaires ou plus', d.outnumbered], ['En un contre un', d.solo], ['Une tourelle tombe dans les 45 s', d.tower], ['L’adversaire prend un objectif dans les 45 s', d.objective]].map(row).join('')}</ul></section>
    ${d.killers.length ? `<section><h2>Champions qui te tuent le plus</h2>${d.killers.map((k) => `<div class="cr">${img(k)}<span>${esc(k.name)}</span><span class="mute">${k.n} fois</span></div>`).join('')}</section>` : ''}</div></div>`;
  },
  champs: (p, who) => {
    const F = { csMin: ['Sbires par minute', 1, 1], kp: ['Participation aux éliminations (%)', 0, 1], deaths: ['Morts', 1, -1], visionMin: ['Vision par minute', 2, 1], gd15: ['Écart d’or à 15 min', 0, 1] };
    return `<div class="stack">${styleHtml(p.style, who)}<section><h2>Tes champions</h2><div class="scroll"><table><thead><tr><th></th><th>Bilan</th><th>KDA</th><th>Sbires/min</th><th>Participation</th><th>Écart d’or à 15 min</th><th>Dégâts/min</th></tr></thead><tbody>${p.champs.map((c) => `<tr><td>${img(c)}${esc(c.name)}</td><td>${c.w} V, ${c.n - c.w} D</td><td>${num(c.kda)}</td><td>${num(c.csMin)}</td><td>${num(c.kp, 0)} %</td><td class="${cls(c.gd15)}">${c.gd15 == null ? '–' : sign(Math.round(c.gd15))}</td><td>${num(c.dmgMin, 0)}</td></tr>`).join('')}</tbody></table></div></section>
    ${picksHtml(list.picks)}
    ${p.form ? `<section style="max-width:760px"><h2>Tes 5 dernières parties face aux précédentes</h2><div class="scroll"><table><thead><tr><th></th><th>5 dernières</th><th>Avant</th><th>Évolution</th></tr></thead><tbody>${p.form.map((f) => `<tr><td>${F[f.key][0]}</td><td class="v">${num(f.last, F[f.key][1])}</td><td>${num(f.before, F[f.key][1])}</td><td>${dv(f.last, f.before, F[f.key][2])}</td></tr>`).join('')}</tbody></table></div></section>` : ''}</div>`;
  },
  all: (p, who) => `<p class="mute" style="max-width:76ch">La barre part du centre : à droite, tu es au-dessus des autres ${who} ; à gauche, en dessous. Bleu t’est favorable, corail défavorable. Le texte en gras coloré signale un écart régulier, les autres peuvent être dus au hasard. Une défaite fait aussi baisser la plupart de ces chiffres.${p.tanky ? ' Tu joues surtout des champions résistants : des dégâts plus bas sont normaux.' : ''}</p>
    <div class="scroll"><table><thead><tr><th></th><th>Toi</th><th>Autres ${who}</th><th>Écart</th></tr></thead><tbody>${p.table.map((t) => `<tr class="h"><td colspan="4">${t.title}</td></tr>` + t.rows.map((r) => `<tr><td>${esc(r.label)}</td><td class="v ${r.clear ? cls(r.score) : ''}">${num(r.me, r.d)}</td><td>${num(r.opp, r.d)}</td><td>${dv(r.me, r.opp, r.better)}</td></tr>`).join('')).join('')}</tbody></table></div>`,
};
function prof() {
  const p = list?.profile;
  if (!S.connected || !p) return S.connected && !S.sync ? '<div class="empty"><h1>Profil indisponible</h1><p class="mute">Joue une partie sur la Faille de l’invocateur pour créer ton profil.</p></div>' : home();
  const who = OPPS[p.role];
  return `<div class="head"><div><h1>${ROLE[p.role]}, ${plural(p.n, 'partie')}</h1><p class="mute">${plural(p.w, 'victoire')}, ${plural(p.n - p.w, 'défaite')}. Comparé aux ${who} que tu as affrontés.</p></div>${wl(list.games.filter((g) => g.role === p.role && !g.mode).slice(0, p.n))}
  ${seg('prof', { sum: 'Résumé', lp: 'LP', goal: 'Objectif', deaths: 'Morts', ...(p.ganks ? { gank: 'Ganks' } : {}), champs: 'Champions', all: 'Statistiques' }, ui.prof === 'gank' && !p.ganks ? (ui.prof = 'sum') : ui.prof, 'Partie du profil')}</div>${PROF[ui.prof](p, who)}`;
}

/** Champions adaptés à ton style. */
const CLASS = { tank: 'Tank', fighter: 'Combattant', mage: 'Mage', assassin: 'Assassin', marksman: 'Tireur', support: 'Support' };
const andList = (l) => l.join(', ').replace(/, ([^,]*)$/, ' et $1');
function styleHtml(s, who) {
  if (!s) return S.stats ? `<section><h2>Champions adaptés à ton style</h2><p class="mute">Il faut au moins 10 classées solo/duo à ton rôle. Cette liste apparaîtra toute seule.</p></section>` : '';
  const said = s.traits.filter((t) => t.clear).map((t) => t.text); const card = (x) => `<article class="pick">${img(x)}<div><h3>${esc(x.name)}</h3><p class="mute sm">${[x.classes.map((c) => CLASS[c] || c).join(' et ').replace(/ et (.)/, (_, c) => ' et ' + c.toLowerCase()), x.hard ? `difficulté ${x.hard} sur 3` : '', x.played ? `${x.played.w} V, ${x.played.n - x.played.w} D avec toi` : ''].filter(Boolean).join(' · ')}</p>${why(x, 3)}</div><div class="num" title="Points de victoire estimés">${sign(x.total)}</div></article>`;
  const col = (t, l, none) => `<div><h3>${t}</h3>${l.map(card).join('') || `<p class="mute">${none}</p>`}</div>`;
  return `<section class="sty"><h2>Champions adaptés à ton style</h2><p>${said.length ? `À champion et résultat égaux, ${andList(said)} que les ${S.stats?.near ? 'autres ' : ''}${who} ${ofRank()}. Voici les champions qui gagnent quand même avec ce jeu.` : `Tu joues à peu près comme les ${S.stats?.near ? 'autres ' : ''}${who} ${ofRank()}, donc ton style n’écarte aucun champion. Voici ceux qui gagnent le plus à ce rôle.`}</p>
  <div class="cols">${col('À essayer', s.learn, 'Aucun nouveau champion ne ressort nettement.')}${col('Que tu connais déjà', s.known, 'Aucun de tes champions ne ressort nettement.')}</div>
  ${s.avoid.length ? `<div class="cols av">${col('Moins faits pour toi', s.avoid, '')}</div>` : ''}
  <p class="mute sm">Chiffre à droite : points de victoire estimés face à un champion moyen, d’après ${s.n} de tes classées solo et ${num(S.stats?.matches, 0)} parties ${ofRank()}. C’est une tendance, pas une garantie, et un nouveau champion demande quelques parties d’adaptation. La liste suit ton jeu actuel et change avec lui.</p></section>`;
}
/** Pas de statistiques : dit comment obtenir la comparaison, ou qu'elle arrive. S.shipped : la version en contient, mais trop anciennes pour le patch. */
const peersHint = (who) => `<p class="mute" style="margin-top:34px">${S.collect?.status === 'running' ? `La comparaison avec les ${who} de ton rang apparaîtra après 500 parties recueillies.` : !S.shipped ? `Pour te comparer aux ${who} de ton rang, <button class="lk2" data-v="set">${S.collect?.key ? 'relance la collecte dans les paramètres' : 'ajoute ta clé Riot dans les paramètres'}</button>.` : `La comparaison avec les ${who} de ton rang reviendra avec la prochaine mise à jour de LoL Coach. Tu peux aussi <button class="lk2" data-v="set">${S.collect?.key ? 'relancer ta collecte' : 'ajouter ta clé Riot'}</button>.`}</p>`;

// ---------- paramètres ----------
const PORTAL = '<a href="https://developer.riotgames.com/" target="_blank" rel="noopener">developer.riotgames.com</a>';
const KEY_ERROR = {
  format: 'Ce texte ne contient pas de clé Riot complète. Elle commence par RGAPI- et compte 42 caractères.',
  refused: 'Riot refuse cette clé : elle a expiré ou a été remplacée. Copies-en une nouvelle sur le portail.',
  network: 'Riot ne répond pas. Vérifie ta connexion, puis réessaie.',
  demo: 'Indisponible en démonstration.', save: 'La clé n’a pas pu être enregistrée sur ce PC.',
};
const keyForm = () => `<form id="keyform"><label for="key">Ta clé Riot</label><div class="kf"><input id="key" type="password" autocomplete="off" spellcheck="false" placeholder="RGAPI-…" aria-describedby="keymsg"><button class="btn go">Vérifier et enregistrer</button></div><p id="keymsg" class="down" role="alert"></p></form>`;
const GUIDE = `<ol class="guide"><li>Connecte-toi sur ${PORTAL} avec ton compte Riot.</li><li>Copie la clé affichée sur la page d’accueil du portail. Elle est gratuite et valable 24 h, le temps de recueillir assez de parties pour un patch.</li><li>Colle-la ici. La collecte démarre toute seule et reprend là où elle en était.</li></ol>`;
const SAFE = '<p class="mute sm">Ta clé est personnelle : ne la donne à personne. Elle est enregistrée sur ce PC, dans le dossier de l’application, et n’est envoyée qu’à Riot. La collecte ne garde ni nom ni identifiant de joueur.</p>';
const about = (min) => (min < 90 ? `${Math.max(1, Math.round(min))} min` : `${Math.round(min / 60)} h`);
/** Où en est la collecte, en une phrase. */
function collectText(c) {
  const n = c.matches == null ? '' : `${num(c.matches, 0)} parties sur ${num(c.target, 0)}`;
  return {
    off: 'Collecte arrêtée. Les statistiques déjà recueillies restent utilisées.',
    running: n ? `${n} pour le patch ${esc(c.patch)}, encore ${about((c.target - c.matches) / (c.perMin || 25))} environ. ${c.matches < 500 ? 'Les chiffres servent à partir de 500 parties' : c.matches < 10000 ? 'Les chiffres servent déjà, et deviennent solides vers 10 000 parties' : 'Les chiffres sont déjà solides'}. Tu peux jouer pendant ce temps.` : 'Démarrage de la collecte…',
    noserver: 'Ouvre League une fois : l’application doit connaître ton serveur et ton rang.',
    done: `Terminé pour le patch ${esc(c.patch)} : ${n}. La collecte repartira au prochain patch.`,
    pause: `${n}. Aucune nouvelle partie pour l’instant : nouvel essai dans une heure.`,
    wait: `Interrompue : ${esc(c.error)}. Nouvel essai dans quelques minutes.`,
  }[c.status] || '';
}
/** Lettres des compétences, selon le clavier. */
function keysHtml(k) {
  if (!k) return ''; const name = { azerty: 'AZERTY', qwerty: 'QWERTY' }[k.found];
  return `<h2>Touches des compétences</h2><div class="bs" style="margin:12px 0">${seg('keys', { auto: `Automatique${name ? ` (${name})` : ''}`, azerty: 'A Z E R', qwerty: 'Q W E R' }, k.mode, 'Touches des compétences')}</div>
  <p class="mute" style="margin-bottom:34px">Lettres affichées pour l’ordre des compétences, dans l’application et dans le bandeau : <b>${k.letters.join('&nbsp;')}</b>. En automatique, elles suivent le clavier par défaut de Windows.</p>`;
}
function settings() {
  const c = S.collect; if (!c) return '';
  const intro = '<h1 style="font-size:30px;margin-bottom:22px">Paramètres</h1>' + `${keysHtml(S.keys)}<h2>Statistiques</h2><p>${S.stats ? `LoL Coach utilise ${source(S.stats)}, ${S.stats.shared ? 'fournies avec l’application' : 'recueillies avec ta clé'}. Elles servent aux picks, aux bans, aux runes, aux sorts et à ton profil.` : S.shipped ? 'Les statistiques fournies avec cette version sont trop anciennes pour le patch actuel. La prochaine mise à jour en apportera de nouvelles.' : 'Avec une clé Riot, l’application recueille des parties classées de ton serveur, à ton rang et au suivant. Elle s’en sert pour les picks, les bans, les runes, les sorts et ton profil.'}</p><p>${S.shipped ? 'Tu n’as pas besoin de clé Riot. Si tu en ajoutes une, l’application recueille aussi des parties de ton serveur, à ton rang et au suivant, et garde les statistiques qui te correspondent le mieux.' : 'C’est facultatif : sans clé, tout le reste fonctionne.'}</p>`;
  if (!c.key) return `<section class="set">${intro}${GUIDE}${keyForm()}${SAFE}</section>`;
  if (c.status === 'refused') return `<section class="set">${intro}<p class="warn" style="margin-top:16px">Riot n’accepte plus ta clé. Une clé de développement expire au bout de 24 h. Les statistiques déjà recueillies restent utilisées.</p>${GUIDE}${keyForm()}${SAFE}<button class="lk2" data-key="remove">Supprimer la clé</button></section>`;
  return `<section class="set">${intro}<div class="bs" style="margin-top:20px">${seg('collect', { on: 'Collecte activée', off: 'Arrêtée' }, c.on ? 'on' : 'off', 'Collecte des statistiques')}</div>
  ${c.on && c.matches != null ? `<div class="load" role="progressbar" aria-label="Avancement de la collecte" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, Math.floor((100 * c.matches) / c.target))}"><i style="width:${Math.min(100, (100 * c.matches) / c.target).toFixed(1)}%"></i></div>` : ''}
  <p role="status">${collectText(c)}</p>${c.tiers && c.on ? `<p class="mute">Rangs recueillis : ${tiers(c.tiers)}, ${c.sharing ? 'pour les statistiques fournies avec l’application' : 'd’après ton rang en solo/duo'}.</p>` : ''}
  <h2 style="margin-top:34px">Clé Riot</h2>${ui.key ? `${GUIDE}${keyForm()}` : '<p>Une clé est enregistrée sur ce PC.</p>'}
  <p style="margin:12px 0"><button class="lk2" data-key="${ui.key ? 'cancel' : 'replace'}">${ui.key ? 'Annuler' : 'Remplacer la clé'}</button> &nbsp; <button class="lk2" data-key="remove">Supprimer la clé</button></p>${SAFE}</section>`;
}
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'keyform') return; e.preventDefault();
  const input = $('#key'); const b = e.target.querySelector('button'); const msg = $('#keymsg'); if (b.disabled) return;
  b.disabled = true; msg.textContent = ''; b.textContent = 'Vérification…';
  const r = await fetch('/api/key', { method: 'POST', body: input.value }).then((x) => x.json()).catch(() => ({ error: 'network' }));
  b.disabled = false; b.textContent = 'Vérifier et enregistrer';
  if (r.ok) { input.value = ''; ui.key = false; drawn = ''; render(); } else { msg.textContent = KEY_ERROR[r.error] || KEY_ERROR.network; input.focus(); }
});

// ---------- parties ----------
function hist() {
  if (!S.connected || !list?.games.length) return home();
  const items = list.games.map((g) => `<button class="g" data-g="${g.gameId}" aria-current="${g.gameId === sel}">${img(g.champion)}<span>${esc(g.champion?.name)}<small>${g.k}/${g.d}/${g.a}${g.role ? ' ' + ROLE[g.role] : ''}${g.mode ? ' ' + esc(g.mode) : ''}</small></span><span class="r ${g.win ? 'up' : 'down'}">${g.win ? 'Victoire' : 'Défaite'}<small>${new Date(g.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</small></span></button>`).join('');
  return `<div class="hist"><div class="list">${items}</div><div>${detail ? game(detail) : ''}</div></div>`;
}
const GROUPS = [
  ['Début de partie', [['Sbires à 5 min', 'cs5', 0, 1], ['Sbires à 10 min', 'cs10', 0, 1], ['Or à 10 min', 'gold10', 0, 1], ['Or à 15 min', 'gold15', 0, 1], ['Expérience à 15 min', 'xp15', 0, 1], ['Niveau 6 atteint (min)', 'lvl6', 0, -1], ['Éliminations et assistances avant 14 min', 'earlyTake', 0, 1], ['Morts avant 14 min', 'earlyDeaths', 0, -1]]],
  ['Économie', [['Sbires par minute', 'csMin', 1, 1], ['Or par minute', 'goldMin', 0, 1], ['Part de l’or de l’équipe (%)', 'goldShare', 0, 0], ['Or non dépensé en moyenne', 'held', 0, -1], ['Temps avec 1 300 or ou plus (%)', 'heldHigh', 0, -1]]],
  ['Combat', [['Participation aux éliminations (%)', 'kp', 0, 1], ['Dégâts par minute', 'dmgMin', 0, 1], ['Part des dégâts de l’équipe (%)', 'dmgShare', 0, 1], ['Dégâts par pièce d’or', 'dmgPerGold', 2, 1], ['Part des dégâts subis de l’équipe (%)', 'tankShare', 0, 0], ['Dégâts réduits par minute', 'mitigMin', 0, 0], ['Contrôles infligés (s/min)', 'ccMin', 1, 1], ['Morts en un contre un', 'solo', 0, -1], ['Morts contre 3 adversaires ou plus', 'outnumbered', 0, -1], ['Morts en territoire adverse', 'deep', 0, -1]]],
  ['Carte et objectifs', [['Vision par minute', 'visionMin', 2, 1], ['Balises de contrôle achetées', 'controlWards', 0, 1], ['Balises placées', 'wards', 0, 1], ['Balises détruites', 'wardsKilled', 0, 1], ['Objectifs pris avec sa participation', 'epicMe', 0, 1], ['Dégâts aux objectifs', 'objDmg', 0, 1], ['Dégâts aux tourelles', 'turretDmg', 0, 1]]],
];
const advice = (l) => byCat(l, (x) => note(x, esc(x.fact)));
const MKIND = { spend: ['eco', 'purse', 'Dépenser ton or'], control: ['vision', 'ward', 'Balise de contrôle'], survive: ['survie', 'skull', 'Rester en vie'], farm: ['eco', 'coin', 'Farm'], pace: ['eco', 'coin', 'Farm avant 10 min'], kp: ['combat', 'target', 'Participer aux éliminations'], vision: ['vision', 'eye', 'Score de vision'] };
const svg = (g) => `<svg viewBox="0 0 24 24" aria-hidden="true">${GLYPH[g]}</svg>`;
/** Ce que le bandeau a proposé, et ce que tu en as fait. */
function reviewHtml(r) {
  if (!r) return '';
  const won = r.missions.filter((m) => m.ok).length; const kept = r.buys.filter((b) => b.ok).length; const by = new Map();
  for (const m of r.missions) by.set(m.id, [...(by.get(m.id) || []), m]);
  const pic = (i) => `<img src="${esc(i.icon)}" alt="${esc(i.name)}" title="${esc(i.name)}">`;
  return `<section class="rev"><h2>Conseils suivis pendant la partie</h2><div class="cols">
  ${r.missions.length ? `<div><h3>${won} mission${won > 1 ? 's' : ''} réussie${won > 1 ? 's' : ''} sur ${r.missions.length}</h3><ul>${[...by].map(([id, l]) => { const [c, g, name] = MKIND[id] || ['combat', 'target', id]; const s = r.stats[id]; return `<li><span class="c-${c} gi">${svg(g)}</span><span class="nm">${name}${s?.rate != null && s.n > l.length ? `<small class="mute">${s.ok} sur ${s.n} dans tes dernières parties</small>` : ''}</span><span class="res">${l.map((m) => `<span class="${m.ok ? 'up' : 'down'}" role="img" title="${esc(m.title)}, ${mmss(m.t * 1000)}" aria-label="${m.ok ? 'Réussie' : 'Manquée'} à ${mmss(m.t * 1000)}">${svg(m.ok ? 'check' : 'cross')}</span>`).join('')}</span></li>`; }).join('')}</ul></div>` : ''}
  ${r.buys.length ? `<div><h3>${kept} achat${kept > 1 ? 's' : ''} sur ${r.buys.length} dans le sens du conseil</h3><ul>${r.buys.map((b) => `<li><span class="mute num">${mmss(b.t * 1000)}</span><span class="nm by">${b.target ? pic(b.target) : ''}<span class="mute gi">${svg('next')}</span>${b.items.map(pic).join('')}</span><span class="res ${b.ok ? 'up' : 'mute'}" role="img" aria-label="${b.ok ? 'Conseil suivi' : 'Autre choix'}">${svg(b.ok ? 'check' : 'cross')}</span></li>`).join('')}</ul><p class="mute sm">À gauche l’objet conseillé, à droite tes achats. Un autre choix n’est pas forcément une erreur.</p></div>` : ''}</div></section>`;
}
/** Le pick, jugé avec le recul de la partie. */
const pickWhy = (l) => `<ul class="why">${l.map((x) => `<li><span class="${cls(x.v)}">${sign(x.v)}</span>${esc(x.t)}</li>`).join('')}</ul>`;
function pickHtml(p, win) {
  if (!p) return '';
  const from = `${esc(p.mine.name)} ${p.recommended ? 'faisait partie des suggestions' : 'n’était pas dans les suggestions'}${p.noted ? '' : ' (reconstituées)'}.`;
  const say = p.best ? win ? `Pari gagné, même si ${esc(p.best.name)} semblait plus adapté` : `${esc(p.best.name)} semblait plus adapté` : win ? 'Ton pick était adapté' : 'Ton pick n’était pas le problème';
  return `<section class="pk"><h2>${say}</h2><p class="mute">${from} ${p.best ? (p.best.seen ? 'L’écart se voyait dès la sélection.' : 'L’écart n’apparaît qu’après coup : difficile à prévoir à la sélection.') : 'Aucun autre de tes champions ne ressort nettement.'}</p>
  <div class="cols"><div><h3>${img(p.mine)}${esc(p.mine.name)}, ton choix</h3>${pickWhy(p.mine.why)}</div>${p.best ? `<div><h3>${img(p.best)}${esc(p.best.name)}, avec le recul</h3>${pickWhy(p.best.why)}</div>` : ''}</div>
  <p class="mute sm">Estimation par règles, à partir du déroulé et de tes résultats avec chaque champion. Rien ne dit que la partie aurait été gagnée avec un autre.</p></section>`;
}
/** Tous tes picks, dans l'onglet Champions. */
function picksHtml(s) {
  if (!s) return '';
  const vd = (x) => `${x.w} V, ${x.n - x.w} D`;
  return `<section><h2>Tes picks avec le recul</h2><p>Sur ${plural(s.n, 'partie')}, ton choix tenait la route ${s.good} fois. Un autre de tes champions semblait nettement plus adapté ${s.better} fois, dont ${s.seen} où cela se voyait dès la sélection.</p>
  <p>Quand tu as pris un champion suggéré : ${vd(s.rec)}. Sinon : ${vd(s.other)}.</p>
  ${s.alts.length ? `<div class="alts">${s.alts.map((a) => `<span>${img(a)}<b>${esc(a.name)}</b> ${plural(a.n, 'fois').replace('foiss', 'fois')}</span>`).join('')}</div>` : ''}
  <details class="leg"><summary>Voir partie par partie</summary><div class="scroll"><table><thead><tr><th>Ton choix</th><th>Résultat</th><th>Suggéré</th><th>Plus adapté avec le recul</th></tr></thead><tbody>${s.list.map((x) => `<tr><td><button class="lk" data-g="${x.gameId}">${img(x.mine)}${esc(x.mine.name)}</button></td><td class="${x.win ? 'up' : 'down'}">${x.win ? 'Victoire' : 'Défaite'}</td><td>${x.recommended ? 'Oui' : 'Non'}</td><td>${x.best ? `${img(x.best)}${esc(x.best.name)}${x.best.why ? `<small class="mute"> ${esc(x.best.why)}</small>` : ''}` : '<span class="mute">Aucun</span>'}</td></tr>`).join('')}</tbody></table></div></details>
  <p class="mute sm">Peu de parties : ces bilans indiquent une tendance, pas une preuve. Les suggestions d’avant le 28 décembre 2026 sont reconstituées.</p></section>`;
}
/** Tes morts à côté de celles des autres : barres sur une même échelle. */
function tollRows(l) {
  const mx = Math.max(...l.map((x) => x[1]), 1);
  return `<div class="toll">${l.map(([n, v, c]) => `<span class="${c === 'me' ? '' : 'mute'}">${n}</span><span class="t"><i class="${c}" style="width:${(100 * v / mx).toFixed(1)}%"></i></span><b>${num(v, 1)}</b>`).join('')}</div>`;
}
function tollHtml(t, g) {
  if (!t) return '';
  const say = { more: 'Tu es mort plus que ta part', less: 'Tu es mort moins que ta part', even: t.side === 'behind' ? 'Toute ton équipe a subi, pas seulement toi' : 'Tes morts sont dans la norme de ton équipe' }[t.you];
  const side = { behind: `Ton équipe est morte ${t.team} fois, contre ${t.foe} en face.`, ahead: `L’équipe adverse est morte plus que la tienne : ${t.foe} contre ${t.team}.`, even: `Les deux équipes sont proches : ${t.team} morts pour la tienne, ${t.foe} en face.` }[t.side];
  const rows = [['Toi', t.me, 'me'], ['Un allié, en moyenne', (t.team - t.me) / 4, 'ally'], ['Un adversaire, en moyenne', t.foe / 5, 'foe']]; if (g.opp && g.role) rows.push([g.role === 'JUNGLE' ? 'Le jungler adverse' : 'Ton adversaire direct', g.opp.deaths, 'foe']);
  return `<section><h2>${say}</h2><p>${t.team ? `${t.share} % des morts de ton équipe${g.role ? ` (part habituelle à ce rôle : ${t.norm} %)` : ''}. ` : ''}${side}${t.early ? ` Avant 14 min : toi ${t.early.me}, ton équipe ${t.early.team}, en face ${t.early.foe}.` : ''}</p>${tollRows(rows)}</section>`;
}
const gl = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${GLYPH[k]}</svg>`;
const RES = { win: ['up', 'check', 'Réussi'], trade: ['warnc', 'swords', 'Échange'], lost: ['down', 'cross', 'Mort'], none: ['mute', 'next', 'Sans résultat'] };
const LN = { top: 'Top', mid: 'Mid', bot: 'Bot' };
/** Ganks numérotés sur la carte : les tiens pleins, ceux du jungler adverse en contour. */
function gankMap(l, label) {
  const col = { win: 'var(--upf)', trade: 'var(--time)', lost: 'var(--downf)', none: 'var(--neu)' };
  return `<div class="map gm"><img src="${esc(list.map)}" alt=""><svg viewBox="0 0 14800 14800" role="img" aria-label="${label}">${l.map((x, i) => `<g data-t="${x.t}"><circle cx="${x.xy[0]}" cy="${14800 - x.xy[1]}" r="430" fill="${col[x.res]}"/><text x="${x.xy[0]}" y="${14800 - x.xy[1] + 185}" text-anchor="middle">${i + 1}</text></g>`).join('')}</svg></div>`;
}
const ahead = (x) => (x.gap >= 1 ? '<span class="up">En avance</span>' : x.gap <= -1 ? '<span class="down">En retard</span>' : 'À égalité');
const gankTable = (l) => `<div class="scroll"><table class="gk"><thead><tr><th>Gank</th><th>Résultat</th><th>Lane à l’arrivée</th><th>Nombre</th></tr></thead><tbody>${l.map((x, i) => `<tr data-ev="${x.t}"><td><b class="num">${i + 1}</b> ${mmss(x.t)} ${img(x.target)}${esc(x.target?.name || '')}</td><td class="${RES[x.res][0]}">${gl(RES[x.res][1])}${RES[x.res][2]}</td><td title="Écart d’or de la lane : ${sign(x.gold)}">${LN[x.lane]}, ${ahead(x).replace(/En|À/, (m) => m.toLowerCase())}</td><td>${x.res === 'none' ? '–' : `<span class="${x.them > x.us ? 'down' : ''}">${x.us} contre ${x.them}</span>`}</td></tr>`).join('')}</tbody></table></div>`;
function gankPage(g) {
  const G = g.ganks; const n = (l, r) => l.filter((x) => x.res === r).length; const who = g.opponent?.name || 'le jungler adverse';
  const part = (l, t, none) => `<section><h2>${t}</h2>${l.length ? `<div class="gkc">${gankMap(l, t)}${gankTable(l)}</div>` : `<p class="mute">${none}</p>`}</section>`;
  return `<div class="stack"><p>Avant 14 min : <b>${n(G.me, 'win')}</b> gank${n(G.me, 'win') > 1 ? 's' : ''} réussi${n(G.me, 'win') > 1 ? 's' : ''} sur ${G.me.length} pour toi, <b>${n(G.opp, 'win')}</b> sur ${G.opp.length} pour ${esc(who)}.</p>
  ${part(G.me, 'Tes ganks', 'Aucun gank repéré avant 14 min.')}
  ${G.missed.length ? `<section><h2>Combats livrés près de toi, sans toi</h2><ul class="ev">${G.missed.map((x) => `<li><span class="mute num">${mmss(x.t)}</span><span>${LN[x.lane]} : ${x.got} élimination${x.got > 1 ? 's' : ''} pour ton équipe, ${x.lost} pour l’adversaire${x.foe ? ', avec leur jungler' : ''}</span></li>`).join('')}</ul></section>` : ''}
  ${part(G.opp, `Ceux de ${esc(who)}`, 'Aucun gank repéré avant 14 min.')}
  <p class="mute sm">Les combats sont placés avec précision. Les positions ne sont connues qu’une fois par minute : des passages sans résultat peuvent manquer, et « près de toi » est une estimation.</p></div>`;
}
/** Tes ganks sur tes dernières parties, face aux junglers affrontés. */
function gankProfile(G) {
  if (!G) return '<p class="mute">Il faut au moins 4 parties en jungle.</p>';
  const pct = (s) => (s.n ? Math.round(100 * s.win / s.n) : 0);
  const rows = (l) => `<div class="toll">${l.map(([t, s, c]) => `<span>${t} <span class="mute">(${s.n})</span></span><span class="t"><i class="${c || 'ally'}" style="width:${pct(s)}%"></i></span><b>${s.n ? pct(s) + ' %' : '–'}</b>`).join('')}</div>`;
  return `<div class="stack"><section><h2>Toi et les junglers que tu affrontes</h2><p>Avant 14 min, par partie : ${num(G.me.wins)} ganks réussis sur ${num(G.me.per)} pour toi, ${num(G.opp.wins)} sur ${num(G.opp.per)} pour eux. Combats livrés près de toi, sans toi : ${num(G.missed)} par partie.</p>${rows([['Toi', G.me, 'me'], ['Junglers adverses', G.opp, 'foe']])}</section>
  <div class="cols"><section><h2>Selon la lane</h2>${rows(G.lanes.map((l) => [LN[l.lane], l]))}</section><section><h2>Selon l’état de la lane à ton arrivée</h2>${rows([['En avance', G.ahead], ['À égalité', G.even], ['En retard', G.behind]])}</section></div>
  <section><h2>Selon le nombre de joueurs dans le combat</h2>${rows([['Autant ou plus nombreux', G.equal], ['Moins nombreux', G.fewer]])}</section>
  <p class="mute sm">Part de ganks avec une élimination et sans ta mort. Entre parenthèses, le nombre de ganks : en dessous d’une vingtaine, le pourcentage est fragile.</p></div>`;
}
const GAME = {
  gank: (g) => gankPage(g),
  sum: (g) => `<div class="stack">${g.goal ? goalResult(g.goal) : ''}${tollHtml(g.toll, g)}${pickHtml(g.pick, g.win)}${reviewHtml(g.review)}${g.curve.length > 3 ? `<section><h2>Écart d’or avec ${g.role === 'JUNGLE' ? 'le jungler adverse' : 'ton adversaire direct'}</h2>${chart(g)}</section>` : ''}
    ${g.role || g.short || g.field && !g.place ? `<section><h2>${g.advice.bad.length ? 'Ce qui t’a le plus coûté' : 'Aucun défaut marquant'}</h2>${advice(g.advice.bad.slice(0, 4))}</section>` : '<p class="mute">Pas de conseils détaillés pour ce mode.</p>'}
    ${g.advice.good.length ? `<section><h2>Ce que tu as bien fait</h2>${advice(g.advice.good.slice(0, 3))}</section>` : ''}</div>`,
  flow: (g) => `<div class="stack"><div class="cols">${g.deaths?.some((d) => d.xy) ? `<section><h2>Où tu as combattu</h2>${mapHtml(g.deaths.filter((d) => d.xy), g.takes || [], 'Tes morts et tes éliminations sur la carte')}</section>` : ''}
    <section><h2>Moments clés</h2>${g.events.length ? `<ul class="ev">${g.events.map((e) => `<li data-ev="${e.t}"><span class="mute num">${mmss(e.t)}</span><span class="${e.k === 'death' || e.k === 'lost' ? 'down' : 'up'}">${esc(cap(e.x))}</span></li>`).join('')}</ul><p class="mute sm" style="margin-top:8px">Survole une mort ou une élimination pour la voir sur la carte.</p>` : '<p class="mute">Déroulé indisponible pour ce mode.</p>'}</section></div>
    ${g.shops.length ? `<section><h2>Tes achats</h2><div class="scroll"><table><thead><tr><th>Moment</th><th>Or disponible avant</th><th>Objets</th></tr></thead><tbody>${g.shops.map((s) => `<tr><td>${mmss(s.t * 1000)}</td><td>${num(s.held, 0)}</td><td>${s.items.map((i) => esc(i.name)).join(', ')}</td></tr>`).join('')}</tbody></table></div>${g.live.deadPct ? `<p class="mute" style="margin-top:8px">Temps passé mort : ${num(g.live.deadPct)} % de la partie.</p>` : ''}</section>` : ''}</div>`,
  stats: (g) => {
    const same = list.games.filter((x) => x.role === g.role && x.gameId !== g.gameId && x.mode === g.mode).slice(0, 20);
    const mean = (k) => { const v = same.map((x) => x.m[k]).filter((x) => x != null); return v.length < 4 ? null : v.reduce((a, b) => a + b, 0) / v.length; };
    return `<p class="mute">La barre compare ce chiffre à ${g.opp ? 'celui de ton adversaire direct' : 'ta moyenne dans ce mode'}. Bleu t’est favorable, corail défavorable.</p><div class="scroll"><table><thead><tr><th></th><th>Toi</th><th>Adversaire</th><th>Écart</th><th>Ta moyenne</th><th>Moyenne adverse</th></tr></thead><tbody>${GROUPS.map(([t, l]) => {
      const b = l.filter((r) => g.m[r[1]] != null);
      return b.length ? `<tr class="h"><td colspan="6">${t}</td></tr>` + b.map(([n, k, d, better]) => `<tr><td>${n}</td><td class="v">${num(g.m[k], d)}</td><td>${num(g.opp?.[k], d)}</td><td>${dv(g.m[k], g.opp ? g.opp[k] : mean(k), better)}</td><td>${num(mean(k), d)}</td><td>${num(g.oppAvg[k], d)}</td></tr>`).join('') : '';
    }).join('')}</tbody></table></div>`;
  },
};
function game(g) {
  const fig = (v, l) => `<div class="fig"><span class="num">${v}</span>${l}</div>`;
  return `<section class="splash hero">${art(g.champion)}<div><h1><span class="${g.win ? 'up' : 'down'}">${g.win ? 'Victoire' : 'Défaite'}</span> avec ${esc(g.champion?.name)}</h1><p>${g.opponent ? `Face à ${esc(g.opponent.name)}, ` : ''}${Math.round(g.duration / 60)} min${g.role ? ', ' + ROLE[g.role] : ''}${g.mode ? ', ' + esc(g.mode) : ''}${g.place ? `, ${g.place}${g.place === 1 ? 're' : 'e'} place` : ''}, ${new Date(g.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}</p></div>
  <div class="kda">${fig(`${g.k} / ${g.d} / ${g.a}`, 'Éliminations, morts, assistances')}${fig(num(g.m.csMin), 'Sbires/min')}${fig(`${g.m.kp} %`, 'Participation')}${g.lp == null ? '' : fig(sign(g.lp), 'LP')}${g.items.length ? `<div class="items">${g.items.map((i) => `<img src="${esc(i.icon)}" alt="${esc(i.name)}" title="${esc(i.name)}">`).join('')}</div>` : ''}</div></section>
  <div style="margin-bottom:24px">${seg('game', { sum: 'Bilan', ...(g.ganks ? { gank: 'Ganks' } : {}), flow: 'Déroulé', stats: 'Statistiques' }, ui.game === 'gank' && !g.ganks ? (ui.game = 'sum') : ui.game, 'Partie de l’analyse')}</div>${GAME[ui.game](g)}`;
}

// ---------- courbe d'or ----------
const W = 860, H = 268, L = 58, R = 12, T = 30, B = 28;
let plot = null;
function chart(g) {
  const c = g.curve, last = c[c.length - 1][0], mx = Math.max(500, ...c.map((p) => Math.abs(p[1])));
  const step = [500, 1000, 2000, 2500, 5000].find((s) => mx / s <= 2) || 10000, lim = Math.ceil(mx / step) * step;
  const x = (m) => L + (W - L - R) * Math.min(m, last) / last, y = (v) => T + (H - T - B) * (lim - v) / (2 * lim), z = y(0);
  const at = (m) => { const i = Math.min(c.length - 2, Math.max(0, c.findIndex((p) => p[0] > m) - 1)); const [a, b] = [c[i], c[i + 1]]; return a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (m - a[0]) / (b[0] - a[0]))); };
  plot = c.map((p) => ({ x: x(p[0]), y: y(p[1]), tip: () => `<b>${p[0]} min : ${sign(p[1])} or</b>${g.events.filter((k) => Math.abs(k.t / 60000 - p[0]) <= 0.5).slice(0, 5).map((k) => `<div>${mmss(k.t)} ${esc(k.x)}</div>`).join('')}` }));
  const pts = c.map((p) => `${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(' ');
  let grid = ''; for (let v = -lim; v <= lim; v += step) grid += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)" stroke-width="${v ? 0.7 : 1.6}"/><text x="${L - 9}" y="${y(v) + 4}" text-anchor="end">${sign(v)}</text>`;
  for (let m = 0; m <= last; m += 5) grid += `<text x="${x(m)}" y="${H - 6}" text-anchor="middle">${m} min</text>`;
  const w = g.worst?.loss <= -900 ? `<rect x="${x(g.worst.from)}" y="${T}" width="${x(g.worst.to) - x(g.worst.from)}" height="${H - T - B}" fill="var(--downf)" opacity=".13"/>` : '';
  const half = (id, a, h, col) => `<clipPath id="${id}"><rect x="0" y="${a}" width="${W}" height="${h}"/></clipPath><g clip-path="url(#${id})"><polygon points="${x(c[0][0])},${z} ${pts} ${x(last)},${z}" fill="${col}" opacity=".18"/><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2.2" stroke-linejoin="round"/></g>`;
  const marks = g.events.map((e) => {
    const m = e.t / 60000, px = x(m);
    if (e.k === 'death') { const q = X(px, y(at(m)), 4.5); return `<path d="${q}" stroke="var(--bg)" stroke-width="6" stroke-linecap="round"/><path d="${q}" stroke="var(--downf)" stroke-width="2.6" stroke-linecap="round"/>`; }
    if (e.k === 'obj' || e.k === 'lost') return `<path d="M${px} ${T - 20}l6 6l-6 6l-6 -6z" fill="var(--${e.k === 'obj' ? 'upf' : 'downf'})"/>`;
    return '';
  }).join('');
  const dia = (col) => `<svg viewBox="0 0 14 14"><path d="M7 1l6 6l-6 6l-6 -6z" fill="var(--${col})"/></svg>`;
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Écart d’or minute par minute, final ${sign(c[c.length - 1][1])}">${w}${grid}${half('cu', 0, z, 'var(--upf)')}${half('cd', z, H - z, 'var(--downf)')}<line class="ch" y1="${T}" y2="${H - B}" stroke="var(--mute)" visibility="hidden"/>${marks}<circle class="dot" r="5" fill="var(--ink)" stroke="var(--bg)" stroke-width="2" visibility="hidden"/></svg><div class="tt"></div></div>
  <div class="key"><span><svg viewBox="0 0 14 14"><path d="M2 2L12 12M2 12L12 2" stroke="var(--downf)" stroke-width="2.6"/></svg>Ta mort</span><span>${dia('upf')}Objectif pour ton équipe</span><span>${dia('downf')}Objectif adverse</span>${w ? '<span><svg viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="var(--downf)" opacity=".35"/></svg>Ton pire passage</span>' : ''}</div>`;
}

// ---------- LP ----------
const APEX = 2800; // Maître, sur l'échelle de lib/lp.js
const rankName = (p) => `${TIER[p.tier] || p.tier}${p.division ? ' ' + p.division : ''}`;
const lpStep = (p) => { const n = p.won + p.lost; return !n ? 'Sans partie' : n > 1 ? `${n} parties : ${p.won} V, ${p.lost} D` : `${p.won ? 'Victoire' : 'Défaite'}${p.champion ? ' avec ' + p.champion.name : ''}`; };
const day = (at, o = { day: 'numeric', month: 'short' }) => new Date(at).toLocaleDateString('fr-FR', o);
function lpChart(l) {
  const L2 = 96, vs = l.map((p) => p.v); let lo = Math.floor(Math.min(...vs) / 100) * 100, hi = Math.ceil(Math.max(...vs) / 100) * 100; if (hi === lo) hi += 100;
  const step = hi - lo > 800 ? 400 : 100; const x = (i) => L2 + (W - L2 - 26) * i / (l.length - 1), y = (v) => T + (H - T - B) * (hi - v) / (hi - lo);
  const name = (v) => (v > APEX ? `${v - APEX} LP` : v === APEX ? TIER.MASTER : `${Object.values(TIER)[Math.floor(v / 400)]} ${['IV', 'III', 'II', 'I'][(v % 400) / 100]}`);
  let grid = ''; for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) grid += `<line x1="${L2}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L2 - 10}" y="${y(v) + 4}" text-anchor="end">${name(v)}</text>`;
  const ticks = [...new Set([0, 1, 2, 3, 4].map((k) => Math.round(k * (l.length - 1) / 4)))]; let seen = ''; for (const i of ticks) { const d = day(l[i].at); if (d !== seen) grid += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${d}</text>`; seen = d; }
  plot = l.map((p, i) => ({ x: x(i), y: y(p.v), tip: () => `<b>${rankName(p)}, ${p.lp} LP</b><div>${p.d == null || (!i && l.length > 1) ? 'Début de la courbe' : `${esc(lpStep(p))}, ${sign(p.d)} LP`}</div><div class="mute">${day(p.at, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</div>` }));
  const col = (p) => (p.won > p.lost ? 'upf' : p.lost > p.won ? 'downf' : 'neu'); const z = l[l.length - 1];
  const dots = l.length > 80 ? '' : l.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="4.5" fill="var(--${i ? col(p) : 'neu'})" stroke="var(--bg)" stroke-width="2"/>`).join('');
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Évolution de tes LP, de ${rankName(l[0])} ${l[0].lp} LP à ${rankName(z)} ${z.lp} LP">${grid}<polyline points="${l.map((p, i) => `${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ')}" fill="none" stroke="var(--mute)" stroke-width="2" stroke-linejoin="round"/>${dots}<line class="ch" y1="${T}" y2="${H - B}" stroke="var(--mute)" visibility="hidden"/><circle class="dot" r="5" fill="var(--ink)" stroke="var(--bg)" stroke-width="2" visibility="hidden"/></svg><div class="tt"></div></div>
  <div class="key">${dots ? [['upf', 'Victoire'], ['downf', 'Défaite'], ['neu', 'Autre relevé']].map(([c, t]) => `<span><svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="5" fill="var(--${c})"/></svg>${t}</span>`).join('') : ''}<span>Chaque ligne marque l’entrée dans une division</span></div>`;
}
function lpHtml(r) {
  const again = 'League ne donne pas les LP des parties passées : la courbe se construit à partir du premier relevé.';
  if (!r) return `<h2>Tes LP</h2><p>Aucun rang en classée solo/duo pour l’instant. Le suivi commencera dès que tu seras classé.</p>`;
  const now = r.points[r.points.length - 1]; const since = day(r.points[0].at, { day: 'numeric', month: 'long' });
  if (r.points.length < 2) return `<h2>${rankName(now)}, ${now.lp} LP</h2><p>Premier relevé le ${since}. La courbe commencera après ta prochaine classée solo/duo.</p><p class="mute sm" style="margin-top:8px">${again}</p>`;
  const fig = (v, l, c = '') => `<div class="fig"><span class="num ${c}">${v}</span>${l}</div>`; const lpn = (v) => sign(Math.round(v)) + ' LP';
  const cut = r.points.length > 31 && ui.lp === 'last'; const l = cut ? r.points.slice(-31) : r.points; const n = r.next;
  return `<div class="head"><div><h2 style="margin:0">${rankName(now)}, ${now.lp} LP</h2>${n ? `<p class="mute">${rankName(n)} dans ${n.lp} LP${n.wins ? `, soit ${plural(n.wins, 'victoire')} d’affilée au rythme actuel` : ''}.</p>` : ''}</div>${r.points.length > 31 ? seg('lp', { last: '30 derniers', all: `Tout (${r.points.length - 1})` }, ui.lp, 'Période de la courbe') : ''}</div>
  <div class="figs">${fig(lpn(r.total), `Depuis le ${since} (${r.won} V, ${r.lost} D)`, cls(r.total))}${r.gain == null ? '' : fig(lpn(r.gain), 'Par victoire, en moyenne')}${r.loss == null ? '' : fig(lpn(-r.loss), 'Par défaite, en moyenne')}${r.need == null ? '' : fig(`${Math.round(100 * r.need)} %`, 'De victoires à dépasser pour monter')}</div>
  ${lpChart(l)}
  <section style="margin-top:28px"><h2>Changement par changement</h2><div class="scroll"><table><thead><tr><th>Partie</th><th>Date</th><th>LP</th><th>Rang ensuite</th></tr></thead><tbody>${l.slice(1).reverse().map((p) => `<tr><td>${p.gameId ? `<button class="lk" data-g="${p.gameId}">${img(p.champion)}${esc(lpStep(p))}</button>` : `${esc(lpStep(p))}${p.won + p.lost ? '' : '<small class="mute"> esquive, inactivité ou correction de Riot</small>'}`}</td><td>${day(p.at)}</td><td class="v ${cls(p.d)}">${sign(p.d)}</td><td>${rankName(p)}, ${p.lp} LP</td></tr>`).join('')}</tbody></table></div><p class="mute sm" style="margin-top:10px">${again} Les parties jouées sans LoL Coach ouvert apparaissent regroupées.</p></section>`;
}
function hideChart() { const b = $('.chart'); if (b) { b.querySelector('.tt').style.display = 'none'; b.querySelectorAll('.ch,.dot').forEach((n) => n.setAttribute('visibility', 'hidden')); } }
document.addEventListener('pointermove', (e) => {
  const box = e.target.closest?.('.chart');
  if (!box || !plot) return hideChart();
  const r = box.getBoundingClientRect(), m = (e.clientX - r.left) / r.width * W;
  const p = plot.reduce((a, b) => (Math.abs(b.x - m) < Math.abs(a.x - m) ? b : a));
  const px = p.x, l = box.querySelector('.ch'), d = box.querySelector('.dot'), t = box.querySelector('.tt');
  l.setAttribute('x1', px); l.setAttribute('x2', px); d.setAttribute('cx', px); d.setAttribute('cy', p.y);
  [l, d].forEach((n) => n.setAttribute('visibility', 'visible'));
  t.innerHTML = p.tip(); t.style.display = 'block';
  const q = px / W * r.width; t.style.left = `${q > r.width / 2 ? q - t.offsetWidth - 12 : q + 12}px`;
});
document.addEventListener('pointerover', (e) => {
  const svg = $('.map svg'); if (!svg) return;
  const t = e.target.closest?.('[data-ev]')?.dataset.ev; const g = t && svg.querySelectorAll(`g[data-t="${t}"]`);
  svg.querySelectorAll('g.on').forEach((n) => n.classList.remove('on'));
  svg.classList.toggle('hot', !!g?.length); g && g.forEach((n) => n.classList.add('on'));
});

// ---------- cycle de vie ----------
function render() {
  if ($('#demo')) $('#demo').hidden = !S.demo; $('#status').innerHTML = status(); $('#error').textContent = S.error || '';
  document.querySelectorAll('nav button').forEach((b) => b.setAttribute('aria-current', b.dataset.v === view));
  const off = S.collect?.status === 'refused'; const tab = $('nav [data-v=set]'); tab.classList.toggle('alert', off); tab.title = off ? 'Ta clé Riot a expiré' : '';
  // Une clé en cours de saisie n'est jamais effacée par une mise à jour de la page.
  if (!(view === 'set' && $('#key') && ($('#key').value || document.activeElement === $('#key')) && drawn)) set(view === 'live' ? live() : view === 'prof' ? prof() : view === 'set' ? settings() : hist());
  clock();
}
function clock() {
  const n = $('#n'); if (!n || !S.select) return;
  const t = S.select.timer, left = t.infinite ? null : Math.max(0, deadline - Date.now());
  n.textContent = left == null ? '∞' : Math.ceil(left / 1000);
  $('#sel').classList.toggle('late', left != null && left <= 10000 && ['ban', 'pick'].includes(S.select.step));
  $('#b').style.width = left == null || !t.total ? '0' : `${Math.min(100, 100 * left / t.total)}%`;
}
setInterval(clock, 200);

async function loadList() { try { list = await (await fetch('/api/games')).json(); } catch { /* serveur arrêté */ } }
async function openGame(id) {
  const r = await fetch('/api/games/' + id).catch(() => null); if (!r?.ok) return;
  sel = id; detail = await r.json(); render();
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (d.quit != null) { quitting = true; await fetch('/api/quit', { method: 'POST' }).catch(() => {}); return; }
  if (d.maj) { b.disabled = true; await fetch('/api/update?' + d.maj, { method: 'POST' }).catch(() => {}); return; }
  if (d.key) { if (d.key === 'remove') { b.disabled = true; await fetch('/api/key?remove=1', { method: 'POST' }).catch(() => {}); } ui.key = d.key === 'replace'; drawn = ''; render(); return; }
  if (d.spells) { b.disabled = true; await fetch('/api/spells?' + d.spells, { method: 'POST' }).catch(() => {}); return; }
  if (d.runes) { b.disabled = true; await fetch('/api/runes?' + d.runes, { method: 'POST' }).catch(() => {}); return; }
  if (d.goal) { b.disabled = true; await fetch('/api/goal/next', { method: 'POST' }); await loadList(); render(); return; }
  if (d.v) { view = d.v; if (view === 'hist' && !detail && S.latest) await openGame(S.latest); render(); scrollTo(0, 0); }
  if (d.g) { view = 'hist'; await openGame(Number(d.g)); scrollTo(0, 0); }
  if (d.seg === 'band' || d.seg === 'bandpos') fetch(`/api/overlay?${d.seg === 'band' ? 'on' : 'pos'}=${d.val}`, { method: 'POST' });
  else if (d.seg === 'collect') fetch('/api/collect?on=' + (d.val === 'on' ? 1 : 0), { method: 'POST' });
  else if (d.seg === 'keys') fetch('/api/keys?mode=' + d.val, { method: 'POST' });
  else if (d.seg === 'role') fetch('/api/role?r=' + d.val, { method: 'POST' });
  else if (d.seg) { ui[d.seg] = d.val; render(); }
});
document.addEventListener('keydown', (e) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]; const g = document.activeElement?.closest?.('.list .g');
  const to = step && g && (step > 0 ? g.nextElementSibling : g.previousElementSibling);
  if (to) { e.preventDefault(); to.focus(); openGame(Number(to.dataset.g)); }
});
// Une illustration indisponible disparaît sans laisser d'icône cassée.
document.addEventListener('error', (e) => { if (e.target.closest?.('.rank')) e.target.replaceWith(e.target.alt); else if (e.target.tagName === 'IMG') e.target.style.visibility = 'hidden'; }, true);

/** Pied de page : version installée et mises à jour. */
let majKey = '';
function majHtml() {
  const u = S.update; const el = document.getElementById('maj'); if (!el || !S.version) return;
  const key = JSON.stringify([S.version, u, S.stats]); if (key === majKey) return; majKey = key;
  const link = (t) => `<a href="${esc(u.page || '')}" target="_blank" rel="noopener">${t}</a>`;
  const text = { current: 'À jour.', ready: `Version ${esc(u?.version)} prête : elle s’installera dès que tu ne seras ni en file ni en partie.`, installing: `Installation de la version ${esc(u?.version)}…`, manual: u && `Version ${esc(u.version)} disponible, à ${link('télécharger à la main')}.`, failed: u && `La version ${esc(u.version)} n’a pas démarré sur ce PC : la précédente a été remise.`, error: 'Vérification impossible pour le moment.' }[u?.status] || '';
  el.innerHTML = `Version ${esc(S.version)}. ${S.stats ? `Statistiques : ${source(S.stats)}. ` : ''}${text}${u ? ` <button data-maj="now=1">Vérifier les mises à jour</button><button data-maj="auto=${u.auto ? 0 : 1}">${u.auto ? 'Couper' : 'Activer'} les mises à jour automatiques</button>` : ''}`;
}
let quitting = false, build = null, lastGoal;
let es;
async function onState(e) {
  S = JSON.parse(e.data);
  // L'application a été mise à jour pendant que la page était ouverte.
  if (build && S.build !== build) return location.reload();
  if (S.quit) { quitting = true; window.chrome?.webview?.postMessage('fermer'); return; } // fenêtre de l'application
  build = S.build; quitting = false; majHtml();
  if (S.select) deadline = Date.now() + S.select.timer.left;
  if (S.phase === 'ChampSelect' && lastPhase !== 'ChampSelect') view = 'live';
  lastPhase = S.phase;
  if (S.latest !== lastLatest) {
    const fresh = lastLatest && S.latest && !S.sync; lastLatest = S.latest;
    await loadList();
    if (S.latest && (fresh || !detail)) { if (fresh && S.phase !== 'ChampSelect') { view = 'hist'; ui.game = 'sum'; } await openGame(S.latest); }
    if (!S.latest) { detail = null; sel = null; }
  }
  const about = `${S.goalAt}|${S.stats?.matches}|${S.stats?.tiers}|${S.lpAt}`; if (about !== lastGoal) { lastGoal = about; await loadList(); if (sel) await openGame(sel); }
  render();
}
function listen() {
  es = new EventSource('/events'); es.onmessage = onState;
  es.onerror = () => {
    S = { ...S, connected: false, select: null, error: quitting ? 'LoL Coach est arrêté. Pour le rouvrir, double-clique sur l’icône « LoL Coach ».' : 'Connexion à LoL Coach perdue. Il redémarre tout seul en quelques secondes ; sinon, double-clique sur l’icône « LoL Coach ».' }; render();
    // Selon le navigateur, la reconnexion automatique peut s'arrêter : on la relance.
    if (es.readyState === 2) { es.close(); setTimeout(listen, 3000); }
  };
}
listen();
