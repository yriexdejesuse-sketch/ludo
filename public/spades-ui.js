/* ============================================================
   PIQUE — écran de jeu : TOI contre 3 ORDINATEURS
   ------------------------------------------------------------
   Chacun pour soi (aucune équipe, aucun partenaire).
   Ta main est visible en bas ; les trois ordinateurs sont
   autour, leurs cartes face cachée. Les bots jouent seuls.
   ============================================================ */
(function () {
  'use strict';
  if (!window.Spades) { console.warn('[PIQUE] spades.js manquant'); return; }
  var S = window.Spades;
  var AI = window.SpadesAI;
  var SYM = { S: '♠', H: '♥', D: '♦', C: '♣' };
  var HUMAN = 0;

  var st = null, dealing = false, dealTimer = null, botTimer = null;

  function $(s) { return document.querySelector(s); }
  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  function isRed(c) { var s = S.suitOf(c); return s === 'H' || s === 'D'; }
  function nameOf(seat) { return seat === HUMAN ? 'Toi' : 'Ordi ' + seat; }

  function cardEl(card, opts) {
    opts = opts || {};
    var b = document.createElement(opts.asButton ? 'button' : 'div');
    b.className = 'sp-card ' + (isRed(card) ? 'red' : 'black') + (opts.flat ? ' flat' : '');
    b.innerHTML = '<span class="cr">' + S.rankOf(card) + '</span><span class="cs">' + SYM[S.suitOf(card)] + '</span>';
    if (opts.asButton) b.type = 'button';
    if (opts.disabled) { b.disabled = true; b.classList.add('off'); }
    if (opts.delay != null) b.style.animationDelay = (opts.delay * 30) + 'ms';
    if (opts.onClick) b.onclick = opts.onClick;
    return b;
  }
  function backEl(delay) {
    var d = el('div', 'sp-back');
    if (delay != null) d.style.animationDelay = (delay * 25) + 'ms';
    return d;
  }

  /* ------------------------------ rendu ------------------------------ */
  function render() {
    var root = $('#spRoot');
    if (!root) return;
    root.innerHTML = '';
    if (!st) { root.appendChild(setupView()); return; }
    root.appendChild(scoreBar());
    root.appendChild(dealing ? dealView() : tableView());
    if (st.over) root.appendChild(overView());
    scheduleBot();
  }

  function scoreBar() {
    var head = el('div', 'sp-head solo');
    var mid = el('div', 'sp-mid', phaseText());
    head.appendChild(mid);
    var row = el('div', 'sp-solo-row');
    st.players.forEach(function (p) {
      var d = el('div', 'sp-solo' + (p.seat === st.turn ? ' active' : ''));
      d.innerHTML = '<small>' + (p.seat === HUMAN ? 'Toi' : 'O' + p.seat) + '</small><b>' + p.score + '</b><i>' + p.bags + ' sac</i>';
      row.appendChild(d);
    });
    head.appendChild(row);
    return head;
  }

  function phaseText() {
    if (!st) return '';
    if (st.over) return 'Partie terminée';
    if (st.phase === 'bid') return 'Annonces — ' + nameOf(st.turn);
    if (st.phase === 'scored') return 'Manche ' + st.round + ' terminée';
    return 'Manche ' + st.round + ' · pli ' + (13 - st.players[HUMAN].hand.length + 1) + '/13';
  }

  function dealView() {
    var wrap = el('div', 'sp-felt dealing');
    wrap.appendChild(satellite('top', 2, true));
    wrap.appendChild(satellite('left', 1, true));
    wrap.appendChild(satellite('right', 3, true));
    var c = el('div', 'sp-center');
    c.appendChild(el('div', 'sp-dealing', '🃏 Distribution…'));
    wrap.appendChild(c);
    var bottom = el('div', 'sp-bottom');
    var fan = el('div', 'sp-backs-fan');
    for (var i = 0; i < 13; i++) fan.appendChild(backEl(i));
    bottom.appendChild(el('div', 'sp-hand-label', 'Tes cartes'));
    bottom.appendChild(fan);
    wrap.appendChild(bottom);
    return wrap;
  }

  function tableView() {
    var wrap = el('div', 'sp-felt');
    wrap.appendChild(satellite('top', 2));
    wrap.appendChild(satellite('left', 1));
    wrap.appendChild(satellite('right', 3));

    var center = el('div', 'sp-center');
    if (st.trick.length) {
      var row = el('div', 'sp-trick-row');
      st.trick.forEach(function (t) {
        var c = el('div', 'sp-trick-card');
        c.appendChild(cardEl(t.card, { flat: true }));
        c.appendChild(el('span', 'sp-trick-who', nameOf(t.seat)));
        row.appendChild(c);
      });
      center.appendChild(row);
    } else {
      center.appendChild(el('div', 'sp-center-empty', st.phase === 'bid' ? 'Distribution faite' : 'À toi ou aux ordis de jouer'));
    }
    wrap.appendChild(center);

    var bottom = el('div', 'sp-bottom');
    var me = st.players[HUMAN];
    var label = 'Toi' + (me.bid != null ? ' · annonce ' + me.bid : '') + (st.phase === 'play' ? ' · ' + me.tricks + ' pli(s)' : '');
    bottom.appendChild(el('div', 'sp-hand-label', label));

    if (st.phase === 'scored') {
      var box = el('div', 'sp-scored');
      box.appendChild(el('h3', null, 'Manche ' + st.round + ' terminée'));
      st.players.forEach(function (p) {
        box.appendChild(el('p', null, nameOf(p.seat) + ' : ' + p.score + ' points (' + p.bags + ' sac)'));
      });
      var next = el('button', 'big-btn primary', 'Manche suivante ▶');
      next.type = 'button';
      next.onclick = function () { S.newRound(st); startDeal(); };
      bottom.appendChild(box);
      bottom.appendChild(next);
    } else {
      var hand = el('div', 'sp-hand');
      var legal = (st.phase === 'play' && st.turn === HUMAN) ? S.legalCards(st, HUMAN) : [];
      me.hand.forEach(function (c, i) {
        var playable = legal.indexOf(c) >= 0;
        hand.appendChild(cardEl(c, {
          asButton: st.phase === 'play' && st.turn === HUMAN,
          disabled: st.phase === 'play' && st.turn === HUMAN && !playable,
          delay: i,
          onClick: playable ? function () { S.play(st, HUMAN, c); render(); } : null
        }));
      });
      bottom.appendChild(hand);
      if (st.phase === 'bid' && st.turn === HUMAN) bottom.appendChild(bidControls());
    }
    wrap.appendChild(bottom);

    var actions = el('div', 'sp-actions');
    var quit = el('button', 'big-btn ghost', '✕ Quitter');
    quit.type = 'button';
    quit.onclick = close;
    actions.appendChild(quit);
    wrap.appendChild(actions);
    return wrap;
  }

  function satellite(pos, seat, backsOnly) {
    var s = el('div', 'sp-sat sp-' + pos);
    var p = st.players[seat];
    var head = el('div', 'sp-sat-head');
    head.innerHTML = '<b>' + nameOf(seat) + '</b>' +
      (p.bid != null ? '<small>annonce ' + p.bid + '</small>' : '<small>…</small>') +
      (st.phase !== 'bid' ? '<i>' + p.tricks + ' pli(s)</i>' : '');
    s.appendChild(head);
    var fan = el('div', 'sp-backs-fan');
    var n = backsOnly ? 13 : p.hand.length;
    for (var i = 0; i < n; i++) fan.appendChild(backEl(i));
    s.appendChild(fan);
    return s;
  }

  function bidControls() {
    var wrap = el('div', 'sp-bid');
    wrap.appendChild(el('div', 'sp-bid-who', 'Combien de plis penses-tu remporter ?'));
    var row = el('div', 'sp-bid-row');
    var sel = el('select', 'sp-bid-select');
    for (var v = 0; v <= 13; v++) {
      var o = el('option', null, v === 0 ? '0 (NIL)' : String(v));
      o.value = String(v);
      sel.appendChild(o);
    }
    sel.value = String(AI ? AI.bid(st.players[HUMAN].hand) : 3);
    var ok = el('button', 'big-btn primary', 'Annoncer');
    ok.type = 'button';
    ok.onclick = function () { S.bid(st, HUMAN, parseInt(sel.value, 10)); render(); };
    row.appendChild(sel); row.appendChild(ok);
    wrap.appendChild(row);
    return wrap;
  }

  function setupView() {
    var wrap = el('div', 'sp-setup card');
    wrap.appendChild(el('h2', null, '🃏 Pique — toi contre 3 ordinateurs'));
    wrap.appendChild(el('p', 'hint',
      'Chacun pour soi : personne ne voit les cartes des autres, et il n\'y a pas d\'équipe. ' +
      '13 cartes, pique = atout, 4 manches. Tu annonces le nombre de plis que tu penses faire, puis tu joues.'));
    var go = el('button', 'big-btn primary', '▶ Commencer');
    go.type = 'button';
    go.onclick = function () { startMatch(); };
    wrap.appendChild(go);
    var back = el('button', 'big-btn ghost', '← Retour');
    back.type = 'button';
    back.onclick = close;
    wrap.appendChild(back);
    return wrap;
  }

  function overView() {
    var box = el('div', 'sp-over card');
    box.appendChild(el('h2', null, '🏆 Partie terminée'));
    var best = -1e9, bestSeat = null, tie = false;
    st.players.forEach(function (p) {
      if (p.score > best) { best = p.score; bestSeat = p.seat; tie = false; }
      else if (p.score === best) tie = true;
    });
    if (tie) box.appendChild(el('p', null, 'Égalité entre joueurs.'));
    else box.appendChild(el('p', null, (bestSeat === HUMAN ? 'Tu gagnes' : nameOf(bestSeat) + ' gagne') + ' avec ' + best + ' points.'));
    box.appendChild(el('p', 'hint', st.players.map(function (p) { return nameOf(p.seat) + ' : ' + p.score; }).join(' · ')));
    var again = el('button', 'big-btn primary', '↻ Nouvelle partie');
    again.type = 'button';
    again.onclick = function () { startMatch(); };
    box.appendChild(again);
    var back = el('button', 'big-btn ghost', '← Accueil');
    back.type = 'button';
    back.onclick = close;
    box.appendChild(back);
    return box;
  }

  /* ---------------------------- ordinateurs ---------------------------- */
  function scheduleBot() {
    clearTimeout(botTimer);
    if (!st || st.over || dealing) return;
    if (st.turn === HUMAN) return;
    if (st.phase !== 'bid' && st.phase !== 'play') return;
    botTimer = setTimeout(botStep, st.phase === 'bid' ? 650 : 750);
  }

  function botStep() {
    botTimer = null;
    if (!st || st.over || st.turn === HUMAN) return;
    var seat = st.turn;
    if (st.phase === 'bid') {
      S.bid(st, seat, AI ? AI.bid(st.players[seat].hand) : 3);
    } else if (st.phase === 'play') {
      var card = AI ? AI.play(st, seat, S) : S.legalCards(st, seat)[0];
      if (card) S.play(st, seat, card);
    }
    render();
  }

  /* ---------------------------- cycle de vie ---------------------------- */
  function startDeal() {
    dealing = true;
    render();
    clearTimeout(dealTimer);
    dealTimer = setTimeout(function () { dealing = false; render(); }, 1000);
  }

  function startMatch() {
    st = S.createGame({ mode: 'solo' });
    S.deal(st);
    startDeal();
  }

  function open() {
    var host = document.getElementById('screen-spades');
    if (!host) return;
    document.querySelectorAll('.screen').forEach(function (s) { s.classList.add('hidden'); });
    host.classList.remove('hidden');
    st = null; dealing = false;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function close() {
    clearTimeout(dealTimer); clearTimeout(botTimer);
    dealing = false; st = null;
    var host = document.getElementById('screen-spades');
    if (host) host.classList.add('hidden');
    if (window.showScreen) window.showScreen('hero');
    else { var h = document.getElementById('screen-hero'); if (h) h.classList.remove('hidden'); }
  }

  document.addEventListener('DOMContentLoaded', function () {
    var b = document.getElementById('heroSpadesBtn');
    if (b) b.onclick = open;
  });
  if (document.readyState !== 'loading') {
    var b2 = document.getElementById('heroSpadesBtn');
    if (b2) b2.onclick = open;
  }

  window.SpadesUI = { open: open, close: close };
})();
