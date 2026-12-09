/* ============================================================
   PIQUE (Spades) — moteur de règles pur, UMD, sans DOM
   ------------------------------------------------------------
   4 joueurs, 13 cartes, pique = atout.
   DEUX MODES :
     - 'teams' : 2 équipes (sièges 0+2 contre 1+3), score d'équipe ;
     - 'solo'  : chacun pour soi, score individuel.
   Annonces 0..13 (0 = NIL), obligation de fournir, pique non
   entamable tant qu'il n'est pas cassé.
   Score : contrat tenu = 10×annonce + 1 par pli en plus (sac) ;
   raté = −10×annonce ; 10 sacs = −100 ; nil = ±100.
   Partie en 4 manches (ou 500 points).
   ============================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Spades = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SUITS = ['S', 'H', 'D', 'C'];
  var RANKS = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
  var VALUE = {}; RANKS.forEach(function (r, i) { VALUE[r] = i + 2; });
  var TEAMS = [[0, 2], [1, 3]];
  var DEFAULT_TARGET = 500;
  var DEFAULT_ROUNDS = 4;

  function fullDeck() {
    var d = [];
    SUITS.forEach(function (s) { RANKS.forEach(function (r) { d.push(s + r); }); });
    return d;
  }
  function suitOf(c) { return c.charAt(0); }
  function rankOf(c) { return c.slice(1); }
  function valueOf(c) { return VALUE[rankOf(c)] || 0; }

  function shuffle(deck, rng) {
    var d = deck.slice();
    rng = rng || Math.random;
    for (var i = d.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = d[i]; d[i] = d[j]; d[j] = t;
    }
    return d;
  }
  function teamOf(seat, mode) { return mode === 'solo' ? seat : seat % 2; }

  function sortHand(h) {
    var order = { S: 0, H: 1, D: 2, C: 3 };
    return h.slice().sort(function (a, b) {
      var s = order[suitOf(a)] - order[suitOf(b)];
      return s !== 0 ? s : valueOf(b) - valueOf(a);
    });
  }

  function createGame(opts) {
    opts = opts || {};
    var mode = opts.mode === 'solo' ? 'solo' : 'teams';
    return {
      game: 'spades',
      mode: mode,
      rounds: opts.rounds || DEFAULT_ROUNDS,
      target: opts.target || DEFAULT_TARGET,
      players: [0, 1, 2, 3].map(function (i) {
        return { seat: i, hand: [], bid: null, tricks: 0, nil: false, score: 0, bags: 0 };
      }),
      scores: [0, 0],          /* équipes */
      bags: [0, 0],
      dealer: 3,
      turn: 0,
      phase: 'bid',
      trick: [],
      trickWinner: null,
      spadesBroken: false,
      round: 1,
      log: [],
      roundHistory: [],
      over: false,
      winTeam: null,
      winSeat: null,
      rev: 0
    };
  }

  function deal(state, deck) {
    var cards = deck ? deck.slice() : shuffle(fullDeck());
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
    state.log.push('Manche ' + state.round + ' — siège ' + (state.turn + 1) + ' commence les annonces');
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
    state.log.push('Siège ' + (seat + 1) + ' annonce ' + value + (value === 0 ? ' (NIL)' : ''));
    state.turn = (seat + 1) % 4;
    state.rev++;
    if (state.players.every(function (x) { return x.bid !== null; })) {
      state.phase = 'play';
      state.turn = (state.dealer + 1) % 4;
      state.log.push('Annonces faites — siège ' + (state.turn + 1) + ' entame');
    }
    return { ok: true };
  }

  /* -------------------------------- jeu -------------------------------- */
  function hasSuit(hand, suit) { return hand.some(function (c) { return suitOf(c) === suit; }); }

  function legalCards(state, seat) {
    var hand = state.players[seat].hand;
    if (state.phase !== 'play' || state.turn !== seat) return [];
    if (!state.trick.length) {
      var hasNonSpade = hasSuit(hand, 'H') || hasSuit(hand, 'D') || hasSuit(hand, 'C');
      if (!state.spadesBroken && hasNonSpade) {
        return hand.filter(function (c) { return suitOf(c) !== 'S'; });
      }
      return hand.slice();
    }
    var led = suitOf(state.trick[0].card);
    if (hasSuit(hand, led)) return hand.filter(function (c) { return suitOf(c) === led; });
    return hand.slice();
  }

  function play(state, seat, card) {
    if (state.phase !== 'play') return { error: "Ce n'est pas la phase de jeu." };
    if (seat !== state.turn) return { error: "Ce n'est pas à vous de jouer." };
    var p = state.players[seat];
    if (p.hand.indexOf(card) < 0) return { error: "Cette carte n'est pas dans votre main." };
    var legal = legalCards(state, seat);
    if (legal.indexOf(card) < 0) {
      if (!state.trick.length && suitOf(card) === 'S') return { error: "Le pique ne peut pas être entamé avant d'être cassé." };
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
    var best = state.trick[0];
    for (var i = 1; i < state.trick.length; i++) {
      var t = state.trick[i];
      var bs = suitOf(best.card), ts = suitOf(t.card);
      if (ts === bs) { if (valueOf(t.card) > valueOf(best.card)) best = t; }
      else if (ts === 'S') best = t;
    }
    state.players[best.seat].tricks++;
    state.trickWinner = best.seat;
    state.log.push('Pli remporté par le siège ' + (best.seat + 1) + ' (' + best.card + ')');
    state.trick = [];
    state.turn = best.seat;
    state.rev++;
    if (state.players.every(function (p) { return p.hand.length === 0; })) scoreRound(state);
  }

  /* -------------------------------- score -------------------------------- */
  function contractScore(bidVal, tricks) {
    if (tricks >= bidVal) return { points: 10 * bidVal + (tricks - bidVal), bags: tricks - bidVal };
    return { points: -10 * bidVal, bags: 0 };
  }

  function scoreOne(state, bids, tricks, target) {
    var res = 0, bags = 0, detail = [];
    if (bids.nilSeats.length) {
      bids.nilSeats.forEach(function (s) {
        var okNil = state.players[s].tricks === 0;
        res += okNil ? 100 : -100;
        detail.push('NIL siège ' + (s + 1) + ' ' + (okNil ? '+100' : '-100'));
      });
    }
    var cs = contractScore(bids.sum, tricks);
    res += cs.points;
    bags += cs.bags;
    detail.push(bids.sum + ' annoncés / ' + tricks + ' pris');
    if (target) { target.score += res; target.bags += bags; }
    return { points: res, bags: bags, text: detail.join(' · ') };
  }

  function scoreRound(state) {
    if (state.mode === 'solo') {
      state.players.forEach(function (p) {
        var bids = { sum: p.nil ? 0 : p.bid, nilSeats: p.nil ? [p.seat] : [] };
        var tmp = { score: 0, bags: 0 };
        var r = scoreOne(state, bids, p.tricks, tmp);
        /* le nil est déjà compté dans scoreOne : on isole la part contrat */
        p.score += r.points;
        p.bags += r.bags;
        state.roundHistory.push({ round: state.round, seat: p.seat, delta: r.points, text: r.text });
        state.log.push('Siège ' + (p.seat + 1) + ' : ' + (r.points >= 0 ? '+' : '') + r.points + ' — ' + r.text);
      });
      state.players.forEach(function (p) {
        if (p.bags >= 10) { p.score -= 100; p.bags -= 10; state.log.push('10 sacs siège ' + (p.seat + 1) + ' : -100'); }
      });
    } else {
      [0, 1].forEach(function (team) {
        var seats = TEAMS[team];
        var nilSeats = [], sum = 0, tricks = 0;
        seats.forEach(function (s) {
          var p = state.players[s];
          tricks += p.tricks;
          if (p.nil) nilSeats.push(s); else sum += p.bid;
        });
        var tmp = { score: state.scores[team], bags: state.bags[team] };
        var before = state.scores[team];
        var r = scoreOne(state, { sum: sum, nilSeats: nilSeats }, tricks, null);
        state.scores[team] = before + r.points;
        state.bags[team] += r.bags;
        state.roundHistory.push({ round: state.round, team: team, delta: r.points, text: r.text });
        state.log.push('Équipe ' + (team === 0 ? 'A' : 'B') + ' : ' + (r.points >= 0 ? '+' : '') + r.points + ' — ' + r.text);
      });
      [0, 1].forEach(function (team) {
        if (state.bags[team] >= 10) {
          state.scores[team] -= 100; state.bags[team] -= 10;
          state.log.push('10 sacs — équipe ' + (team === 0 ? 'A' : 'B') + ' : -100');
        }
      });
    }

    state.phase = 'scored';
    state.rev++;

    var maxScore = 0;
    if (state.mode === 'solo') state.players.forEach(function (p) { maxScore = Math.max(maxScore, p.score); });
    else maxScore = Math.max(state.scores[0], state.scores[1]);

    if (state.round >= state.rounds || maxScore >= state.target) {
      state.over = true;
      if (state.mode === 'solo') {
        var best = -1e9, bestSeat = null, tie = false;
        state.players.forEach(function (p) {
          if (p.score > best) { best = p.score; bestSeat = p.seat; tie = false; }
          else if (p.score === best) tie = true;
        });
        state.winSeat = tie ? null : bestSeat;
      } else {
        state.winTeam = state.scores[0] === state.scores[1] ? null : (state.scores[0] > state.scores[1] ? 0 : 1);
      }
      state.log.push('Fin de partie');
    }
    return { ok: true };
  }

  return {
    SUITS: SUITS, RANKS: RANKS, VALUE: VALUE, TEAMS: TEAMS,
    DEFAULT_TARGET: DEFAULT_TARGET, DEFAULT_ROUNDS: DEFAULT_ROUNDS,
    fullDeck: fullDeck, suitOf: suitOf, rankOf: rankOf, valueOf: valueOf,
    teamOf: teamOf, sortHand: sortHand, shuffle: shuffle,
    createGame: createGame, deal: deal, newRound: newRound, currentSeat: currentSeat,
    bid: bid, legalCards: legalCards, play: play, scoreRound: scoreRound
  };
});
