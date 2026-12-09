/* ============================================================
   PIQUE — écran « table de jeu » (4 joueurs sur un appareil)
   ------------------------------------------------------------
   Disposition : le joueur dont c'est le tour est TOUJOURS en bas,
   les trois autres autour (gauche, haut, droite). On voit leurs
   cartes face cachée (nombre), jamais leur valeur.
   Aucun voile : tes cartes sont visibles dès la distribution.
   ============================================================ */
(function () {
  'use strict';
  if (!window.Spades) { console.warn('[PIQUE] spades.js manquant'); return; }

  var S = window.Spades;
  var SYM = { S: '♠', H: '♥', D: '♦', C: '♣' };

  var st = null;
  var dealing = false;
  var dealTimer = null;

  function $(sel) { return document.querySelector(sel); }
  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  function isRed(card) { var s = S.suitOf(card); return s === 'H' || s === 'D'; }

  function cardEl(card, opts) {
    opts = opts || {};
    var b = document.createElement(opts.asButton ? 'button' : 'div');
    b.className = 'sp-card ' + (isRed(card) ? 'red' : 'black') + (opts.flat ? ' flat' : '');
    b.innerHTML = '<span class="cr">' + S.rankOf(card) + '</span><span class="cs">' + SYM[S.suitOf(card)] + '</span>';
    if (opts.asButton) b.type = 'button';
    if (opts.disabled) { b.disabled = true; b.classList.add('off'); }
    if (opts.delay != null) b.style.animationDelay = (opts.delay * 35) + 'ms';
    if (opts.onClick) b.onclick = opts.onClick;
    return b;
  }
  function backEl(delay) {
    var d = el('div', 'sp-back');
    if (delay != null) d.style.animationDelay = (delay * 30) + 'ms';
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
  }

  function scoreBar() {
    var head = el('div', 'sp-head' + (st.mode === 'solo' ? ' solo' : ''));
    var mid = el('div', 'sp-mid', phaseText());
    if (st.mode === 'solo') {
      var row = el('div', 'sp-solo-row');
      st.players.forEach(function (p) {
        var d = el('div', 'sp-solo' + (p.seat === st.turn ? ' active' : ''));
        d.innerHTML = '<small>J' + (p.seat + 1) + '</small><b>' + p.score + '</b><i>' + p.bags + ' sac</i>';
        row.appendChild(d);
      });
      head.appendChild(mid); head.appendChild(row);
    } else {
      var t0 = el('div', 'sp-team' + (S.teamOf(st.turn) === 0 ? ' active' : ''));
      t0.innerHTML = '<small>Équipe A</small><b>' + st.scores[0] + '</b><i>' + st.bags[0] + ' sac(s)</i>';
      var t1 = el('div', 'sp-team' + (S.teamOf(st.turn) === 1 ? ' active' : ''));
      t1.innerHTML = '<small>Équipe B</small><b>' + st.scores[1] + '</b><i>' + st.bags[1] + ' sac(s)</i>';
      head.appendChild(t0); head.appendChild(mid); head.appendChild(t1);
    }
    return head;
  }

  function phaseText() {
    if (!st) return '';
    if (st.over) return 'Partie terminée';
    if (st.phase === 'bid') return 'Annonces — joueur ' + (st.turn + 1);
    if (st.phase === 'scored') return 'Manche ' + st.round + ' terminée';
    return 'Manche ' + st.round + ' · pli ' + (13 - st.players[st.turn].hand.length + 1) + '/13';
  }

  /* ---------------- vue « distribution » (animation) ---------------- */
  function dealView() {
    var wrap = el('div', 'sp-felt dealing');
    var center = el('div', 'sp-center');
    center.appendChild(el('div', 'sp-dealing', '🃏 Distribution…'));
    wrap.appendChild(center);
    ['top', 'left', 'right'].forEach(function (pos) {
      wrap.appendChild(satellite(pos, 0, true));
    });
    var bottom = el('div', 'sp-bottom');
    var fan = el('div', 'sp-backs-fan');
    for (var i = 0; i < 13; i++) fan.appendChild(backEl(i));
    bottom.appendChild(fan);
    wrap.appendChild(bottom);
    return wrap;
  }

  /* ---------------- vue « table » ---------------- */
  function tableView() {
    var wrap = el('div', 'sp-felt');
    var cur = st.turn;

    if (st.phase !== 'scored') {
      wrap.appendChild(satellite('top', (cur + 2) % 4));
      wrap.appendChild(satellite('left', (cur + 1) % 4));
      wrap.appendChild(satellite('right', (cur + 3) % 4));
    }

    var center = el('div', 'sp-center');
    if (st.trick.length) {
      var row = el('div', 'sp-trick-row');
      st.trick.forEach(function (t) {
        var c = el('div', 'sp-trick-card');
        c.appendChild(cardEl(t.card, { flat: true }));
        c.appendChild(el('span', 'sp-trick-who', 'J' + (t.seat + 1)));
        row.appendChild(c);
      });
      center.appendChild(row);
    } else {
      center.appendChild(el('div', 'sp-center-empty', st.phase === 'bid' ? 'Distribution faite' : 'Pli suivant…'));
    }
    wrap.appendChild(center);

    var bottom = el('div', 'sp-bottom');
    var me = st.turn;
    var label = el('div', 'sp-hand-label',
      'Joueur ' + (me + 1) + (st.players[me].bid != null ? ' · annonce ' + st.players[me].bid : ''));
    bottom.appendChild(label);

    if (st.phase === 'scored') {
      var box = el('div', 'sp-scored');
      box.appendChild(el('h3', null, 'Manche ' + st.round + ' terminée'));
      st.roundHistory.slice(-2).forEach(function (r) {
        box.appendChild(el('p', null, 'Équipe ' + (r.team === 0 ? 'A' : 'B') + ' : ' +
          (r.delta >= 0 ? '+' : '') + r.delta + ' — ' + r.text));
      });
      var next = el('button', 'big-btn primary', 'Manche suivante ▶');
      next.type = 'button';
      next.onclick = function () { S.newRound(st); startDealAnimation(); };
      box.appendChild(next);
      bottom.appendChild(box);
    } else {
      var hand = el('div', 'sp-hand');
      var legal = S.legalCards(st, me);
      st.players[me].hand.forEach(function (c, i) {
        var playable = st.phase === 'play' && legal.indexOf(c) >= 0;
        hand.appendChild(cardEl(c, {
          asButton: st.phase === 'play',
          disabled: st.phase === 'play' && !playable,
          delay: i,
          onClick: playable ? function () {
            S.play(st, me, c);
            render();
          } : null
        }));
      });
      bottom.appendChild(hand);
      if (st.phase === 'bid') bottom.appendChild(bidControls());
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
    var p = st ? st.players[seat] : { seat: seat, bid: null, tricks: 0, hand: [] };
    var head = el('div', 'sp-sat-head');
    head.innerHTML = '<b>J' + (p.seat + 1) + '</b>' +
      (p.bid != null ? '<small>annonce ' + p.bid + '</small>' : '') +
      (st && st.phase !== 'bid' ? '<i>' + p.tricks + ' pli(s)</i>' : '');
    s.appendChild(head);
    var fan = el('div', 'sp-backs-fan');
    var n = backsOnly ? 13 : p.hand.length;
    for (var i = 0; i < n; i++) fan.appendChild(backEl(i));
    s.appendChild(fan);
    return s;
  }

  function bidControls() {
    var wrap = el('div', 'sp-bid');
    wrap.appendChild(el('div', 'sp-bid-who', 'Joueur ' + (st.turn + 1) + ' — combien de plis ?'));
    var row = el('div', 'sp-bid-row');
    var sel = el('select', 'sp-bid-select');
    for (var v = 0; v <= 13; v++) {
      var o = el('option', null, v === 0 ? '0 (NIL)' : String(v));
      o.value = String(v);
      sel.appendChild(o);
    }
    sel.value = '3';
    var ok = el('button', 'big-btn primary', 'Annoncer');
    ok.type = 'button';
    ok.onclick = function () { S.bid(st, st.turn, parseInt(sel.value, 10)); render(); };
    row.appendChild(sel); row.appendChild(ok);
    wrap.appendChild(row);
    return wrap;
  }

  function setupView() {
    var wrap = el('div', 'sp-setup card');
    wrap.appendChild(el('h2', null, '🃏 Pique — partie locale'));
    wrap.appendChild(el('p', 'hint', 'Quatre joueurs, 13 cartes chacun, pique = atout, 4 manches. Choisis la façon de compter :'));
    var modes = el('div', 'sp-modes');
    var solo = el('button', 'sp-mode');
    solo.type = 'button';
    solo.innerHTML = '<b>👤 Solo</b><small>chacun pour soi<br>score individuel</small>';
    solo.onclick = function () { startMatch('solo'); };
    var team = el('button', 'sp-mode');
    team.type = 'button';
    team.innerHTML = '<b>👥 Équipes</b><small>2 contre 2<br>joueurs 1+3 contre 2+4</small>';
    team.onclick = function () { startMatch('teams'); };
    modes.appendChild(solo); modes.appendChild(team);
    wrap.appendChild(modes);
    var back = el('button', 'big-btn ghost', '← Retour');
    back.type = 'button';
    back.onclick = close;
    wrap.appendChild(back);
    return wrap;
  }

  function overView() {
    var box = el('div', 'sp-over card');
    box.appendChild(el('h2', null, '🏆 Partie terminée'));
    if (st.mode === 'solo') {
      if (st.winSeat === null) box.appendChild(el('p', null, 'Égalité entre joueurs.'));
      else box.appendChild(el('p', null, 'Joueur ' + (st.winSeat + 1) + ' gagne avec ' + st.players[st.winSeat].score + ' points.'));
      box.appendChild(el('p', 'hint', st.players.map(function (p) { return 'J' + (p.seat + 1) + ' : ' + p.score; }).join(' · ')));
    } else if (st.winTeam === null) box.appendChild(el('p', null, 'Égalité — ' + st.scores[0] + ' partout.'));
    else box.appendChild(el('p', null, (st.winTeam === 0 ? 'Équipe A' : 'Équipe B') + ' gagne — ' +
      st.scores[0] + ' contre ' + st.scores[1] + '.'));
    var again = el('button', 'big-btn primary', '↻ Nouvelle partie');
    again.type = 'button';
    again.onclick = function () { startMatch(st ? st.mode : 'teams'); };
    box.appendChild(again);
    var back = el('button', 'big-btn ghost', '← Accueil');
    back.type = 'button';
    back.onclick = close;
    box.appendChild(back);
    return box;
  }

  /* ---------------------------- cycle de vie ---------------------------- */
  function startDealAnimation() {
    dealing = true;
    render();
    clearTimeout(dealTimer);
    dealTimer = setTimeout(function () { dealing = false; render(); }, 1000);
  }

  function startMatch(mode) {
    st = S.createGame({ mode: mode || 'teams' });
    S.deal(st);
    startDealAnimation();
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
    clearTimeout(dealTimer);
    dealing = false; st = null;
    var host = document.getElementById('screen-spades');
    if (host) host.classList.add('hidden');
    if (window.showScreen) window.showScreen('hero');
    else { var h = document.getElementById('screen-hero'); if (h) h.classList.remove('hidden'); }
  }

  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.getElementById('heroSpadesBtn');
    if (btn) btn.onclick = open;
  });
  if (document.readyState !== 'loading') {
    var b2 = document.getElementById('heroSpadesBtn');
    if (b2) b2.onclick = open;
  }

  window.SpadesUI = { open: open, close: close };
})();
