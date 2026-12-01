/* ============================================================
   PIQUE (Spades) — moteur de règles pur, UMD, sans DOM
   ------------------------------------------------------------
   4 joueurs, 2 équipes : sièges 0+2 contre 1+3.
   52 cartes, 13 par joueur, pique = atout.
   Annonces 0..13 (0 = NIL), obligation de fournir la couleur,
   pique non entamable tant qu'il n'est pas « cassé ».
   Score : annonce tenue = 10×annonce + 1 par pli en plus (sac) ;
   échouée = −10×annonce ; 10 sacs = −100 ; nil = ±100.
   Partie en 500 points.

   Cartes = chaînes : 'SA', 'HK', 'D10', 'C9'…
   ============================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Spades = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SUITS = ['S', 'H', 'D', 'C'];              // S = pique (atout)
  var RANKS = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
  var VALUE = {}; RANKS.forEach(function (r, i) { VALUE[r] = i + 2; });
  var TEAMS = [[0, 2], [1, 3]];
  var TARGET = 500;

  function fullDeck() {
    var d = [];
    SUITS.forEach(function (s) { RANKS.forEach(function (r) { d.push(s + r); }); });
    return d;
  }
  function suitOf(card) { return card.charAt(0); }
  function rankOf(card) { return card.slice(1); }
  function valueOf(card) { return VALUE[rankOf(card)] || 0; }

  function defaultRng() { return Math.random(); }
  function shuffle(deck, rng) {
    var d = deck.slice();
    for (var i = d.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = d[i]; d[i] = d[j]; d[j] = t;
    }
    return d;
  }
  function teamOf(seat) { return seat % 2; }   /* 0+2 -> 0 ; 1+3 -> 1 */

  function sortHand(h) {
    var order = { S: 0, H: 1, D: 2, C: 3 };
    return h.slice().sort(function (a, b) {
      var s = order[suitOf(a)] - order[suitOf(b)];
      if (s !== 0) return s;
      return valueOf(b) - valueOf(a);
    });
  }

  function createGame() {
    return {
      game: 'spades',
      players: [0, 1, 2, 3].map(function (i) { return { seat: i, hand: [], bid: null, tricks: 0, nil: false }; }),
      scores: [0, 0],
      bags: [0, 0],
      dealer: 3,
      turn: 0,
      phase: 'bid',          /* bid -> play -> scored */
      trick: [],             /* [{seat, card}] */
      trickWinner: null,
      spadesBroken: false,
      round: 1,
      log: [],
      roundHistory: [],
      over: false,
      winTeam: null,
      rev: 0
    };
  }

  /* --------------------------- distribution --------------------------- */
  function deal(state, deck) {
    var cards = deck ? deck.slice() : shuffle(fullDeck(), defaultRng);
    if (cards.length !== 52) throw new Error('jeu de 52 cartes attendu');
    state.players.forEach(function (p, i) {
      p.hand = sortHand(cards.slice(i * 13, i * 13 + 13));
      p.bid = null; p.tricks = 0; p.nil = false;
    });
    state.trick = [];
    state.trickWinner = null;
    state.spadesBroken = false;
    state.phase = 'bid';
    state.turn = (state.dealer + 1) % 4;
    state.rev++;
    state.log.push('Donne ' + state.round + ' — ' + state.turn + ' commence les annonces');
    return state;
  }

  function newRound(state) {
    state.round++;
    state.dealer = (state.dealer + 1) % 4;
    return deal(state);
  }

  function currentSeat(state) { return state.turn; }

  /* ------------------------------ annonces ------------------------------ */
  function bid(state, seat, value) {
    if (state.phase !== 'bid') return { error: 'Les annonces sont terminées.' };
    if (seat !== state.turn) return { error: "Ce n'est pas à vous d'annoncer." };
    if (!Number.isInteger(value) || value < 0 || value > 13) return { error: 'Annonce invalide (0 à 13).' };
    var p = state.players[seat];
    p.bid = value;
    p.nil = value === 0;
    state.log.push('Siège ' + seat + ' annonce ' + value + (value === 0 ? ' (NIL)' : ''));
    state.turn = (seat + 1) % 4;
    state.rev++;
    if (state.players.every(function (x) { return x.bid !== null; })) {
      state.phase = 'play';
      state.turn = (state.dealer + 1) % 4;
      state.log.push('Les annonces sont faites — ' + state.turn + ' entame');
    }
    return { ok: true };
  }

  /* -------------------------------- jeu -------------------------------- */
  function hasSuit(hand, suit) { return hand.some(function (c) { return suitOf(c) === suit; }); }

  function legalCards(state, seat) {
    var hand = state.players[seat].hand;
    if (state.phase !== 'play') return [];
    if (state.turn !== seat) return [];
    if (!state.trick.length) {
      /* on entame : pique interdit tant qu'il n'est pas cassé, sauf main 100 % pique */
      if (!state.spadesBroken && (hasSuit(hand, 'H') || hasSuit(hand, 'D') || hasSuit(hand, 'C'))) {
        return hand.filter(function (c) { return suitOf(c) !== 'S'; });
      }
      return hand.slice();
    }
    var led = suitOf(state.trick[0].card);
    if (hasSuit(hand, led)) return hand.filter(function (c) { return suitOf(c) === led; });
    return hand.slice();
  }

  function play(state, seat, card) {
    if (state.phase !== 'play') return { error: 'Ce n\'est pas la phase de jeu.' };
    if (seat !== state.turn) return { error: "Ce n'est pas à vous de jouer." };
    var p = state.players[seat];
    if (p.hand.indexOf(card) < 0) return { error: 'Cette carte n\'est pas dans votre main.' };
    var legal = legalCards(state, seat);
    if (legal.indexOf(card) < 0) {
      if (!state.trick.length && suitOf(card) === 'S') return { error: 'Le pique ne peut pas être entamé avant d\'être cassé.' };
      return { error: 'Vous devez fournir la couleur demandée.' };
    }

    p.hand.splice(p.hand.indexOf(card), 1);
    state.trick.push({ seat: seat, card: card });
    if (suitOf(card) === 'S') state.spadesBroken = true;
    state.turn = (seat + 1) % 4;
    state.rev++;

    if (state.trick.length === 4) resolveTrick(state);
    return { ok: true };
  }

  function resolveTrick(state) {
    var led = suitOf(state.trick[0].card);
    var best = state.trick[0];
    for (var i = 1; i < state.trick.length; i++) {
      var t = state.trick[i];
      var bs = suitOf(best.card), ts = suitOf(t.card);
      if (ts === bs) { if (valueOf(t.card) > valueOf(best.card)) best = t; }
      else if (ts === 'S') best = t;
    }
    state.players[best.seat].tricks++;
    state.trickWinner = best.seat;
    state.log.push('Pli : siège ' + best.seat + ' (' + best.card + ')');
    state.trick = [];
    state.turn = best.seat;
    state.rev++;

    var done = state.players.every(function (p) { return p.hand.length === 0; });
    if (done) { scoreRound(state); }
  }

  /* -------------------------------- score -------------------------------- */
  function scoreRound(state) {
    var res = [0, 0];
    [0, 1].forEach(function (team) {
      var seats = TEAMS[team];
      var bidSum = 0, tricks = 0, detail = [];
      seats.forEach(function (s) {
        var p = state.players[s];
        tricks += p.tricks;
        if (p.nil) {
          detail.push('NIL ' + (p.tricks === 0 ? '+100' : '-100'));
          res[team] += (p.tricks === 0 ? 100 : -100);
        } else {
          bidSum += p.bid;
        }
      });
      var extra = tricks - bidSum;
      if (tricks >= bidSum) {
        res[team] += 10 * bidSum + Math.max(0, extra);
        state.bags[team] += Math.max(0, extra);
        detail.push(bidSum + ' annoncés / ' + tricks + ' pris');
      } else {
        res[team] -= 10 * bidSum;
        detail.push(bidSum + ' annoncés / ' + tricks + ' pris (échoué)');
      }
      state.scores[team] += res[team];
      state.roundHistory.push({ round: state.round, team: team, delta: res[team], text: detail.join(' · ') });
      state.log.push('Équipe ' + team + ' : ' + (res[team] >= 0 ? '+' : '') + res[team] + ' — ' + detail.join(' · '));
    });

    [0, 1].forEach(function (team) {
      if (state.bags[team] >= 10) {
        state.scores[team] -= 100;
        state.bags[team] -= 10;
        state.log.push('10 sacs — équipe ' + team + ' : -100');
      }
    });

    state.phase = 'scored';
    state.rev++;
    if (state.scores[0] >= TARGET || state.scores[1] >= TARGET || state.round >= 10) {
      state.over = true;
      state.winTeam = state.scores[0] === state.scores[1] ? null : (state.scores[0] > state.scores[1] ? 0 : 1);
      state.log.push(state.winTeam === null ? 'Égalité finale' : 'Victoire de l\'équipe ' + state.winTeam);
    }
    return { ok: true };
  }

  return {
    SUITS: SUITS, RANKS: RANKS, VALUE: VALUE, TEAMS: TEAMS, TARGET: TARGET,
    fullDeck: fullDeck, suitOf: suitOf, rankOf: rankOf, valueOf: valueOf,
    teamOf: teamOf, sortHand: sortHand, shuffle: shuffle,
    createGame: createGame, deal: deal, newRound: newRound, currentSeat: currentSeat,
    bid: bid, legalCards: legalCards, play: play, scoreRound: scoreRound
  };
});
