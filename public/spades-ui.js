/* ============================================================
   PIQUE — écran local (4 joueurs sur un seul appareil)
   ------------------------------------------------------------
   S'appuie sur public/spades.js (règles pures). Aucun réseau.
   Ne touche pas au Ludo : gère sa propre section #screen-spades.
   ============================================================ */
(function () {
  'use strict';
  if (!window.Spades) { console.warn('[PIQUE] spades.js manquant'); return; }

  var S = window.Spades;
  var SYM = { S: '♠', H: '♥', D: '♦', C: '♣' };
  var TEAM_NAME = ['Équipe A (sièges 1 et 3)', 'Équipe B (sièges 2 et 4)'];

  var st = null;         /* état du moteur */
  var gate = false;      /* main cachée ? (jeu à tour de rôle) */
  var gateSeat = 0;

  function $(sel) { return document.querySelector(sel); }
  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  function isRed(card) { var s = S.suitOf(card); return s === 'H' || s === 'D'; }

  function cardEl(card, opts) {
    var b = el('button', 'sp-card ' + (isRed(card) ? 'red' : 'black'));
    b.type = 'button';
    b.innerHTML = '<span class="cr">' + S.rankOf(card) + '</span><span class="cs">' + SYM[S.suitOf(card)] + '</span>';
    if (opts && opts.flat) b.classList.add('flat');
    if (opts && opts.disabled) { b.disabled = true; b.classList.add('off'); }
    if (opts && opts.onClick) b.onclick = opts.onClick;
    return b;
  }

  /* ------------------------------ rendu ------------------------------ */
  function render() {
    var root = $('#spRoot');
    if (!root) return;
    root.innerHTML = '';
    if (!st) { root.appendChild(setupView()); return; }

    /* bandeau scores — deux modes */
    var head = el('div', 'sp-head' + (st.mode === 'solo' ? ' solo' : ''));
    var mid = el('div', 'sp-mid');
    mid.textContent = phaseText();
    if (st.mode === 'solo') {
      var row = el('div', 'sp-solo-row');
      st.players.forEach(function (p) {
        var d = el('div', 'sp-solo' + (p.seat === st.turn ? ' active' : ''));
        d.innerHTML = '<small>J' + (p.seat + 1) + '</small><b>' + p.score + '</b><i>' + p.bags + ' sac</i>';
        row.appendChild(d);
      });
      head.appendChild(mid);
      head.appendChild(row);
    } else {
      var t0 = el('div', 'sp-team' + (S.teamOf(st.turn) === 0 ? ' active' : ''));
      t0.innerHTML = '<small>Équipe A</small><b>' + st.scores[0] + '</b><i>' + st.bags[0] + ' sac(s)</i>';
      var t1 = el('div', 'sp-team' + (S.teamOf(st.turn) === 1 ? ' active' : ''));
      t1.innerHTML = '<small>Équipe B</small><b>' + st.scores[1] + '</b><i>' + st.bags[1] + ' sac(s)</i>';
      head.appendChild(t0); head.appendChild(mid); head.appendChild(t1);
    }
    root.appendChild(head);

    if (st.over) { root.appendChild(overView()); return; }

    /* annonces : au-dessus de la table, sinon le bouton « Voir mes cartes »
       passe sous l'ecran sur mobile et le joueur annonce sans voir sa main. */
    if (st.phase === 'bid') root.appendChild(bidView());

    /* table : 4 emplacements de pli */
    var table = el('div', 'sp-table');
    for (var s = 0; s < 4; s++) {
      var slot = el('div', 'sp-slot');
      slot.appendChild(el('span', 'sp-seat', 'J' + (s + 1)));
      var played = null;
      for (var i = 0; i < st.trick.length; i++) if (st.trick[i].seat === s) played = st.trick[i].card;
      if (played) slot.appendChild(cardEl(played, { flat: true }));
      else slot.appendChild(el('span', 'sp-empty', '—'));
      table.appendChild(slot);
    }
    root.appendChild(table);

    /* annonces : affichees AVANT la table (visible sans defiler) */

    /* main du joueur courant */
    if (st.phase === 'play') root.appendChild(handView());

    /* fin de donne : scores et suite */
    if (st.phase === 'scored') {
      var box = el('div', 'sp-scored');
      box.appendChild(el('h3', null, 'Donne ' + st.round + ' terminée'));
      var last = st.roundHistory.slice(-2);
      last.forEach(function (r) {
        box.appendChild(el('p', null, 'Équipe ' + (r.team === 0 ? 'A' : 'B') + ' : ' + (r.delta >= 0 ? '+' : '') + r.delta + ' — ' + r.text));
      });
      var next = el('button', 'big-btn primary', 'Donne suivante ▶');
      next.type = 'button';
      next.onclick = function () { S.newRound(st); gate = true; gateSeat = st.turn; render(); };
      box.appendChild(next);
      root.appendChild(box);
    }

    /* actions */
    var actions = el('div', 'sp-actions');
    var quit = el('button', 'big-btn ghost', '✕ Quitter');
    quit.type = 'button';
    quit.onclick = close;
    actions.appendChild(quit);
    root.appendChild(actions);
  }

  function phaseText() {
    if (!st) return '';
    if (st.over) return 'Partie terminée';
    if (st.phase === 'bid') return 'Annonces — joueur ' + (st.turn + 1);
    if (st.phase === 'scored') return 'Donne terminée';
    return 'Donne ' + st.round + ' · pli ' + (13 - st.players[0].hand.length + 1) + '/13';
  }

  function setupView() {
    var wrap = el('div', 'sp-setup card');
    wrap.appendChild(el('h2', null, '🃏 Pique — partie locale'));
    wrap.appendChild(el('p', 'hint', '4 joueurs sur cet appareil, 13 cartes chacun, pique = atout, 4 manches. Choisis la façon de compter :'));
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

  function bidView() {
    var wrap = el('div', 'sp-bid');
    /* On annonce APRÈS avoir vu sa main : sans les cartes, l'annonce serait un pari aveugle. */
    if (gate) {
      var g = el('div', 'sp-gate');
      var see = el('button', 'big-btn primary', '👁 Voir mes cartes — joueur ' + (st.turn + 1));
      see.type = 'button';
      see.onclick = function () { gate = false; render(); };
      g.appendChild(see);
      wrap.appendChild(g);
      return wrap;
    }
    var hand = st.players[st.turn].hand;
    var rowH = el('div', 'sp-hand');
    hand.forEach(function (c) { rowH.appendChild(cardEl(c, { disabled: true })); });
    wrap.appendChild(el('div', 'sp-hand-label', 'Joueur ' + (st.turn + 1) + ' — tes 13 cartes'));
    wrap.appendChild(rowH);

    wrap.appendChild(el('div', 'sp-bid-who', 'Combien de plis penses-tu remporter ?'));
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
    ok.onclick = function () { S.bid(st, st.turn, parseInt(sel.value, 10)); gate = true; gateSeat = st.turn; render(); };
    row.appendChild(sel); row.appendChild(ok);
    wrap.appendChild(row);
    return wrap;
  }

  function handView() {
    var wrap = el('div', 'sp-hand-wrap');
    var me = st.turn;
    if (gate) {
      var g = el('div', 'sp-gate');
      var b = el('button', 'big-btn primary', '👁 Voir ma main — joueur ' + (me + 1));
      b.type = 'button';
      b.onclick = function () { gate = false; render(); };
      g.appendChild(b);
      wrap.appendChild(g);
      return wrap;
    }
    var legal = S.legalCards(st, me);
    var hand = st.players[me].hand;
    var row = el('div', 'sp-hand');
    hand.forEach(function (c) {
      var playable = legal.indexOf(c) >= 0;
      row.appendChild(cardEl(c, {
        disabled: !playable,
        onClick: playable ? function () {
          S.play(st, me, c);
          gate = true; gateSeat = st.turn;
          render();
        } : null
      }));
    });
    wrap.appendChild(el('div', 'sp-hand-label', 'Joueur ' + (me + 1) + ' — ' + legal.length + ' carte(s) jouable(s)'));
    wrap.appendChild(row);
    return wrap;
  }

  function overView() {
    var box = el('div', 'sp-over card');
    box.appendChild(el('h2', null, '🏆 Partie terminée'));
    if (st.mode === 'solo') {
      if (st.winSeat === null) box.appendChild(el('p', null, 'Égalité entre joueurs.'));
      else box.appendChild(el('p', null, 'Joueur ' + (st.winSeat + 1) + ' gagne avec ' + st.players[st.winSeat].score + ' points.'));
      var lst = el('p', 'hint', st.players.map(function (p) { return 'J' + (p.seat + 1) + ' : ' + p.score; }).join(' · '));
      box.appendChild(lst);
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
  function startMatch(mode) {
    st = S.createGame({ mode: mode || 'teams' });
    S.deal(st);
    gate = true;                /* on montre d'abord la main, puis on annonce */
    gateSeat = st.turn;
    render();
  }

  function open() {
    var host = document.getElementById('screen-spades');
    if (!host) return;
    document.querySelectorAll('.screen').forEach(function (s) { s.classList.add('hidden'); });
    host.classList.remove('hidden');
    st = null;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function close() {
    var host = document.getElementById('screen-spades');
    if (host) host.classList.add('hidden');
    st = null; gate = false; gateSeat = 0;   /* on repart de zero au prochain ouvrir */
    if (window.showScreen) window.showScreen('hero');
    else { var h = document.getElementById('screen-hero'); if (h) h.classList.remove('hidden'); }
  }

  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.getElementById('heroSpadesBtn');
    if (btn) btn.onclick = open;
  });
  /* si le DOM est déjà prêt (script en fin de page) */
  if (document.readyState !== 'loading') {
    var b2 = document.getElementById('heroSpadesBtn');
    if (b2) b2.onclick = open;
  }

  window.SpadesUI = { open: open, close: close };
})();
