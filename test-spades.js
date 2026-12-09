/* Tests du moteur Pique (Spades) — node test-spades.js */
'use strict';
const assert = require('assert');
const S = require('./public/spades.js');

let ok = 0, ko = 0;
function t(name, fn) {
  try { fn(); console.log('✔ ' + name); ok++; }
  catch (e) { console.log('✘ ' + name + '\n    ' + e.message); ko++; }
}

/* petite fabrique d'état pour les tests ciblés */
function fresh(hands, opts) {
  const st = S.createGame();
  (hands || []).forEach((h, i) => { st.players[i].hand = h; });
  st.phase = (opts && opts.phase) || 'play';
  st.turn = (opts && opts.turn != null) ? opts.turn : 0;
  st.dealer = 3;
  return st;
}

/* ------------------------- 1. distribution ------------------------- */
t('52 cartes distribuées, 13 par joueur, aucune en double', () => {
  const st = S.createGame();
  S.deal(st);
  const all = st.players.flatMap(p => p.hand);
  assert.strictEqual(all.length, 52);
  assert.strictEqual(new Set(all).size, 52);
  st.players.forEach(p => assert.strictEqual(p.hand.length, 13));
  assert.strictEqual(st.phase, 'bid');
  assert.strictEqual(st.turn, 0, 'le joueur à gauche du donneur (3) commence : siège 0');
});

t('le donneur tourne à chaque donne', () => {
  const st = S.createGame();
  S.deal(st);
  const d0 = st.dealer;
  S.newRound(st);
  assert.strictEqual(st.dealer, (d0 + 1) % 4);
});

/* --------------------------- 2. annonces --------------------------- */
t('annonces : mauvais siège refusé, valeur hors 0-13 refusée', () => {
  const st = S.createGame(); S.deal(st);
  assert.ok(S.bid(st, 1, 3).error, 'siège 1 ne peut pas annoncer en premier');
  assert.ok(S.bid(st, 0, 14).error, '14 refusé');
  assert.ok(S.bid(st, 0, -1).error, '-1 refusé');
  assert.ok(S.bid(st, 0, 3).ok);
});

t('après 4 annonces, on passe au jeu et le siège 0 entame', () => {
  const st = S.createGame(); S.deal(st);
  [3, 4, 2, 5].forEach((v, i) => S.bid(st, i, v));
  assert.strictEqual(st.phase, 'play');
  assert.strictEqual(st.turn, 0);
});

t('une annonce à 0 est marquée NIL', () => {
  const st = S.createGame(); S.deal(st);
  S.bid(st, 0, 0);
  assert.strictEqual(st.players[0].nil, true);
});

/* ----------------------------- 3. jeu ----------------------------- */
t('obligation de fournir la couleur demandée', () => {
  const st = fresh([['H5', 'C3'], ['H9', 'D4'], ['S2', 'D7'], ['H7', 'C9']]);
  st.trick = [{ seat: 0, card: 'H5' }];
  st.turn = 1;
  const legal = S.legalCards(st, 1);
  assert.deepStrictEqual(legal, ['H9'], 'seul le cœur est jouable');
  assert.ok(S.play(st, 1, 'D4').error, 'un carreau sans cœur doit être refusé');
});

t('le pique ne peut pas être entamé avant d\'être cassé', () => {
  const st = fresh([['S5', 'H3'], ['H9'], ['H2'], ['H4']]);
  const legal = S.legalCards(st, 0);
  assert.ok(legal.indexOf('S5') < 0, 'S5 ne doit pas être proposé');
  assert.ok(S.play(st, 0, 'S5').error);
});

t('pique entamable si la main est 100 % pique', () => {
  const st = fresh([['S5', 'S3'], ['H9'], ['H2'], ['H4']]);
  const legal = S.legalCards(st, 0);
  assert.deepStrictEqual(legal.sort(), ['S3', 'S5']);
});

t('un pique joué sur une autre couleur « casse » le pique', () => {
  const st = fresh([['H5'], ['S9'], ['H2'], ['H4']]);
  st.trick = [{ seat: 0, card: 'H5' }];
  st.turn = 1;
  assert.ok(S.play(st, 1, 'S9').ok);
  assert.strictEqual(st.spadesBroken, true);
});

t('le pli est remporté par le plus fort atout', () => {
  const st = fresh([['H5'], ['S9'], ['S2'], ['H7']]);
  S.play(st, 0, 'H5'); S.play(st, 1, 'S9'); S.play(st, 2, 'S2'); S.play(st, 3, 'H7');
  assert.strictEqual(st.trickWinner, 1, 'S9 bat S2 et les cœurs');
  assert.strictEqual(st.players[1].tricks, 1);
  assert.strictEqual(st.turn, 1, 'le gagnant entame le pli suivant');
});

t('sans atout, le plus fort de la couleur demandée gagne', () => {
  const st = fresh([['H5'], ['H9'], ['H2'], ['C7']]);
  S.play(st, 0, 'H5'); S.play(st, 1, 'H9'); S.play(st, 2, 'H2'); S.play(st, 3, 'C7');
  assert.strictEqual(st.trickWinner, 1);
});

t('13 plis terminés -> phase scored', () => {
  const st = S.createGame(); S.deal(st);
  [3, 4, 2, 5].forEach((v, i) => S.bid(st, i, v));
  let guard = 0;
  while (st.phase === 'play' && guard++ < 200) {
    const seat = st.turn;
    const card = S.legalCards(st, seat)[0];
    S.play(st, seat, card);
  }
  assert.strictEqual(st.phase, 'scored');
  assert.strictEqual(st.players.reduce((n, p) => n + p.tricks, 0), 13);
});

/* ---------------------------- 4. score ---------------------------- */
t('annonce tenue : 10 × annonce + 1 par pli en plus', () => {
  const st = S.createGame();
  st.phase = 'scored';
  st.players[0].bid = 4; st.players[0].tricks = 5;
  st.players[2].bid = 3; st.players[2].tricks = 3;
  st.players[1].bid = 2; st.players[1].tricks = 1;
  st.players[3].bid = 2; st.players[3].tricks = 4;
  S.scoreRound(st);
  assert.strictEqual(st.scores[0], 10 * 7 + 1, 'équipe 0 : 7 annoncés, 8 pris -> 70 + 1');
  assert.strictEqual(st.bags[0], 1);
  assert.strictEqual(st.scores[1], 41, 'équipe 1 : 4 annoncés, 5 pris -> tenue (40 + 1 sac)');
  assert.strictEqual(st.bags[1], 1);
});

t('annonce échouée : −10 × annonce, aucun sac ajouté', () => {
  const st = S.createGame();
  st.players[0].bid = 5; st.players[0].tricks = 2;
  st.players[2].bid = 5; st.players[2].tricks = 2;
  st.players[1].bid = 1; st.players[1].tricks = 4;
  st.players[3].bid = 1; st.players[3].tricks = 5;
  S.scoreRound(st);
  assert.strictEqual(st.scores[0], -100);
  assert.strictEqual(st.bags[0], 0);
});

t('nil réussi = +100, nil raté = −100', () => {
  const st = S.createGame();
  st.players[0].bid = 0; st.players[0].nil = true; st.players[0].tricks = 0;
  st.players[2].bid = 5; st.players[2].tricks = 6;
  st.players[1].bid = 3; st.players[1].tricks = 3;
  st.players[3].bid = 3; st.players[3].tricks = 4;
  S.scoreRound(st);
  assert.strictEqual(st.scores[0], 100 + (10 * 5 + 1));

  const st2 = S.createGame();
  st2.players[0].bid = 0; st2.players[0].nil = true; st2.players[0].tricks = 1;
  st2.players[2].bid = 5; st2.players[2].tricks = 5;
  st2.players[1].bid = 3; st2.players[1].tricks = 3;
  st2.players[3].bid = 3; st2.players[3].tricks = 4;
  S.scoreRound(st2);
  /* le pli pris par le nil compte dans le total de l'équipe : 6 pris pour 5
     annoncés -> 50 + 1 sac, puis -100 pour le nil raté = -49. */
  assert.strictEqual(st2.scores[0], -49);
});

t('10 sacs = −100 et le compteur repart', () => {
  const st = S.createGame();
  st.bags[0] = 9;
  st.players[0].bid = 2; st.players[0].tricks = 3;   /* +1 sac -> 10 */
  st.players[2].bid = 2; st.players[2].tricks = 2;
  st.players[1].bid = 9; st.players[1].tricks = 9;
  st.players[3].bid = 4; st.players[3].tricks = 4;
  S.scoreRound(st);
  assert.strictEqual(st.bags[0], 0);
  assert.strictEqual(st.scores[0], (10 * 4 + 1) - 100);
});

t('partie terminée à 500 points', () => {
  const st = S.createGame();
  st.scores[0] = 495;
  st.players[0].bid = 5; st.players[0].tricks = 5;
  st.players[2].bid = 5; st.players[2].tricks = 5;
  st.players[1].bid = 1; st.players[1].tricks = 1;
  st.players[3].bid = 1; st.players[3].tricks = 2;
  S.scoreRound(st);
  assert.strictEqual(st.over, true);
  assert.strictEqual(st.winTeam, 0);
});


/* ------------------------- 5. modes de jeu ------------------------- */
t('mode par défaut = équipes', () => {
  const st = S.createGame();
  assert.strictEqual(st.mode, 'teams');
  assert.strictEqual(st.rounds, 4);
});

t('mode solo : score individuel', () => {
  const st = S.createGame({ mode: 'solo' });
  assert.strictEqual(st.mode, 'solo');
  st.players[0].bid = 3; st.players[0].tricks = 4;   /* +31 */
  st.players[1].bid = 5; st.players[1].tricks = 2;   /* -50 */
  st.players[2].bid = 0; st.players[2].nil = true; st.players[2].tricks = 0; /* +100 */
  st.players[3].bid = 4; st.players[3].tricks = 7;   /* +43 */
  S.scoreRound(st);
  assert.strictEqual(st.players[0].score, 31);
  assert.strictEqual(st.players[1].score, -50);
  assert.strictEqual(st.players[2].score, 100);
  assert.strictEqual(st.players[3].score, 43);
  assert.strictEqual(st.scores[0], 0, 'les scores d\'équipe ne bougent pas en solo');
});

t('solo : 10 sacs = -100 pour ce joueur seulement', () => {
  const st = S.createGame({ mode: 'solo' });
  st.players[0].bags = 9;
  st.players[0].bid = 2; st.players[0].tricks = 3;   /* +21, +1 sac -> 10 */
  st.players[1].bid = 4; st.players[1].tricks = 4;
  st.players[2].bid = 3; st.players[2].tricks = 3;
  st.players[3].bid = 3; st.players[3].tricks = 3;
  S.scoreRound(st);
  assert.strictEqual(st.players[0].bags, 0);
  assert.strictEqual(st.players[0].score, 21 - 100);
});

t('la partie s\'arrête après 4 manches même sans 500 points', () => {
  const st = S.createGame();
  st.round = 4;
  st.players.forEach((p, i) => { p.bid = 3; p.tricks = i === 0 ? 4 : 3; });
  S.scoreRound(st);
  assert.strictEqual(st.over, true);
});

t('solo : vainqueur = meilleur score individuel', () => {
  const st = S.createGame({ mode: 'solo', rounds: 1 });
  st.players[0].bid = 5; st.players[0].tricks = 6;
  st.players[1].bid = 3; st.players[1].tricks = 3;
  st.players[2].bid = 2; st.players[2].tricks = 2;
  st.players[3].bid = 2; st.players[3].tricks = 2;
  S.scoreRound(st);
  assert.strictEqual(st.over, true);
  assert.strictEqual(st.winSeat, 0);
});

console.log('\n' + ok + ' réussis, ' + ko + ' échoués');
process.exit(ko ? 1 : 0);
