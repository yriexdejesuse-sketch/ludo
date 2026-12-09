/* ============================================================
   PIQUE — intelligence artificielle (remplit les sièges vides)
   ------------------------------------------------------------
   Pas de partenaires, pas de mémoire : une heuristique solide.
   - annonce : As, Rois protégés, longueur à pique, coupes.
   - jeu : entame la plus sûre, gagne au plus petit, défausse
     la plus basse (hors pique si possible).
   ============================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SpadesAI = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var HONORS = ['A', 'K', 'Q', 'J', '10'];

  function bySuit(hand) {
    var out = { S: [], H: [], D: [], C: [] };
    hand.forEach(function (c) { out[c.charAt(0)].push(c); });
    return out;
  }

  /* combien de plis ce joueur peut espérer, très approximativement */
  function bid(hand) {
    var s = bySuit(hand);
    var pts = 0;
    ['H', 'D', 'C'].forEach(function (suit) {
      var h = s[suit];
      if (h.indexOf(suit + 'A') >= 0) pts += 1;
      else if (h.indexOf(suit + 'K') >= 0 && h.length >= 3) pts += 0.5;
      if (h.length === 0) pts += 0.5;              /* coupe possible */
      if (h.length === 1 && h[0] !== suit + 'A') pts += 0.25;
    });
    var sp = s.S;
    var highSpades = sp.filter(function (c) { return HONORS.indexOf(c.slice(1)) >= 0; }).length;
    pts += highSpades * 0.5;
    if (sp.length >= 5) pts += 0.5;
    if (sp.length >= 7) pts += 0.5;
    var n = Math.round(pts);
    return Math.max(0, Math.min(13, n));
  }

  function bestOfTrick(state) {
    var t = state.trick;
    if (!t.length) return null;
    var best = t[0];
    for (var i = 1; i < t.length; i++) {
      var c = t[i], bs = best.card.charAt(0), cs = c.card.charAt(0);
      if (cs === bs) { if (value(c.card) > value(best.card)) best = c; }
      else if (cs === 'S') best = c;
    }
    return best;
  }

  function value(card) {
    var R = { '2':2,'3':3,'4':4,'5':5,'6':6,'7':7,'8':8,'9':9,'10':10,'J':11,'Q':12,'K':13,'A':14 };
    return R[card.slice(1)] || 0;
  }

  function beats(card, bestCard, ledSuit) {
    if (!bestCard) return true;
    var cs = card.charAt(0), bs = bestCard.charAt(0);
    if (cs === bs) return value(card) > value(bestCard);
    return cs === 'S' && bs !== 'S';       /* un pique coupe une autre couleur */
  }

  /* choisit une carte légale */
  function play(state, seat, engine) {
    var legal = engine.legalCards(state, seat);
    if (!legal.length) return null;

    if (!state.trick.length) {
      /* entame : un As hors pique est une bonne entame ; sinon la plus basse
         de la couleur la plus longue (pour se faire une coupe ensuite). */
      var aces = legal.filter(function (c) { return c.slice(1) === 'A' && c.charAt(0) !== 'S'; });
      if (aces.length) return aces[0];
      var counts = { H: [], D: [], C: [], S: [] };
      legal.forEach(function (c) { counts[c.charAt(0)].push(c); });
      var pickSuit = 'S', bestLen = -1;
      ['H', 'D', 'C'].forEach(function (s) {
        if (counts[s].length > bestLen) { bestLen = counts[s].length; pickSuit = s; }
      });
      var pool = counts[pickSuit].length ? counts[pickSuit] : legal;
      pool.sort(function (a, b) { return value(a) - value(b); });
      return pool[0];
    }

    var best = bestOfTrick(state).card;
    var ledSuit = state.trick[0].card.charAt(0);
    var winners = legal.filter(function (c) { return beats(c, best, ledSuit); });
    if (winners.length) {
      winners.sort(function (a, b) { return value(a) - value(b); });  /* gagne au plus petit */
      return winners[0];
    }
    /* ne peut pas gagner : défausse la plus basse, hors pique si possible */
    var dump = legal.filter(function (c) { return c.charAt(0) !== 'S'; });
    var pool2 = dump.length ? dump : legal;
    pool2.sort(function (a, b) { return value(a) - value(b); });
    return pool2[0];
  }

  return { bid: bid, play: play, value: value };
});
