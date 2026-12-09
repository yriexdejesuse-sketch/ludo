'use strict';
/* ============================================================
   Ludo — interface : 2 dés au milieu du plateau, clic sur le pion,
   mode contre l'ordinateur (2 ou 4 joueurs), sons synthétisés
   ============================================================ */

const NS = 'http://www.w3.org/2000/svg';
const APP_VERSION = 'v2026-12-09e';
const LABEL = { red: 'Rouge', green: 'Vert', yellow: 'Jaune', blue: 'Bleu' };
const EMOJI = { red: '🔴', green: '🟢', yellow: '🟡', blue: '🔵' };
const HEX = { red: '#e5484d', green: '#2eb67d', yellow: '#f5a524', blue: '#3b82f6' };
const DARK = { red: '#9e2f33', green: '#1e7a51', yellow: '#a86e10', blue: '#1f5bc4' };
const BASE_ORIGIN = { red: [0, 0], green: [9, 0], yellow: [9, 9], blue: [0, 9] };
const SLOT = [[75, 75], [165, 75], [75, 165], [165, 165]];
const MEDAL = ['', '🥇', '🥈', '🥉', '4️⃣'];

/* ---------- état ---------- */
let mode = null;                 // 'local' | 'ai' | 'online'
let setupKind = 'local';         // écran de préparation
let aiCount = 2;
let aiLevel = (()=>{ try{ return localStorage.getItem('syro_aiLevel')||'normal'; }catch(e){ return 'normal'; }})();
/* SYRO 2026-11-30 : un seul thème — Foot. Les autres packs ont été retirés. */
const THEME_PACKS={foot:{pawn:'pawn_foot',board:'board_foot',dice:'dice_foot',sound:'sound_foot'}};
function currentTheme(){ return 'foot'; }
function applyThemePack(k){ const p=THEME_PACKS[k]; if(!p) return; try{ ['pawn','board','dice','sound'].forEach(cat=>{ const id=p[cat]; const item=SyroAuth.SHOP_CATALOG.find(x=>x.id===id); if(item) SyroAuth.equipItem(id); }); if(p.board==='board_foot') footPick=pickFootClubs(); else footPick=null; try{ buildBoard(); if(G) syncPawns(); }catch(e){} }catch(e){} }
let localCount = 2;
let simCount = 2;
let onlineCount = 2;
let G = null;
let legal = { 0: [], 1: [], sum: [] };
let you = null;                  // couleur humaine (null = hot-seat / spectateur)
let aiColors = new Set();
let hotseat = false;
let seats = [];
let started = false;
let roomNames = ['', ''];
let youSeatNum = -1;
let noteStamp = 0, lastLogLen = 0, lastRev = -1;
let logNotes = {}, toastNotes = {};
let room = { code: null, token: null };
let selectedDie = null;          // 0 | 1 | null
let animating = false;
let rollAnim = false;
let queuedCommit = null;
let watchStop = null, watchSeq = 0;
let Backend = null;              // 'http' (serveur Arena) ou 'fire' (Firebase)
let autoTimer = null, autoLastRev = null, autoStall = 0; /* mode zéro clic */
let aiTimer = null;
let simPaused = false;
let overShown = false;
let setupColors = { c1: 'red', c2: 'blue' };
let localPlayers = [
  { name: 'Joueur 1', color: 'red' },
  { name: 'Joueur 2', color: 'blue' },
  { name: 'Joueur 3', color: 'green' },
  { name: 'Joueur 4', color: 'yellow' }
];
let simPlayers = [
  { name: 'Ordi 1', color: 'red' },
  { name: 'Ordi 2', color: 'blue' },
  { name: 'Ordi 3', color: 'green' },
  { name: 'Ordi 4', color: 'yellow' }
];

const $ = (s) => document.querySelector(s);
const busy = () => animating || rollAnim;

/* ============================================================
   SONS (Web Audio — synthétisés, aucun fichier externe)
   ============================================================ */
const Snd = (() => {
  let ctx = null, blockedWarned = false;
  function ac() {
    try {
      if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state !== 'running') {
        /* 'suspended' (Chrome) ou 'interrupted' (iOS) : on demande la reprise…
           elle n'aboutit que dans un geste utilisateur. */
        try { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
        if (!blockedWarned) {
          blockedWarned = true;
          setTimeout(() => {
            if (ctx && ctx.state !== 'running') {
              document.documentElement.dataset.audioBlocked = '1';
              try { toast('🔇 Son bloqué par le navigateur — appuie sur l\'écran'); } catch (e) {}
            }
          }, 500);
        }
      } else if (document.documentElement.dataset.audioBlocked) {
        delete document.documentElement.dataset.audioBlocked;
      }
      return ctx;
    } catch (e) { return null; }
  }
  function env(g, t0, a, d, peak) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
  }
  function tone(freq, dur, type, peak, delay) {
    const c = ac(); if (!c) return;
    try {
      const t0 = c.currentTime + (delay || 0);
      const o = c.createOscillator(), g = c.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t0);
      env(g, t0, 0.012, dur, peak || 0.14);
      o.connect(g); g.connect(c.destination);
      o.start(t0); o.stop(t0 + dur + 0.08);
    } catch (e) {}
  }
  function noise(dur, peak, freq, delay, type) {
    const c = ac(); if (!c) return;
    try {
      const t0 = c.currentTime + (delay || 0);
      const n = Math.max(1, Math.floor(c.sampleRate * dur));
      const buf = c.createBuffer(1, n, c.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      const src = c.createBufferSource(); src.buffer = buf;
      const f = c.createBiquadFilter();
      f.type = type || 'bandpass'; f.frequency.value = freq || 1800; f.Q.value = 1.1;
      const g = c.createGain();
      env(g, t0, 0.005, dur, peak || 0.18);
      src.connect(f); f.connect(g); g.connect(c.destination);
      src.start(t0);
    } catch (e) {}
  }
  /* Cri Tom : décodé en mémoire pour être jouable même quand la capture
     arrive sans geste du joueur (coups de l'adversaire). */
  let screamBuf = null, screamTried = false;
  function loadScream(url) {
    if (screamBuf || screamTried) return;
    screamTried = true;
    const c = ac(); if (!c) return;
    try {
      fetch(url).then(r => r.arrayBuffer()).then(b => c.decodeAudioData(b))
        .then(buf => { screamBuf = buf; })
        .catch(() => { screamTried = false; });
    } catch (e) {}
  }
  function playScream() {
    const c = ac(); if (!c || !screamBuf) return false;
    try {
      const s = c.createBufferSource(); s.buffer = screamBuf;
      const g = c.createGain(); g.gain.value = 0.9;
      s.connect(g); g.connect(c.destination); s.start(0);
      return true;
    } catch (e) { return false; }
  }
  function revive() {
    /* iOS/Safari : après un passage en arrière-plan, le contexte reste
       « interrupted » et resume() ne le débloque plus. On le jette : le
       prochain geste recréera un contexte propre, déjà débloqué. */
    try { if (ctx && ctx.close) { const old = ctx; ctx = null; const p = old.close(); if (p && p.catch) p.catch(() => {}); } }
    catch (e) { ctx = null; }
    blockedWarned = false;
  }
  return {
    unlock() { ac(); loadScream('sounds/tom-scream.mp3'); },
    state() { return ctx ? ctx.state : 'none'; },
    revive,
    scream() { return playScream(); },
    roll() { for (let i = 0; i < 9; i++) noise(0.07, 0.15, 1400 + Math.random() * 1600, i * 0.08); },
    settle() { noise(0.07, 0.24, 950, 0); noise(0.08, 0.2, 700, 0.13); },
    step() { tone(680 + Math.random() * 280, 0.055, 'triangle', 0.09); },
    capture() {
      tone(330, 0.26, 'sawtooth', 0.16);
      tone(130, 0.34, 'square', 0.13, 0.05);
      noise(0.16, 0.18, 600, 0.02, 'lowpass');
    },
    home() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.15, 'sine', 0.13, i * 0.09)); },
    finish() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.2, 'triangle', 0.14, i * 0.1)); },
    win() {
      [392, 523, 659, 784].forEach((f, i) => tone(f, 0.25, 'triangle', 0.14, i * 0.12));
      [659, 784, 1047].forEach((f, i) => tone(f, 0.45, 'sine', 0.14, 0.6 + i * 0.13));
    },
    click() { tone(1150, 0.05, 'square', 0.05); },
    shopBuy(){ [880,1100,1320].forEach((f,i)=>tone(f,0.18,'sine',0.15,i*0.07)); },
    coin(){ tone(1200,0.12,'triangle',0.18); tone(1800,0.12,'sine',0.12,0.08); }
  };
})();
// mute wrapper + haptics + confetti
(function(){
  const _orig = Snd;
  const isMuted = ()=> document.documentElement.dataset.sound==='off';
  ['roll','settle','step','capture','home','finish','win','click','shopBuy','coin'].forEach(k=>{
    const fn=_orig[k]; _orig[k]=function(){ if(isMuted()) return; return fn.apply(this, arguments); };
  });
})();
let tomAudio=null;
function playTomScream(){
  if(document.documentElement.dataset.sound==='off') return;
  /* Le cri Tom & Jerry est LE son de capture, quel que soit le thème équipé.
     Ordre de secours : buffer WebAudio → élément <audio> → son synthétisé.
     (Une version précédente ne le jouait que pour les packs « Pop »/« Tom ». ) */
  if (Snd.scream && Snd.scream()) return;
  try{
    if(!tomAudio){ tomAudio=new Audio('sounds/tom-scream.mp3'); tomAudio.volume=0.85; tomAudio.preload='auto'; }
    tomAudio.currentTime=0;
    const pr = tomAudio.play();
    if (pr && pr.catch) pr.catch(()=>{ /* autoplay bloqué : le buffer prendra le relais */ });
    return;
  }catch(e){}
  Snd.capture();
}
function haptic(ms){ try{ if(navigator.vibrate) navigator.vibrate(ms||20); }catch(e){} }
function confettiBurst(){
  const c=document.getElementById('confetti'); if(!c) return;
  c.classList.remove('hidden'); c.width=innerWidth; c.height=innerHeight;
  const ctx=c.getContext('2d'); const parts=[...Array(120)].map(()=>({x:Math.random()*c.width, y:-10, vx:(Math.random()-0.5)*8, vy:Math.random()*6+4, r:Math.random()*6+3, col:`hsl(${35+Math.random()*25},100%,55%)`, rot:Math.random()*360, vr:(Math.random()-0.5)*12}));
  let t=0; (function loop(){
    t++; ctx.clearRect(0,0,c.width,c.height);
    parts.forEach(p=>{ p.x+=p.vx; p.y+=p.vy; p.vy+=0.18; p.rot+=p.vr; ctx.save(); ctx.translate(p.x,p.y); ctx.rotate(p.rot*Math.PI/180); ctx.fillStyle=p.col; ctx.fillRect(-p.r,-p.r,p.r*2,p.r*2); ctx.restore(); });
    if(t<160) requestAnimationFrame(loop); else { ctx.clearRect(0,0,c.width,c.height); c.classList.add('hidden'); }
  })();
}
function captureShake(){ const b=document.getElementById('board'); if(!b) return; b.classList.remove('capture-shake'); void b.offsetWidth; b.classList.add('capture-shake'); b.addEventListener('animationend',()=>b.classList.remove('capture-shake'),{once:true}); }
function updateOnlineBar(online, pingMs){
  const bar=document.getElementById('onlineBar'); if(!bar) return;
  if(mode!=='online'){ bar.classList.add('hidden'); return; }
  bar.classList.remove('hidden');
  bar.classList.toggle('offline', !online);
  const txt=document.getElementById('onlineBarText');
  const ping=document.getElementById('onlinePing');
  if(txt) txt.textContent = online ? '● En ligne — temps réel' : '○ Reconnexion…';
  if(ping) ping.textContent = online && pingMs ? ` ${pingMs}ms` : '';
}
let _lastPing=0;
function trackPing(start){ _lastPing = Date.now()-start; updateOnlineBar(true, _lastPing); }

/* ============================================================
   PLATEAU (SVG statique)
   ============================================================ */
function add(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  (parent || $('#board')).appendChild(e);
  return e;
}
function starPath(cx, cy, r) {
  let p = '';
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5;
    const rr = i % 2 ? r * 0.45 : r;
    p += (i ? 'L' : 'M') + (cx + rr * Math.cos(a)).toFixed(1) + ',' + (cy + rr * Math.sin(a)).toFixed(1);
  }
  return p + 'Z';
}
function arrowPath(cx, cy, dir) {
  const s = 7.5;
  if (dir === 'E') return `M${cx - 5},${cy - s} L${cx + s},${cy} L${cx - 5},${cy + s} Z`;
  if (dir === 'W') return `M${cx + 5},${cy - s} L${cx - s},${cy} L${cx + 5},${cy + s} Z`;
  if (dir === 'S') return `M${cx - s},${cy - 5} L${cx},${cy + s} L${cx + s},${cy - 5} Z`;
  return `M${cx - s},${cy + 5} L${cx},${cy - s} L${cx + s},${cy + 5} Z`;
}
const START_DIR = { red: 'E', green: 'S', yellow: 'W', blue: 'N' };

const FOOT_CLUBS=[
  {name:'CHELSEA',    code:'chelsea',    bg:'#034694'},
  {name:'LIVERPOOL',  code:'liverpool',  bg:'#C8102E'},
  {name:'ARSENAL',    code:'arsenal',    bg:'#EF0107'},
  {name:'MAN UTD',    code:'manutd',     bg:'#DA020E'},
  {name:'MAN CITY',   code:'mancity',    bg:'#6CABDD'},
  {name:'TOTTENHAM',  code:'tottenham',  bg:'#132257'},
  {name:'BARCELONA',  code:'barcelona',  bg:'#A50044'},
  {name:'REAL MADRID',code:'realmadrid', bg:'#00529F'},
  {name:'PSG',        code:'psg',        bg:'#004170'},
  {name:'BAYERN',     code:'bayern',     bg:'#DC052D'},
  {name:'JUVENTUS',   code:'juventus',   bg:'#1a1a1a'},
  {name:'AC MILAN',   code:'acmilan',    bg:'#FB090B'},
  {name:'INTER',      code:'inter',      bg:'#0B1F5C'},
  {name:'DORTMUND',   code:'dortmund',   bg:'#FDE100'},
  {name:'ATLÉTICO',   code:'atletico',   bg:'#CB3524'},
  {name:'AJAX',       code:'ajax',       bg:'#D2122E'},
];
let myClub = 'random';   // 'random' ou code du club choisi
let footPick=null;
function pickFootClubs(){
  const pool=[...FOOT_CLUBS];
  let me=null;
  if(myClub && myClub!=='random'){ me=FOOT_CLUBS.find(c=>c.code===myClub)||null; }
  const rest=pool.filter(c=>!me || c.code!==me.code).sort(()=>Math.random()-0.5);
  const mine = me || rest.shift();
  const others = rest.slice(0,3);
  const mixed=[...others].sort(()=>Math.random()-0.5);
  return {red:mine, green:mixed[0], yellow:mixed[1], blue:mixed[2]};
}
function buildBoard() {
  const svg = $('#board');
  svg.innerHTML = '';
  const isFoot = (()=>{ try{ return (SyroAuth.getEq().board==='board_foot') }catch(e){ return document.documentElement.dataset.boardSkin==='board_foot' } })();
  if(isFoot && !footPick) footPick=pickFootClubs();
  if(!isFoot) footPick=null;
  add('rect', { x: 0, y: 0, width: 600, height: 600, fill: isFoot ? '#1c7a43' : '#f4f1ea', rx: 12 });
  if(isFoot){
    /* bandes de tonte du terrain */
    for(let i=0;i<10;i++){
      add('rect', { x: i*60, y: 0, width: 60, height: 600, fill: i%2 ? '#1f8a4b' : '#1c7a43', opacity: .55 });
    }
    add('rect', { x: 12, y: 12, width: 576, height: 576, fill: 'none', stroke: 'rgba(255,255,255,.55)', 'stroke-width': 3, rx: 8 });
    add('circle', { cx: 300, cy: 300, r: 70, fill: 'none', stroke: 'rgba(255,255,255,.45)', 'stroke-width': 3 });
    add('path', { d: 'M300,12 L300,230', stroke: 'rgba(255,255,255,.45)', 'stroke-width': 3 });
    add('path', { d: 'M300,370 L300,588', stroke: 'rgba(255,255,255,.45)', 'stroke-width': 3 });
  }

  for (const c of Object.keys(BASE_ORIGIN)) {
    const [ox, oy] = BASE_ORIGIN[c];
    const X = ox * 40, Y = oy * 40;
    add('rect', { x: X, y: Y, width: 240, height: 240, fill: HEX[c], rx: 10, stroke: DARK[c], 'stroke-width': 3 });
    if(isFoot && footPick && footPick[c]){
      const club=footPick[c];
      add('rect', { x: X + 34, y: Y + 34, width: 172, height: 172, fill: '#fdfcf7', rx: 12, stroke: DARK[c], 'stroke-width': 2 });
      const img = document.createElementNS(NS, 'image');
      img.setAttribute('href', 'img/crests/' + club.code + '.webp');
      img.setAttributeNS('http://www.w3.org/1999/xlink', 'href', 'img/crests/' + club.code + '.webp');
      img.setAttribute('x', X + 46); img.setAttribute('y', Y + 44);
      img.setAttribute('width', 148); img.setAttribute('height', 148);
      img.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      img.setAttribute('class', 'club-crest');
      svg.appendChild(img);
    } else {
      add('rect', { x: X + 26, y: Y + 26, width: 188, height: 188, fill: '#fffdf7', rx: 12, stroke: DARK[c], 'stroke-width': 2 });
      SLOT.forEach(([sx, sy]) =>
        add('circle', { cx: X + sx, cy: Y + sy, r: 21, fill: HEX[c], stroke: DARK[c], 'stroke-width': 2, opacity: .9 }));
    }
  }

  Ludo.RING.forEach((cell, i) => {
    const [x, y] = cell;
    let fill = '#fffdf7', stroke = '#3f3f46';
    const owner = Object.keys(Ludo.INFO).find(c =>
      Ludo.INFO[c].start === i || Ludo.INFO[c].mouth === i);
    if (owner) { fill = HEX[owner]; stroke = DARK[owner]; }
    add('rect', { x: x * 40, y: y * 40, width: 40, height: 40, fill, stroke, 'stroke-width': 1.6 });
  });

  Object.keys(Ludo.INFO).forEach(c => {
    const I = Ludo.INFO[c];
    [I.start, I.mouth].forEach(idx => {
      const [x, y] = Ludo.RING[idx];
      add('path', {
        d: arrowPath(x * 40 + 20, y * 40 + 20, START_DIR[c]),
        fill: '#ffffff', stroke: DARK[c], 'stroke-width': 1.2
      });
    });
    const si = (I.start + 8) % 52;
    const [sx, sy] = Ludo.RING[si];
    add('path', { d: starPath(sx * 40 + 20, sy * 40 + 20, 13), fill: '#fbbf24', stroke: '#b45309', 'stroke-width': 1.5 });
  });

  Object.keys(Ludo.INFO).forEach(c => {
    Ludo.INFO[c].home.slice(0, 5).forEach(([x, y]) => {
      add('rect', { x: x * 40, y: y * 40, width: 40, height: 40, fill: HEX[c], stroke: DARK[c], 'stroke-width': 1.6 });
      add('path', {
        d: arrowPath(x * 40 + 20, y * 40 + 20, START_DIR[c]),
        fill: 'rgba(255,255,255,.55)', stroke: 'none'
      });
    });
  });

  add('rect', { x: 240, y: 240, width: 120, height: 120, fill: '#fffdf7', stroke: '#3f3f46', 'stroke-width': 2 });
  add('path', { d: 'M240,240 L240,360 L300,300 Z', fill: HEX.red, stroke: DARK.red, 'stroke-width': 1.5 });
  add('path', { d: 'M240,240 L360,240 L300,300 Z', fill: HEX.green, stroke: DARK.green, 'stroke-width': 1.5 });
  add('path', { d: 'M360,240 L360,360 L300,300 Z', fill: HEX.yellow, stroke: DARK.yellow, 'stroke-width': 1.5 });
  add('path', { d: 'M240,360 L360,360 L300,300 Z', fill: HEX.blue, stroke: DARK.blue, 'stroke-width': 1.5 });

  [[240, 240], [360, 240], [360, 360], [240, 360]].forEach(([px, py]) => {
    add('path', {
      d: `M${px - 10},${py} L${px},${py - 10} L${px + 10},${py} L${px},${py + 10} Z`,
      fill: '#fffdf7', stroke: '#3f3f46', 'stroke-width': 1.6
    });
  });

  add('g', { id: 'pawns' });
  add('g', { id: 'hl' });
}

/* ============================================================
   PIONS
   ============================================================ */
function pawnEl(color, idx) {
  const id = 'pawn-' + color + '-' + idx;
  let e = document.getElementById(id);
  if (!e) {
    e = document.createElementNS(NS, 'g');
    e.id = id;
    e.setAttribute('class', 'pawn');
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('r', 13); c.setAttribute('fill', HEX[color]);
    c.setAttribute('stroke', DARK[color]); c.setAttribute('stroke-width', 2.5);
    // anneau intérieur : effet « pion de ludo » qui garde la couleur de l'équipe
    const ring = document.createElementNS(NS, 'circle');
    ring.setAttribute('r', 8.5); ring.setAttribute('fill', 'none');
    ring.setAttribute('stroke', '#ffffff'); ring.setAttribute('stroke-opacity', .55);
    ring.setAttribute('stroke-width', 1.6);
    const h = document.createElementNS(NS, 'circle');
    h.setAttribute('r', 4.5); h.setAttribute('cx', -4); h.setAttribute('cy', -4.5);
    h.setAttribute('fill', '#fff'); h.setAttribute('opacity', .7);
    e.setAttribute('tabindex', '0');
    e.setAttribute('role', 'button');
    e.setAttribute('aria-label', 'Pion ' + LABEL[color] + ' ' + (idx + 1) + ' — appuyer pour jouer');
    e.appendChild(c); e.appendChild(ring); e.appendChild(h);
    $('#pawns').appendChild(e);
    e.addEventListener('click', (ev) => { ev.stopPropagation(); onPawnClick(color, idx); });
    e.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
        ev.preventDefault(); ev.stopPropagation();
        onPawnClick(color, idx);
      }
    });
  }
  return e;
}
function cellCenter(color, pos) {
  const cell = Ludo.visualCell(color, pos);
  return [cell[0] * 40 + 20, cell[1] * 40 + 20];
}
function baseSlot(color, idx) {
  const [ox, oy] = BASE_ORIGIN[color];
  return [ox * 40 + SLOT[idx][0], oy * 40 + SLOT[idx][1]];
}
function stackOffsets(n) {
  if (n <= 1) return [[0, 0]];
  if (n === 2) return [[-8, 0], [8, 0]];
  if (n === 3) return [[-9, 4], [0, -7], [9, 4]];
  /* Jusqu'à 8 pions sur une case (4 par couleur : les pions d'une même
     couleur s'empilent librement, y compris sur une case protégée).
     On les répartit sur un cercle : plus de `undefined` au-delà de 4. */
  const out = [];
  const r = n >= 7 ? 12 : n >= 5 ? 11 : 9;
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 * i) / n - Math.PI / 2;
    out.push([Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r)]);
  }
  return out;
}
function playableClient() {
  if (!G || G.phase !== 'move') return [];
  return [0, 1].filter(i => !G.dieUsed[i] && G.dice[i] != null && (legal[i] || []).length > 0);
}
function syncSelection() {
  if (!G || G.phase !== 'move' || !canAct()) { selectedDie = null; return; }
  const p = playableClient();
  if (selectedDie != null && p.includes(selectedDie)) return;
  /* choix évident : un seul dé jouable — ou deux dés identiques */
  if (p.length === 1) { selectedDie = p[0]; return; }
  if (p.length > 1 && G.dice[0] === G.dice[1]) { selectedDie = p[0]; return; }
  selectedDie = null;
}
function syncPawns() {
  if (!G) return;
  document.querySelectorAll('#pawns .pawn').forEach(el => { el.style.display = 'none'; });

  const cur = Ludo.currentColor(G);
  const movable = new Set();
  if (G.phase === 'move' && canAct()) {
    const dies = selectedDie != null ? [selectedDie] : playableClient();
    dies.forEach(i => (legal[i] || []).forEach(m => movable.add(m.pawn)));
    (legal.sum || []).forEach(m => movable.add(m.pawn)); /* somme des 2 dés */
  }

  const groups = {};
  G.players.forEach(p => {
    p.pawns.forEach((pos, i) => {
      if (pos >= 0 || pos === -2 || Ludo.isIntruderPos(pos)) {
        const cell = Ludo.visualCell(p.color, pos);
        const key = cell[0] + ',' + cell[1];
        (groups[key] = groups[key] || []).push({ color: p.color, idx: i });
      }
    });
  });

  G.players.forEach(p => {
    p.pawns.forEach((pos, i) => {
      const el = pawnEl(p.color, i);
      el.style.display = '';
      let pt;
      if (pos < 0 && pos !== -2 && !Ludo.isIntruderPos(pos)) pt = baseSlot(p.color, i);
      else {
        const cell = Ludo.visualCell(p.color, pos);
        const key = cell[0] + ',' + cell[1];
        const grp = groups[key];
        const off = stackOffsets(grp.length)[grp.findIndex(g => g.color === p.color && g.idx === i)] || [0, 0];
        pt = [cell[0] * 40 + 20 + off[0], cell[1] * 40 + 20 + off[1]];
      }
      el.style.transition = '';
      el.style.transform = `translate(${pt[0]}px,${pt[1]}px)`;
      el.classList.toggle('movable', pos !== 56 && p.color === cur && movable.has(i));
      el.classList.toggle('done', pos === 56);
      // danger : pion exposé à 1..6 cases d'un adversaire (pas sur SAFE)
      let threatened=false;
      if(pos!==56 && pos!==-1){
        let onRing=false; let myRing=-1;
        if(pos===-2){ onRing=true; myRing=Ludo.ringIdxOf(p.color, pos); }
        else if(Ludo.isIntruderPos(pos)){ onRing=false; }
        else if(pos>=0 && pos<=50){ onRing=true; myRing=Ludo.ringIdxOf(p.color,pos); if(myRing!==-1 && Ludo.SAFE[myRing]) onRing=false; }
        if(onRing){
          for(const op of G.players){ if(op.color===p.color) continue; for(const opPos of op.pawns){ if((opPos<0 && opPos!==-2) || opPos>50 || opPos===56) continue; if(Ludo.isIntruderPos(opPos)) continue; const opRing=Ludo.ringIdxOf(op.color,opPos); if(opRing===-1) continue; const f=(myRing - opRing + 52)%52; const b=(opRing - myRing + 52)%52; if((f>=1&&f<=6)||(b>=1&&b<=6)){ threatened=true; break; } } if(threatened) break; }
        }
      }
      el.classList.toggle('threatened', threatened);
    });
  });
}
// --- CHRONO 15s + DANGER ---
let turnTimer=null, turnDeadline=0;
const TURN_SECONDS = 30;          /* temps de réflexion par tour (avant : 15 s) */
const TURN_WARN_AT = 10;          /* passage en rouge */
function clearChrono(){ if(turnTimer){ clearInterval(turnTimer); turnTimer=null; } const el=document.getElementById('turnTimer'); if(el) el.classList.add('hidden'); }
function forceNextTurn(){
  if(!G) return;
  const old=JSON.parse(JSON.stringify(G));
  G.dieUsed=[true,true]; G.dice=[null,null]; G.phase='roll';
  let n=G.players.length, guard=0;
  do{ G.turn=(G.turn+1)%n; guard++; } while(G.players[G.turn].pawns.every(x=>x===56) && guard<n*2);
  G.sixStreak=0; G.pawnDir={}; G.rev=(G.rev||0)+1;
  commitState(G,null,true,old);
}
function updateChrono(){
  const el=document.getElementById('turnTimer'); if(!el||!turnDeadline) return;
  const left=Math.ceil((turnDeadline - Date.now())/1000);
  if(left<=0){ el.textContent='⏰ Temps écoulé !'; el.classList.add('warn'); clearInterval(turnTimer); turnTimer=null; toast('⏰ Temps écoulé — le jeu joue le meilleur coup');
    setTimeout(()=>{
      if(!G||G.over||!canAct()||isAiTurn()) return;
      if(G.phase==='roll'){ doRoll(); return; }
      if(G.phase!=='move') return;
      /* On ne joue plus un coup AU HASARD : on rejoue le meilleur coup selon
         l'heuristique de l'IA (bien meilleur qu'un tirage aléatoire). */
      const best = pickAiMove();
      if(best) executeMove(best.die, best.m, true);
      else forceNextTurn();
    }, 500);
    return;
  }
  el.textContent=`⏳ ${left}s`;
  el.classList.toggle('warn', left<=TURN_WARN_AT);
}
function startChrono(){
  clearChrono();
  if(!G||G.over||!started) return;
  // chrono uniquement en ligne (local/AI exempt — pas de stress entre amis)
  if(mode!=='online') return;
  if(!canAct()||isAiTurn()) return;
  turnDeadline=Date.now()+TURN_SECONDS*1000;
  const el=document.getElementById('turnTimer'); if(!el) return;
  el.classList.remove('hidden'); el.classList.remove('warn');
  updateChrono();
  turnTimer=setInterval(updateChrono, 1000);
}

/* ---------- animations de déplacement ---------- */
function waypoints(t) {
  if (t.to === -1) return { pts: [baseSlot(t.color, t.idx)], kind: 'tween' };
  if (t.to === -2 || t.from === -2 ||
      Ludo.isIntruderPos(t.to) || Ludo.isIntruderPos(t.from)) {
    return { pts: [cellCenter(t.color, t.to)], kind: 'tween' };
  }
  if (t.from === -1) return { pts: [cellCenter(t.color, t.to)], kind: 'tween' };
  const delta = t.to - t.from;
  if (Math.abs(delta) > 14) return { pts: [cellCenter(t.color, t.to)], kind: 'tween' };
  const dir = delta > 0 ? 1 : -1;
  const pts = [];
  for (let k = 1; k <= Math.abs(delta); k++) pts.push(cellCenter(t.color, t.from + dir * k));
  return { pts, kind: 'hop' };
}
function runTransition(t, done) {
  const el = pawnEl(t.color, t.idx);
  const { pts, kind } = waypoints(t);
  if (!pts.length) { done(); return; }
  let i = 0;
  const step = () => {
    if (i >= pts.length) { el.style.transition = ''; done(); return; }
    const p = pts[i++];
    el.style.transition = kind === 'hop' ? 'transform 95ms linear' : 'transform 300ms cubic-bezier(.4,0,.2,1)';
    el.style.transform = `translate(${p[0]}px,${p[1]}px)`;
    if (kind === 'hop') Snd.step();
    setTimeout(step, kind === 'hop' ? 100 : 315);
  };
  step();
}
// --- ZOLEM LENT + ROTATION : glisse attaquant + mangé qui tournoie ---
function runFluidCapture(attackers, captured, onDone){
  // attaquants : glisse lent fluide + bump à l'impact
  attackers.forEach(t=>{
    const el = pawnEl(t.color, t.idx);
    const toPt = (t.to===-1? baseSlot(t.color,t.idx) : t.from===-1? cellCenter(t.color,t.to) : cellCenter(t.color,t.to));
    el.style.transition = 'transform 620ms cubic-bezier(0.22,1,0.36,1)';
    el.style.transform = `translate(${toPt[0]}px,${toPt[1]}px)`;
    setTimeout(()=>{ el.style.transition='transform 180ms cubic-bezier(0.34,1.56,0.64,1)'; el.style.transform=`translate(${toPt[0]}px,${toPt[1]}px) scale(1.1)`; setTimeout(()=>{ el.style.transform=`translate(${toPt[0]}px,${toPt[1]}px) scale(1)`; el.style.transition=''; },190); }, 480);
  });
  // impact son + shake au 2/3 du glisse
  setTimeout(()=>{ if(captured.length){ haptic(40); } }, 420);
  // mangés : s'écrasent puis s'envolent en rotation lente
  setTimeout(()=>{
    if(!captured.length){ onDone(); return; }
    let left=captured.length;
    captured.forEach(t=>{
      const el = pawnEl(t.color, t.idx);
      const base = baseSlot(t.color, t.idx);
      // 1) hit : écrase + rotation légère
      el.style.transition = 'transform 220ms cubic-bezier(0.4,0,0.2,1), opacity 220ms ease';
      const cur = el.style.transform || '';
      el.style.transform = cur.replace(/scale\([^)]+\)/g,'').replace(/rotate\([^)]+\)/g,'').trim() + ' scale(0.6) rotate(-18deg)';
      el.style.opacity = '0.6';
      el.style.filter = 'brightness(1.25)';
      setTimeout(()=>{
        // 2) envol lent avec rotation 720° vers la base
        el.style.transition = 'transform 780ms cubic-bezier(0.33,0,0.2,1), opacity 500ms ease, filter 400ms ease';
        el.style.transform = `translate(${base[0]}px,${base[1]}px) scale(1) rotate(720deg)`;
        el.style.opacity = '1';
        el.style.filter = '';
        setTimeout(()=>{ el.style.transition=''; el.style.transform=`translate(${base[0]}px,${base[1]}px)`; if(--left<=0) onDone(); }, 800);
      }, 220);
    });
  }, 360);
}
function animateDiff(oldS, newS, after) {
  const ops = [];
  newS.players.forEach(p => {
    const o = oldS.players.find(q => q.color === p.color);
    if (!o) return;
    p.pawns.forEach((np, i) => {
      const op = o.pawns[i];
      if (np !== op) ops.push({ color: p.color, idx: i, from: op, to: np });
    });
  });
  if (!ops.length) { syncPawns(); after && after(); return; }
  animating = true;
  const attackers = ops.filter(t=> t.to!==-1);
  const captured = ops.filter(t=> t.to===-1);
  // cas ZOLEM (manger) → anim fluide chevauchée, sinon anim normale séquentielle
  if(captured.length && attackers.length){
    runFluidCapture(attackers, captured, ()=>{
      // arrivée maison éventuelle
      attackers.forEach(t=>{ if(t.to===56){ Snd.home(); haptic(25); const el=pawnEl(t.color,t.idx); el.classList.add('home-bounce'); setTimeout(()=>el.classList.remove('home-bounce'),700); } });
      animating=false; syncPawns(); applySkinsToBoard();
      const q=queuedCommit; queuedCommit=null; if(q) q(); else after&&after();
    });
    return;
  }
  // pas de capture : anim classique
  let active = 0;
  const runBatch=(batch, cb)=>{
    if(!batch.length) return cb();
    let active=batch.length;
    batch.forEach(t=>{
      runTransition(t, ()=>{
        if(t.to===56){ Snd.home(); haptic(25); const el=pawnEl(t.color,t.idx); el.classList.add('home-bounce'); setTimeout(()=>el.classList.remove('home-bounce'),700); }
        if(--active<=0) cb();
      });
    });
  };
  runBatch(attackers.length? attackers : captured, ()=>{
    animating=false; syncPawns(); applySkinsToBoard();
    const q=queuedCommit; queuedCommit=null; if(q) q(); else after&&after();
  });
}

/* ============================================================
   DÉS AU MILIEU DU PLATEAU
   ============================================================ */
function setFace(el, n) {
  el.innerHTML = '';
  el.classList.remove('empty');
  const layouts = {
    1: [[1, 1]],
    2: [[0, 0], [2, 2]],
    3: [[0, 0], [1, 1], [2, 2]],
    4: [[0, 0], [2, 0], [0, 2], [2, 2]],
    5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]],
    6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]]
  };
  (layouts[n] || []).forEach(([x, y]) => {
    const p = document.createElement('div');
    p.className = 'pipd';
    p.style.gridRow = y + 1; p.style.gridColumn = x + 1;
    el.appendChild(p);
  });
}
function applyDiceSkins(){
  let skin='dice_foot';
  try{ if(window.SyroAuth && SyroAuth.getEq) skin=SyroAuth.getEq().dice || skin; else { const eq=JSON.parse(localStorage.getItem('syro_eq')||'{}'); skin=eq.dice||skin; } }catch(e){}
  document.documentElement.dataset.diceSkin = skin||'dice_foot';
  [$('#die0'),$('#die1')].forEach(el=>{ if(!el) return; el.classList.remove('skin-crystal','skin-gold','skin-foot','skin-music','skin-afro','skin-gaming','skin-anime','skin-classic'); el.classList.add('skin-'+skin.replace('dice_','')); });
}
function renderDice() {
  if (rollAnim) return;
  const els = [$('#die0'), $('#die1')];
  els.forEach((el, i) => {
    el.className = 'board-die';
    // ré-appliquer skin après reset (sinon écrasé)
    try{ const sk=(window.SyroAuth&&SyroAuth.getEq()?SyroAuth.getEq().dice:'dice_foot').replace('dice_',''); el.classList.add('skin-'+sk); }catch(e){}
    const v = G ? G.dice[i] : null;
    if (v == null) { el.classList.add('empty'); el.innerHTML = ''; return; }
    setFace(el, v);
    if (!G || G.over || G.phase === 'roll') return;
    if (G.phase === 'move') {
      if (G.dieUsed[i]) el.classList.add('used');
      else if (selectedDie === i) el.classList.add('sel');
      else if ((legal[i] || []).length) el.classList.add('usable');
      else el.classList.add('used');
    }
  });
}
function renderHint() {
  const h = $('#diceHint');
  if (!G || G.over || !started || rollAnim) { h.classList.add('hide'); return; }
  /* L'indice ne sert qu'au tout début (premier lancer) : ensuite le bandeau
     de tour suffit, et on gagne une ligne d'espace sur mobile. */
  if (G.rev > 1) { h.classList.add('hide'); return; }
  h.classList.remove('hide');
  const cur = Ludo.currentColor(G);
  const mine = canAct();
  if (!mine) {
    h.textContent = (mode === 'local')
      ? `Au tour de ${EMOJI[cur]} ${LABEL[cur]}`
      : `${LABEL[cur]} joue…`;
    return;
  }
  if (G.phase === 'roll') h.textContent = '👆 Clique sur les dés pour lancer';
  else h.textContent = selectedDie != null ? '👆 Choisis un pion' : '👆 Choisis un dé';
}
let rollTimer = null, rollCycler = null;
function startRollAnimation() {
  rollAnim = true;
  Snd.roll();
  const d0 = $('#die0'), d1 = $('#die1');
  [d0, d1].forEach(d => {
    d.className = 'board-die rolling';
    setFace(d, 1 + Math.floor(Math.random() * 6));
  });
  $('#diceHint').classList.add('hide');
  clearInterval(rollCycler);
  rollCycler = setInterval(() => {
    setFace(d0, 1 + Math.floor(Math.random() * 6));
    setFace(d1, 1 + Math.floor(Math.random() * 6));
  }, 75);
  clearTimeout(rollTimer);
  rollTimer = setTimeout(() => {
    clearInterval(rollCycler); rollCycler = null;
    rollAnim = false;
    Snd.settle();
    renderDice(); renderPanel(); scheduleAi();
    /* à chaque lancer : le jeu calcule et PROPOSE tout recul/somme possible */
    if (G && G.phase === 'move' && started && canAct()) {
      const hasBwd = (legal.sum || []).some(m => m.capture) ||
        (legal[0] || []).some(m => m.type === 'bwd') ||
        (legal[1] || []).some(m => m.type === 'bwd');
      const hasSum = (legal.sum || []).length > 0;
      const hasEntry = (legal[0] || []).some(m => m.type === 'entree') ||
        (legal[1] || []).some(m => m.type === 'entree');
      if (hasBwd) toast('♻️ Manger en arrière possible — clique sur le pion concerné !');
      else if (hasSum) toast('♻️ Somme des 2 dés utilisable — clique sur un pion !');
      else if (hasEntry) toast('🚪 Entrée dans le couloir adverse possible — clique sur le pion !');
    }
    maybeAutoSinglePawn(); /* zéro clic si un seul pion en jeu */
  }, 950);
}
function onDieClick(i) {
  Snd.unlock();
  clearAuto();
  if (!G || busy()) return;
  if (G.phase === 'roll') { if (canAct()) doRoll(); return; }
  if (G.phase !== 'move' || !canAct()) return;
  if (G.dieUsed[i]) return;
  if (!(legal[i] || []).length) {
    if ((legal.sum || []).length && !playableClient().length)
      toast('♻️ Utilise la somme : clique directement sur le pion à manger en arrière.');
    else toast('Ce dé n\'a aucun coup possible.');
    return;
  }
  selectedDie = i;
  Snd.click();
  hideMini();
  renderPanel();
}

/* ============================================================
   MINI-CHOIX PRÈS DU PION (avancer / reculer-manger)
   ============================================================ */
function hideMini() {
  $('#miniChoice').classList.add('hidden');
  $('#hl').innerHTML = '';
}
function addMarker(color, m) {
  const cell = Ludo.visualCell(color, m.to);
  const r = document.createElementNS(NS, 'rect');
  r.setAttribute('x', cell[0] * 40 + 3);
  r.setAttribute('y', cell[1] * 40 + 3);
  r.setAttribute('width', 34); r.setAttribute('height', 34);
  r.setAttribute('rx', 7);
  r.setAttribute('class', 'hl ' + (m.type === 'bwd' || m.type === 'entree' ? 'bwd' : 'fwd'));
  $('#hl').appendChild(r);
}
function showMiniChoice(die, opts) {
  /* opts : [{ m, die }] — die = 0 | 1 | 'sum' (somme des deux dés) */
  const color = Ludo.currentColor(G);
  const pawnPos = G.players[G.turn].pawns[opts[0].m.pawn];
  const cell = Ludo.visualCell(color, pawnPos);
  const [mx, my] = rotBoardPoint(cell[0] * 40 + 20, cell[1] * 40 + 20);
  const el = $('#miniChoice');
  el.style.left = (mx / 600 * 100) + '%';
  el.style.top = (my / 600 * 100) + '%';
  const mixed = new Set(opts.map(o => o.die)).size > 1; /* options venant de plusieurs dés */
  el.innerHTML = opts.map((o, i) => {
    const v = o.die === 'sum' ? (G.dice[0] + G.dice[1]) : G.dice[o.die];
    const src = mixed && o.die !== 'sum' ? ` · dé ${o.die + 1}` : '';
    let lbl;
    if (o.die === 'sum') lbl = `♻️ Somme des 2 dés : reculer de ${v} — manger !`;
    else if (o.m.type === 'bwd') lbl = `⬇ Reculer de ${v} — manger !${src}`;
    else if (o.m.type === 'entree') lbl = `🚪 Entrer dans le couloir — manger !${src}`;
    else if (o.m.type === 'sortie') lbl = `🚪 Sortir du couloir (double 6)${src}`;
    else if (o.m.type === 'out') lbl = `⬆ Sortir de la base${src}`;
    else lbl = `⬆ Avancer de ${v}${src}`;
    return `<button data-i="${i}" class="${o.m.type === 'bwd' ? 'bwd' : ''}">${lbl}</button>`;
  }).join('');
  el.querySelectorAll('button').forEach(b => {
    b.onclick = (ev) => {
      ev.stopPropagation();
      const o = opts[+b.dataset.i];
      hideMini();
      executeMove(o.die, o.m);
    };
  });
  el.classList.remove('hidden');
  // Position initiale : au-dessus du pion (défaut)
  el.style.transform = 'translate(-50%, -135%)';
  el.style.maxHeight = '42vh'; el.style.overflowY = 'auto'; el.style.zIndex = '50';
  // Fix : le pion en haut était caché sous le header sticky (z-index 40)
  requestAnimationFrame(()=>{
    const header = document.querySelector('.ludo-header');
    const headerBottom = header ? header.getBoundingClientRect().bottom + 8 : 8;
    const boardWrap = document.querySelector('.board-wrap');
    const boardRect = boardWrap ? boardWrap.getBoundingClientRect() : null;
    let r = el.getBoundingClientRect();
    const pad = 8;
    // Si pas assez de place au-dessus (pion en haut) → passer en dessous
    const needBelow = (my < 130) || (r.top < headerBottom + 6);
    if(needBelow){
      el.style.transform = 'translate(-50%, 14%)';
      // re-mesurer après flip
      r = el.getBoundingClientRect();
    }
    // Clamp horizontal + vertical pour rester visible (viewport + board)
    requestAnimationFrame(()=>{
      const r2 = el.getBoundingClientRect();
      let dx = 0, dy = 0;
      const leftLimit = boardRect ? boardRect.left + pad : pad;
      const rightLimit = boardRect ? boardRect.right - pad : innerWidth - pad;
      if(r2.left < leftLimit) dx = leftLimit - r2.left;
      if(r2.right > rightLimit) dx = rightLimit - r2.right;
      if(r2.top < headerBottom) dy = headerBottom - r2.top;
      if(r2.bottom > innerHeight - pad) dy = (innerHeight - pad) - r2.bottom;
      // Ne pas sortir du board par le haut non plus
      if(boardRect && r2.top < boardRect.top + pad) dy = Math.max(dy, (boardRect.top + pad) - r2.top);
      if(dx||dy){
        const curLeft = parseFloat(el.style.left)||0;
        const curTop = parseFloat(el.style.top)||0;
        if(dx) el.style.left = `calc(${curLeft}% + ${dx}px)`;
        if(dy) el.style.top = `calc(${curTop}% + ${dy}px)`;
      }
    });
  });
  $('#hl').innerHTML = '';
  opts.forEach(o => addMarker(color, o.m));
}

/* ============================================================
   RENDU DU PANNEAU
   ============================================================ */
function canAct() {
  if (!G || G.over || !started) return false;
  if (mode === 'local') return true;
  if (!you) return false;
  return Ludo.currentColor(G) === you;
}
function pawnPips(p) {
  return p.pawns.map(pos => {
    let cls = 'pip';
    if (pos === 56) cls += ' done';
    else if (pos >= 51) cls += ' home';
    else if (pos >= 0 || pos === -2 || Ludo.isIntruderPos(pos)) cls += ' track';
    return `<span class="${cls}"></span>`;
  }).join('');
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function nameOf(color) {
  const i = (G && G.players ? G.players : []).findIndex(p => p.color === color);
  const nm = (i >= 0 && roomNames) ? String(roomNames[i] || '').trim() : '';
  return nm || LABEL[color];
}
function harvestLogNotes() {
  if (!G) return;
  if (G.rev < lastRev) { logNotes = {}; toastNotes = {}; }
  lastRev = G.rev;
  if (!G.log) return;
  if (G.log.length < lastLogLen) { lastLogLen = G.log.length; return; }
  for (let i = lastLogLen; i < G.log.length; i++) {
    const line = G.log[i];
    ['red', 'green', 'yellow', 'blue'].forEach((c) => {
      if (new RegExp('\\b' + LABEL[c] + '\\b', 'i').test(line)) logNotes[c] = { msg: line, stamp: ++noteStamp };
    });
  }
  lastLogLen = G.log.length;
}
function boxNoteFor(color) {
  const a = logNotes[color], b = toastNotes[color];
  if (b && (!a || b.stamp >= a.stamp)) return b.msg;
  return a ? a.msg : '';
}
/* ── orientation du plateau : la case de la couleur du joueur est TOUJOURS
   en bas à gauche de son écran (red -90° / green 180° / yellow +90° / blue 0°) ── */
const BOARD_ROT = { blue: 0, yellow: 90, red: -90, green: 180 };
let boardDeg = 0;
function boardRefColor() {
  if (!G || !G.players || !G.players[0]) return null;
  if (you && (mode === 'online' || mode === 'ai')) return you;
  return G.players[0].color; /* partie locale : écran orienté sur le joueur1 */
}
function applyBoardOrientation() {
  const ref = boardRefColor();
  boardDeg = ref ? (BOARD_ROT[ref] || 0) : 0;
  const svg = $('#board');
  if (svg) svg.style.transform = boardDeg ? `rotate(${boardDeg}deg)` : '';
}
/* point du viewBox 600x600 après la rotation (mini-choix, etc.) */
function rotBoardPoint(x, y) {
  const dx = x - 300, dy = y - 300;
  if (boardDeg === 90) return [300 - dy, 300 + dx];
  if (boardDeg === -90) return [300 + dy, 300 - dx];
  if (boardDeg === 180) return [300 - dx, 300 - dy];
  return [x, y];
}
function renderChrome() {
  if (!G) return;
  const cur = Ludo.currentColor(G);
  const mine = canAct();
  const banner = $('#turnBanner');
  banner.classList.remove('me');

  let main, hint = '';
  if (G.over) main = '🏁 Partie terminée';
  else if (!started) main = '⏳ En attente du lancement par l\'hôte…';
  else if (mode === 'local') main = `Au tour de ${EMOJI[cur]} ${nameOf(cur)}`;
  else if (mine) { main = `${EMOJI[cur]} À toi de jouer !`; banner.classList.add('me'); }
  else if (mode === 'ai') main = `${EMOJI[cur]} ${nameOf(cur)} (ordinateur)…`;
  else main = `⏳ Au tour de ${EMOJI[cur]} ${nameOf(cur)}`;

  if (mine && !G.over && started && !busy()) {
    if (G.phase === 'roll') hint = 'Clique sur les deux dés au milieu du plateau';
    else if (G.phase === 'move') {
      if (selectedDie != null) hint = 'Clique sur un pion pour le déplacer';
      else hint = 'Choisis un dé, ou clique sur un pion pour voir ses coups';
    }
  }
  banner.innerHTML = esc(main) + (hint ? `<br><small style="font-weight:500;color:var(--muted)">${esc(hint)}</small>` : '');

  harvestLogNotes();
  $('#players').innerHTML = G.players.map(p => {
    const active = !G.over && started && cur === p.color;
    let tag = '';
    if (!hotseat && started && you) {
      tag = (p.color === you) ? ' (vous)' : (mode === 'ai' ? ' (ordinateur)' : ' (ami)');
    }
    const note = boxNoteFor(p.color);
    return `<div class="pcard ${active ? 'active' : ''}">
      <span class="chip" style="background:${HEX[p.color]}"></span>
      <span class="who"><b>${esc(nameOf(p.color))}${tag}</b>
        <small>${p.pawns.filter(x => x === 56).length}/4 à la maison${p.rank ? ' — ' + MEDAL[p.rank] : ''}</small>
        ${note ? `<small class="pcard-note">${esc(note)}</small>` : ''}</span>
      <span class="pips">${pawnPips(p)}</span>
      <span class="medal">${p.rank ? MEDAL[p.rank] : ''}</span>
    </div>`;
  }).join('');

  /* Bouton « Lancer les dés » : visible quand c'est MON tour et que la phase est au lancer.
     Il sert aussi de témoin : si l'adversaire ne le voit jamais, c'est qu'il n'a pas de siège. */
  const _rb = document.getElementById('rollBtn');
  if (_rb) _rb.classList.toggle('hidden', !(mode === 'online' && started && !G.over && canAct() && G.phase === 'roll' && !busy()));
  if (mode === 'online' && started && !G.over && !you && !window.__SYRO_NO_SEAT_WARNED__) {
    window.__SYRO_NO_SEAT_WARNED__ = true;
    try { toast('👁 Tu regardes la partie : tu n\'as pas de siège. Demande un nouveau code.'); } catch (e) {}
  }
  const showFinish = !G.over && started && G.ranks.length > 0;
  $('#finishBtn').classList.toggle('hidden', !showFinish);

  $('#log').innerHTML = G.log.slice(-16).map(l => `<p>${esc(l)}</p>`).join('');
  $('#log').scrollTop = $('#log').scrollHeight;

  renderDice();
  renderHint();
}
function renderPanel() {
  scheduleLocalSave();   /* sauvegarde locale (hors ligne) : permet la reprise après refresh */
  applyBoardOrientation();
  if(window.SyroAuth) try{ const e=SyroAuth.getEq(); document.documentElement.dataset.boardSkin=e.board||'board_foot'; document.documentElement.dataset.diceSkin=e.dice||'dice_foot'; }catch(e){}
  renderChrome();
  syncPawns();
  try{ applySkinsToBoard(); }catch(e){}
  checkOver();
  updateSimPauseUI();
  scheduleAi();
  // chrono : uniquement en ligne
  if(mode==='online' && G && started && !G.over && canAct() && !isAiTurn() && !busy()){
    if(!turnTimer) startChrono();
  } else if(mode!=='online' || isAiTurn() || !canAct() || (G&&G.over)){
    clearChrono();
  }
}
/* ------------------------------------------------------------------
   Bandeau d'erreur visible : plus aucune panne silencieuse.
   Ce que le joueur voit ici, c'est ce que je peux corriger.
   ------------------------------------------------------------------ */
function reportError(msg, err) {
  if (err) { try { console.error('[SYRO]', msg, err); } catch (e) {} }
  try {
    window.__SYRO_ERR__ = (window.__SYRO_ERR__ || []).concat([{ at: Date.now(), msg: String(msg) }]).slice(-5);
  } catch (e) {}
  const bar = document.getElementById('errBar');
  const txt = document.getElementById('errText');
  if (!bar || !txt) return;
  txt.textContent = '⚠️ ' + msg;
  bar.classList.remove('hidden');
}
window.addEventListener('error', (e) => {
  try { reportError((e && e.message) ? e.message : 'Erreur inattendue'); } catch (x) {}
});
window.addEventListener('unhandledrejection', (e) => {
  const r = e && e.reason;
  try { reportError('Promesse non gérée : ' + ((r && r.message) || r || '?')); } catch (x) {}
});

/* Bouton « Activer le son » : affiché tant que l'AudioContext n'est pas
   « running » (après un refresh, le navigateur exige un geste). */
function checkAudioGate() {
  const b = document.getElementById('soundGate');
  if (!b) return;
  let st = 'none';
  try { st = Snd.state ? Snd.state() : 'none'; } catch (e) {}
  if (st === 'running') b.classList.add('hidden');
  else b.classList.remove('hidden');
}

function toast(msg) {  if (!msg) return;
  /* en jeu : la note part dans la case du joueur concerné — RIEN sur le plateau */
  const hit = ['red', 'green', 'yellow', 'blue'].filter((c) =>
    new RegExp('\\b' + LABEL[c] + '\\b', 'i').test(msg));
  const stamp = ++noteStamp;
  if (hit.length) hit.forEach((c) => { toastNotes[c] = { msg, stamp }; });
  else {
    let target = you;
    if (!target && G && G.players && G.players[G.turn]) target = G.players[G.turn].color;
    if (target) toastNotes[target] = { msg, stamp };
  }
  const inGame = !document.querySelector('#screen-game').classList.contains('hidden');
  if (inGame) { renderPanel(); return; }
  /* hors du jeu (menu/lobby) : barre en haut, jamais sur un plateau */
  const t = $('#toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._tm);
  t._tm = setTimeout(() => t.classList.remove('show'), 2800);
}

/* ============================================================
   APPLICATION D'ÉTAT (diff -> animation + sons)
   ============================================================ */
function diceChanged(a, b) {
  return a.dice[0] !== b.dice[0] || a.dice[1] !== b.dice[1];
}
function totalAte(s) {
  try {
    return Object.keys(s.stats || {}).reduce((n, c) => n + ((s.stats[c] && s.stats[c].ate) || 0), 0);
  } catch (e) { return 0; }
}
function playStateSounds(oldS, newS) {
  if (newS.ranks.length > oldS.ranks.length && !newS.over) Snd.finish();
  if (newS.over && !oldS.over) Snd.win();
  /* SYRO 2026-11-27 : le son du manger est déclenché par l'état, pas par
     l'animation locale — ainsi il sonne chez TOUS les joueurs, même celui
     qui n'a pas fait le coup (et même si son animation est en retard). */
  if (totalAte(newS) > totalAte(oldS)) {
    setTimeout(() => {
      try { playTomScream(); haptic(40); captureShake(); } catch (e) {}
    }, 380);
  }
}
function commitState(newG, newLegal, animate, oldState) {
  const old = oldState || G;

  /* une animation est déjà en cours : on diffère l'application */
  if (animate && animating && newG !== old) {
    queuedCommit = () => commitState(newG, newLegal, true);
    return;
  }

  G = newG;
  if (newLegal) legal = newLegal;
  else if (G.phase === 'move') legal = {
    0: Ludo.movesForDie(G, 0),
    1: Ludo.movesForDie(G, 1),
    sum: Ludo.movesForSum(G)
  };
  else legal = { 0: [], 1: [], sum: [] };

  if (!old) { syncSelection(); renderPanel(); return; }

  const revChanged = old.rev !== G.rev;
  if (!revChanged) {
    if (animating || rollAnim) renderChrome();
    else renderPanel();
    return;
  }

  hideMini();
  clearChrono();
  playStateSounds(old, G);
  syncSelection();

  const rolled = old.phase === 'roll' &&
    (diceChanged(old, G) || G.phase === 'move');

  if (animate && rolled && old.phase !== 'over') {
    startRollAnimation();
    renderChrome();
    syncPawns();
    return;
  }
  if (animate && old.phase !== 'over') {
    renderChrome();
    animateDiff(old, G, () => { renderPanel(); });
    return;
  }
  renderPanel();
}

/* ============================================================
   ACTIONS DE JEU
   ============================================================ */
async function doRoll(force) {
  if ((!canAct() && !force) || !G || G.phase !== 'roll' || busy()) return;
  hideMini();
  clearAuto();
  selectedDie = null;
  if (mode === 'local' || mode === 'ai' || mode === 'sim') {
    const old = JSON.parse(JSON.stringify(G));
    const r = Ludo.actionRoll(G);
    if (r.error) { toast(r.error); return; }
    commitState(G, null, true, old);
  } else {
    const resp = await postAction({ type: 'roll' });
    if (resp.error) { toast(resp.error); return; }
    applyServer(resp, true);
  }
}
async function executeMove(die, m, force) {
  if ((!canAct() && !force) || busy()) return;
  hideMini();
  if (mode === 'local' || mode === 'ai' || mode === 'sim') {
    const old = JSON.parse(JSON.stringify(G));
    const r = Ludo.actionMove(G, m.pawn, m.to, die);
    if (r.error) { toast(r.error); return; }
    commitState(G, null, true, old);
    /* plus de commentaire sur le plateau à chaque coup (le journal reste
       visible dans le panneau de droite) */
  } else {
    const resp = await postAction({ type: 'move', pawn: m.pawn, to: m.to, die });
    if (resp.error) { toast(resp.error); return; }
    applyServer(resp, true);
  }
  /* si le reste du tour n'offre plus aucun choix (pion unique, dé sans
     alternative), l'auto-jeu reprend tout seul */
  maybeAutoSinglePawn();
}
function onPawnClick(color, idx) {
  Snd.unlock();
  clearAuto();
  if (!G || G.over || busy() || G.phase !== 'move' || !canAct()) return;
  if (color !== Ludo.currentColor(G)) return;

  /* option « somme des deux dés » (recul-capture combiné) */
  const sumMs = (legal.sum || []).filter(m => m.pawn === idx);

  const p = playableClient();
  if (!p.length && !sumMs.length) return;

  /* quels dés peuvent déplacer ce pion individuellement ? */
  const candidates = p.filter(d => (legal[d] || []).some(m => m.pawn === idx));
  if (!candidates.length) {
    /* aucun dé seul ne le peut : la somme des 2 dés est le seul choix → évident */
    if (sumMs.length === 1) { executeMove('sum', sumMs[0]); return; }
    if (sumMs.length > 1) {
      const optsTmp = sumMs.map(m => ({ m, die: 'sum' }));
      if (optsTmp.length === 1) { executeMove('sum', optsTmp[0].m); return; }
      showMiniChoice('sum', optsTmp);
      return;
    }
    toast('Ce pion ne peut pas bouger pour l\'instant.');
    return;
  }

  /* choix évident : le dé sélectionné s'il convient, sinon le seul dé qui convient,
     ou les deux dés identiques (double) */
  let die = null;
  if (selectedDie != null && candidates.includes(selectedDie)) die = selectedDie;
  else if (candidates.length === 1) die = candidates[0];
  else if (selectedDie == null && G.dice[0] === G.dice[1]) die = candidates[0];

  if (die == null) {
    /* pas de dé choisi : le jeu ne refuse JAMAIS — il montre toutes les
       options libellées (avancer / reculer / somme) et ne joue seul que
       s'il n'y a qu'un seul coup possible */
    const optsAll = [];
    candidates.forEach(d => (legal[d] || [])
      .filter(m => m.pawn === idx)
      .forEach(m => optsAll.push({ m, die: d })));
    sumMs.forEach(m => optsAll.push({ m, die: 'sum' }));
    if (optsAll.length === 1) executeMove(optsAll[0].die, optsAll[0].m);
    else showMiniChoice(candidates[0], optsAll);
    return;
  }

  const changed = die !== selectedDie;
  selectedDie = die;
  const ms = (legal[die] || []).filter(m => m.pawn === idx);

  /* les options de ce pion : coups du dé choisi… */
  const opts = ms.map(m => ({ m, die }));
  /* …le recul de l'AUTRE dé (ne jamais rater un manger en arrière)… */
  if (G.dice[0] !== G.dice[1]) {
    const other = 1 - die;
    if (!G.dieUsed[other]) (legal[other] || [])
      .filter(m => m.pawn === idx && m.type === 'bwd')
      .forEach(m => opts.push({ m, die: other }));
  }
  /* …et la somme des deux dés */
  sumMs.forEach(m => opts.push({ m, die: 'sum' }));

  if (changed) renderPanel();          /* le dé sélectionné vient de basculer */
  if (opts.length === 1) executeMove(opts[0].die, opts[0].m);
  else showMiniChoice(die, opts);
}
async function doFinish() {
  if (!G || G.over) return;
  if (!confirm('Arrêter la partie ici et établir le classement ?')) return;
  if (mode === 'local' || mode === 'ai' || mode === 'sim') {
    const old = JSON.parse(JSON.stringify(G));
    Ludo.finishNow(G);
    commitState(G, null, true, old);
  } else {
    const resp = await postAction({ type: 'finish' });
    if (resp.error) { toast(resp.error); return; }
    applyServer(resp, false);
  }
}

/* ============================================================
   ORDINATEUR (IA)
   ============================================================ */
/* (lancer automatique retiré le 2026-12-09 : le joueur clique lui-même les dés) */

function isAiTurn() {  if (mode === 'sim' && G && !G.over && started) return true;
  return mode === 'ai' && G && !G.over && started && aiColors.has(Ludo.currentColor(G));
}
function setSimPaused(v){
  simPaused = !!v;
  if (simPaused){ clearTimeout(aiTimer); aiTimer=null; clearAuto(); }
  else if (mode==='sim' && started && G && !G.over) scheduleAi();
  updateSimPauseUI();
}
function updateSimPauseUI(){
  const wrap = document.querySelector('#simControls');
  const btn = document.querySelector('#simPauseBtn');
  const ov = document.querySelector('#simPauseOverlay');
  const show = mode==='sim' && started && !G.over;
  if (wrap) wrap.classList.toggle('hidden', !show);
  if (ov) ov.classList.toggle('hidden', !simPaused || !show);
  if (btn){
    btn.textContent = simPaused ? '▶️ Reprendre' : '⏸️ Pause';
    btn.classList.toggle('primary', !simPaused);
    btn.classList.toggle('warn', simPaused);
  }
  const hint = document.querySelector('#diceHint');
  if (hint && mode==='sim' && show) hint.textContent = simPaused ? '⏸️ Simulation en pause' : '🔬 Simulation en cours…';
}
function scheduleAi() {
  clearTimeout(aiTimer); aiTimer = null;
  if (simPaused) return;
  if (!isAiTurn() || busy()) return;
  const sim = mode === 'sim';
  aiTimer = setTimeout(aiStep, sim ? (G.phase === 'roll' ? 420 : 260) : (G.phase === 'roll' ? 650 : 430));
}
function aiStep() {
  aiTimer = null;
  if (simPaused) return;
  if (!isAiTurn() || busy()) { if (isAiTurn()) scheduleAi(); return; }
  if (G.phase === 'roll') { doRoll(true); return; }
  if (G.phase === 'move') {
    const best = pickAiMove();
    if (best) executeMove(best.die, best.m, true);
    else scheduleAi();
  }
}
function pickAiMove() {
  const moves=[];
  [0,1].forEach(i=>{ if(G.dieUsed[i]) return; (legal[i]||[]).forEach(m=> moves.push({die:i,m})); });
  (legal.sum||[]).forEach(m=> moves.push({die:'sum',m}));
  if(!moves.length) return null;
  if(aiLevel==='easy'){
    return moves[Math.floor(Math.random()*moves.length)];
  }
  if(aiLevel==='hard'){
    let best=null;
    moves.forEach(({die,m})=>{
      const s = scoreHard(m, die);
      if(!best || s>best.s) best={die,m,s};
    });
    return best;
  }
  // normal
  let best=null;
  moves.forEach(({die,m})=>{
    const s = scoreAi(m, die);
    if(!best || s>best.s) best={die,m,s};
  });
  return best;
}
function scoreAi(m, dieIdx) {
  const col = Ludo.currentColor(G);
  let s = Math.random() * 8;
  if (m.to === 56) s += 160;
  if (m.capture) s += 110;
  if (m.type === 'out') s += 80;
  s += m.to * 0.4;
  if (m.to <= 50 && !Ludo.isIntruderPos(m.to)) {
    const d = Ludo.ringIdxOf(col, m.to);
    if (Ludo.SAFE[d]) s += 26;
    else {
      let danger=false;
      for(const p of G.players){ if(p.color===col) continue; for(const pos of p.pawns){ if((pos<0 && pos!==-2) || pos>50) continue; const r=Ludo.ringIdxOf(p.color,pos); const f=(d - r + 52)%52; if(f>=1&&f<=6) danger=true; const b=(r - d + 52)%52; if(b>=1&&b<=6) danger=true; } if(danger) break; }
      if(danger) s-=55;
    }
  }
  return s;
}
function scoreHard(m, dieIdx){
  let s = scoreAi(m, dieIdx);
  try{
    const col = Ludo.currentColor(G);
    // bonus si on bloque un adversaire proche de la maison
    if(m.capture && m.to>=38) s+=32;
    if(m.to===56) s+=24; // hard valorise encore plus la maison
    // pénalité si on s'expose après ce coup
    if(m.to<=50 && !Ludo.isIntruderPos(m.to)){
      const d=Ludo.ringIdxOf(col, m.to);
      if(!Ludo.SAFE[d]){
        for(const p of G.players){
          if(p.color===col) continue;
          for(const pos of p.pawns){
            if((pos<0 && pos!==-2) || pos>50) continue;
            const r=Ludo.ringIdxOf(p.color,pos);
            const f=(d - r + 52)%52, b=(r - d + 52)%52;
            if((f>=1&&f<=6) || (b>=1&&b<=6)){ s-=78; break; }
          }
        }
      }
    }
    // look-ahead 1 coup adverse simulé : si après notre coup on donne un manger facile à l'adversaire, gros malus
    // on simule vite : clone G, joue m, regarde si adversaire a une capture
    const sim = JSON.parse(JSON.stringify(G));
    try{ Ludo.actionMove(sim, m.pawn, m.to, dieIdx); }catch(e){}
    if(sim && sim.players){
      const nextCol = Ludo.currentColor(sim);
      if(nextCol !== col){
        let oppCanCapture=false;
        const diceTry=[1,2,3,4,5,6];
        for(const v of diceTry){
          const fake={...sim, dice:[v,6], dieUsed:[false,false], phase:'move'};
          // on ne peut pas appeler movesForDie sans G global, on approxime : si un pion adverse à 1..6 cases de notre pion
          for(const p of sim.players){ if(p.color!==col) continue; for(const myPos of p.pawns){ if(myPos!==m.to) continue; const myR=Ludo.ringIdxOf(col,myPos); for(const op of sim.players){ if(op.color===col) continue; for(const opPos of op.pawns){ if((opPos<0&&opPos!==-2)||opPos>50) continue; const opR=Ludo.ringIdxOf(op.color,opPos); const dist=(myR - opR + 52)%52; if(dist>=1&&dist<=6) oppCanCapture=true; } } } }
        }
        if(oppCanCapture) s-=34;
      }
    }
  }catch(e){}
  return s;
}

/* ============================================================
   ÉCRANS / DÉMARRAGE
   ============================================================ */
function renderMyColor() {
  const el = document.querySelector('#myColorBadge');
  if (!el) return;
  const onGame = !document.querySelector('#screen-game').classList.contains('hidden');
  const onLobby = !document.querySelector('#screen-lobby').classList.contains('hidden');
  let html = '';
  if (onGame || onLobby) {
    if ((mode === 'online' || mode === 'ai') && you) {
      html = `<span class="chip" style="background:${HEX[you]}"></span> Ta couleur : ${LABEL[you]}`;
    } else if (mode === 'local' && G && G.players) {
      html = G.players.map((p) => `<span class="chip" style="background:${HEX[p.color]}"></span> ${LABEL[p.color]}`)
        .join('<span style="opacity:.45"> · </span>');
    }
  }
  el.innerHTML = html;
  el.classList.toggle('hidden', !html);
}
function showScreen(name) {
  window.showScreen = showScreen;
  clearAuto();
  ['hero', 'pick', 'dashboard', 'menu', 'setup', 'lobby', 'game', 'shop'].forEach(s =>{
    const el=document.getElementById('screen-' + s);
    if(el) el.classList.toggle('hidden', s !== name);
  });
  if(name==='dashboard' && window.SyroAuth) SyroAuth.renderDashboard();
  if(name==='shop') renderShop();
  // leaderboard removed
  if (name==='menu' || name==='hero') setSimPaused(false);
  if (mode === 'online' && room.code && (name === 'lobby' || name === 'game')) startWatch();
  else stopWatch();
  renderMyColor();
  updateSimPauseUI();
  /* Header allégé pendant la partie : on récupère ~20 px de hauteur sur mobile */
  document.body.classList.toggle('in-game', name === 'game');
  // scroll top + online bar
  window.scrollTo({top:0, behavior:'smooth'});
  if(name!=='game' && name!=='lobby') updateOnlineBar(true);
}
let _shopCat='pion';
function renderShop(){
  const grid=document.getElementById('shopGrid'); if(!grid || !window.SyroAuth) return;
  const coinsBtn=document.getElementById('shopCoinsBig'); if(coinsBtn) coinsBtn.textContent='Tout gratuit ✨';
  document.querySelectorAll('#shopTabs button').forEach(b=> b.classList.toggle('sel', b.dataset.cat===_shopCat));
  const eq=SyroAuth.getEq()||{};
  const items=SyroAuth.SHOP_CATALOG.filter(x=>x.cat===_shopCat);
  grid.innerHTML = items.map(it=>{
    const owned = true; // tout gratuit
    const catKey = it.cat==='pion'?'pawn': it.cat==='plateau'?'board': it.cat==='de'?'dice':'sound';
    const equipped = eq[catKey]===it.id;
    return `<div class="shop-card ${owned?'owned':''} ${equipped?'equipped':''}">
      <div class="sc-prev">${it.preview}</div>
      <h4>${it.name}</h4>
      <p>${it.desc}</p>
      <div class="sc-price">Gratuit ✨${equipped?'<br><span style="color:var(--accent)">● équipé</span>':''}</div>
      <div class="sc-actions">${equipped ? `<span style="font-size:.8rem; color:var(--accent); font-weight:800">Équipé</span>` : `<button class="equip" data-equip="${it.id}">Équiper</button>`}</div>
    </div>`;
  }).join('');
  grid.querySelectorAll('[data-equip]').forEach(b=> b.onclick=async()=>{
    try{ await SyroAuth.equipItem(b.dataset.equip); Snd.coin(); haptic(20); toast('Équipé ✓'); renderShop(); applySkinsToBoard(); }
    catch(e){ toast(e.message); }
  });
}
function applySkinsToBoard(){
  const eq = window.SyroAuth ? SyroAuth.getEq() : {};
  const boardSkin = eq.board || 'board_foot';
  document.documentElement.dataset.boardSkin = boardSkin;
  document.documentElement.dataset.diceSkin = eq.dice||'dice_foot';
  // pawn skins
  document.querySelectorAll('.pawn').forEach(p=>{
    p.classList.remove('pawn-skin-neon','pawn-skin-gold','pawn-skin-fire','pawn-skin-foot','pawn-skin-music','pawn-skin-afro','pawn-skin-gaming','pawn-skin-anime','pawn-skin-classic');
    const ps = eq.pawn || 'pawn_foot';
    p.classList.add('pawn-skin-'+ps.replace('pawn_',''));
  });
  // board-wrap fallback visuel fort si thème foot/music etc
  const wrap=document.querySelector('.board-wrap');
  if(wrap){ wrap.style.outline=''; wrap.style.outlineOffset=''; }
  if(window.SyroAuth) SyroAuth.renderHeader();
}
async function renderLeaderboard(){
  const box=document.getElementById('leaderboardList'); if(!box) return;
  box.innerHTML='<p class="hint">Chargement…</p>';
  try{
    const rows=await SyroAuth.getLeaderboard(50);
    if(!rows.length){ box.innerHTML='<p class="hint">Pas encore de joueurs — sois le premier !</p>'; return; }
    const mePseudo = '';
    box.innerHTML = rows.map((r,i)=>{
      const medal = i===0?'🥇' : i===1?'🥈' : i===2?'🥉' : (i+1)+'.';
      const isMe = r.pseudo===mePseudo;
      return `<div class="lb-row ${i<3?'top'+(i+1):''} ${isMe?'me':''}">
        <div class="lb-rank">${medal}</div>
        <div class="lb-info"><b>${esc(r.pseudo)}</b><small>Lv${r.level} • ${r.games_won||0} victoires • ${r.games_played||0} parties</small></div>
        <div class="lb-xp">${r.xp} XP<br><small style="color:var(--muted)">${r.coins||0}🪙</small></div>
      </div>`;
    }).join('');
  }catch(e){ box.innerHTML='<p class="error">Erreur classement : '+esc(e.message)+'</p>'; }
}
function checkOver() {
  if (G && G.over && !overShown) {
    overShown = true;
    clearLocalGame();      /* partie finie : plus rien à reprendre */
    setTimeout(showOver, 900);
  }
}
function showOver() {
  const list = $('#overList');
  const order = G.ranks.slice();
  G.players.forEach(p => { if (!order.includes(p.color)) order.push(p.color); });
  list.innerHTML = order.map((c, i) =>
    `<li>${MEDAL[i + 1] || (i + 1) + '.'} <span class="chip" style="background:${HEX[c]}"></span> <b style="color:${HEX[c]}">${esc(nameOf(c))}</b></li>`).join('');
  renderBilan();
  $('#modalOver').classList.remove('hidden');
  confettiBurst(); haptic(50);
}
/* bilan des captures : le plus violent (pions mangés) et le plus violenté
   (pions perdus), plus le tableau complet */
function renderBilan() {
  const el = $('#overBilan');
  if (!el) return;
  const st = G.stats || {};
  const rows = G.players.map(p => ({
    c: p.color,
    ate: (st[p.color] && st[p.color].ate) || 0,
    lost: (st[p.color] && st[p.color].lost) || 0
  }));
  const maxA = Math.max(0, ...rows.map(r => r.ate));
  const maxL = Math.max(0, ...rows.map(r => r.lost));
  let b = '';
  if (maxA === 0 && maxL === 0) {
    b = '<p class="bilan-line">😌 Aucune capture pendant la partie.</p>';
  } else {
    if (maxA > 0) {
      const vil = rows.filter(r => r.ate === maxA).map(r => esc(nameOf(r.c))).join(', ');
      b += `<p class="bilan-line">🗡️ <b>Le plus violent :</b> ${vil} — ` +
        `${maxA} pion${maxA > 1 ? 's' : ''} mangé${maxA > 1 ? 's' : ''}</p>`;
    }
    if (maxL > 0) {
      const vic = rows.filter(r => r.lost === maxL).map(r => esc(nameOf(r.c))).join(', ');
      b += `<p class="bilan-line">😵 <b>Le plus violenté :</b> ${vic} — ` +
        `${maxL} pion${maxL > 1 ? 's' : ''} perdu${maxL > 1 ? 's' : ''}</p>`;
    }
  }
  b += '<table class="bilan-table"><tr><th></th><th>mangés</th><th>perdus</th></tr>' +
    rows.map(r => `<tr><td><span class="chip" style="background:${HEX[r.c]}"></span> <b style="color:${HEX[r.c]}">${esc(nameOf(r.c))}</b></td>` +
      `<td>${r.ate}</td><td>${r.lost}</td></tr>`).join('') +
    '</table>';
  el.innerHTML = b;
}

function renderSwatches(container, current, onPick) {
  container.innerHTML = '';
  Ludo.COLORS.forEach(c => {
    const b = document.createElement('button');
    b.className = 'swatch' + (c === current ? ' sel' : '');
    b.style.background = HEX[c];
    b.textContent = c === current ? '✓' : '';
    b.title = LABEL[c];
    b.onclick = () => onPick(c);
    container.appendChild(b);
  });
}
function renderSetup() {
  const isAi = setupKind === 'ai', isOnline = setupKind === 'online', isSim = setupKind === 'sim';
  $('#setupTitle').textContent =
    isAi ? 'Jouer contre l\'ordinateur' :
    isOnline ? (onlineCount === 2 ? 'Partie en ligne à deux' : 'Partie en ligne à ' + onlineCount + ' joueurs') :
    isSim ? (simCount === 2 ? 'Simulateur à deux' : 'Simulateur à ' + simCount + ' joueurs') :
    (localCount === 2 ? 'Partie locale à deux' : 'Partie locale à ' + localCount + ' joueurs');
  const isLocal = !isAi && !isOnline && !isSim;
  $('#pick1Title').textContent = (isAi || isOnline) ? 'Ta couleur' : 'Joueur 1';
  $('#pick1').parentElement.classList.toggle('hidden', isLocal);
  $('#pick2Block').classList.toggle('hidden', !isLocal ? true : false);
  // en local on cache les pick1/pick2 simples, on affiche le bloc complet
  if (isLocal) {
    $('#pick1').parentElement.classList.add('hidden');
    $('#pick2Block').classList.add('hidden');
    $('#localPlayersBlock').classList.remove('hidden');
    // ajuster la taille de localPlayers selon localCount
    while (localPlayers.length < localCount) {
      const used = localPlayers.slice(0, localCount-1).map(p=>p.color);
      const avail = Ludo.COLORS.find(c=>!used.includes(c)) || Ludo.COLORS[localPlayers.length % 4];
      localPlayers.push({ name: 'Joueur ' + (localPlayers.length+1), color: avail });
    }
    const cont = $('#localPlayers');
    cont.innerHTML = '';
    for (let i=0;i<localCount;i++) {
      const pl = localPlayers[i];
      const row = document.createElement('div');
      row.className = 'local-player-row';
      row.style.cssText = 'display:flex;align-items:center;gap:10px;margin:8px 0;flex-wrap:wrap';
      const lab = document.createElement('span');
      lab.textContent = 'Joueur ' + (i+1);
      lab.style.cssText = 'min-width:70px;font-weight:600';
      const inp = document.createElement('input');
      inp.type='text'; inp.value=pl.name; inp.placeholder='Nom'; inp.maxLength=16;
      inp.style.cssText = 'flex:1;min-width:90px;padding:6px 8px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#f1f5f9';
      inp.oninput = (e)=>{ localPlayers[i].name = e.target.value; };
      const sw = document.createElement('div');
      sw.className = 'swatches';
      sw.style.cssText = 'display:flex;gap:6px';
      Ludo.COLORS.forEach(c=>{
        const b=document.createElement('button');
        const taken = localPlayers.some((p,idx)=> idx!==i && p.color===c);
        b.className='swatch' + (c===pl.color?' sel':'') + (taken?' taken':'');
        b.style.background=HEX[c];
        b.style.opacity=taken?'0.35':'';
        b.title=LABEL[c] + (taken?' (déjà pris)':'');
        b.textContent=c===pl.color?'✓':'';
        b.onclick=()=>{
          const otherIdx = localPlayers.findIndex((p,idx)=> idx!==i && p.color===c);
          if (otherIdx!==-1) {
            const tmp=localPlayers[otherIdx].color;
            localPlayers[otherIdx].color=pl.color;
            localPlayers[i].color=c;
          } else {
            localPlayers[i].color=c;
          }
          renderSetup();
        };
        sw.appendChild(b);
      });
      row.appendChild(lab); row.appendChild(inp); row.appendChild(sw);
      cont.appendChild(row);
    }
  } else {
    $('#localPlayersBlock').classList.add('hidden');
    $('#pick1').parentElement.classList.remove('hidden');
  }
  $('#localCountBlock').classList.toggle('hidden', !isLocal);
  $('#aiCountBlock').classList.toggle('hidden', !isAi);
  $('#aiLevelBlock').classList.toggle('hidden', !isAi);
  $('#simCountBlock').classList.toggle('hidden', !isSim);
  $('#simPlayersBlock').classList.toggle('hidden', !isSim);
  $('#onlineCountBlock').classList.toggle('hidden', !isOnline);
  if(isAi){
    const desc={easy:'😊 Facile joue au hasard — idéal pour apprendre.', normal:'😐 Normal cherche à rentrer et manger, sans voir trop loin.', hard:'😈 Difficile voit 2 coups devant : il punit si tu t\'exposes et bloque près de ta maison.'};
    const h=document.getElementById('aiLevelHint'); if(h) h.textContent=desc[aiLevel]||desc.normal;
    document.querySelectorAll('#aiLevel button').forEach(b=> b.classList.toggle('sel', b.dataset.lvl===aiLevel));
  }
  if (isSim) {
    // ajuster simPlayers selon simCount
    while (simPlayers.length < simCount) {
      const used = simPlayers.slice(0, simCount-1).map(p=>p.color);
      const avail = Ludo.COLORS.find(c=>!used.includes(c)) || Ludo.COLORS[simPlayers.length % 4];
      simPlayers.push({ name: 'Ordi ' + (simPlayers.length+1), color: avail });
    }
    const contS = $('#simPlayers');
    contS.innerHTML = '';
    for (let i=0;i<simCount;i++) {
      const pl = simPlayers[i];
      const row = document.createElement('div');
      row.className = 'local-player-row';
      row.style.cssText = 'display:flex;align-items:center;gap:10px;margin:8px 0;flex-wrap:wrap';
      const lab = document.createElement('span');
      lab.textContent = 'Ordi ' + (i+1);
      lab.style.cssText = 'min-width:70px;font-weight:600';
      const inp = document.createElement('input');
      inp.type='text'; inp.value=pl.name; inp.placeholder='Nom'; inp.maxLength=16;
      inp.style.cssText = 'flex:1;min-width:90px;padding:6px 8px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#f1f5f9';
      inp.oninput = (e)=>{ simPlayers[i].name = e.target.value; };
      const sw = document.createElement('div');
      sw.className = 'swatches'; sw.style.cssText = 'display:flex;gap:6px';
      Ludo.COLORS.forEach(c=>{
        const b=document.createElement('button');
        const taken = simPlayers.some((p,idx)=> idx!==i && p.color===c && idx < simCount);
        b.className='swatch' + (c===pl.color?' sel':'') + (taken?' taken':'');
        b.style.background=HEX[c]; b.style.opacity=taken?'0.35':'';
        b.title=LABEL[c] + (taken?' (déjà pris)':'');
        b.textContent=c===pl.color?'✓':'';
        b.onclick=()=>{
          const otherIdx = simPlayers.findIndex((p,idx)=> idx!==i && p.color===c && idx < simCount);
          if (otherIdx!==-1) { const tmp=simPlayers[otherIdx].color; simPlayers[otherIdx].color=pl.color; simPlayers[i].color=c; } else simPlayers[i].color=c;
          renderSetup();
        };
        sw.appendChild(b);
      });
      row.appendChild(lab); row.appendChild(inp); row.appendChild(sw);
      contS.appendChild(row);
    }
  }
  $('#onlineNameBlock').classList.toggle('hidden', !isOnline);
  // thème
  try{ const cur=currentTheme(); document.querySelectorAll('#themePick button').forEach(b=> b.classList.toggle('sel', b.dataset.theme===cur)); }catch(e){}
  try{ renderClubPick(); }catch(e){}
  $('#setupHint').textContent = isAi
    ? (aiCount === 4 ? 'Tu joues contre 3 ordinateurs.' : aiCount === 3 ? 'Tu joues contre 2 ordinateurs.' : 'Tu joues contre 1 ordinateur.')
    : 'Tous les parcours ont la même longueur : choisis ce que tu veux !';

  if (!isLocal) {
    renderSwatches($('#pick1'), setupColors.c1, (c) => {
      setupColors.c1 = c;
      if (!isAi && !isOnline && setupColors.c2 === c) {
        setupColors.c2 = Ludo.COLORS.find(x => x !== c);
      }
      renderSetup();
    });
    if (!isAi && !isOnline) {
      renderSwatches($('#pick2'), setupColors.c2, (c) => {
        setupColors.c2 = c;
        if (setupColors.c1 === c) setupColors.c1 = Ludo.COLORS.find(x => x !== c);
        renderSetup();
      });
    }
  }
}

function clearFx() {
  clearInterval(rollCycler); rollCycler = null;
  clearTimeout(rollTimer);
  clearTimeout(aiTimer); aiTimer = null;
  clearAuto();
  animating = false; rollAnim = false;
  queuedCommit = null;
}

/* ---------- mode « zéro clic » : un seul pion en jeu = le jeu joue seul ---------- */
function clearAuto() {
  if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
  autoLastRev = null; autoStall = 0;
}
function activeCount() {
  if (!G) return 99;
  return G.players[G.turn].pawns.filter(
    p => p === -2 || Ludo.isIntruderPos(p) || (p >= 0 && p < 56)).length;
}
/* Y a-t-il un VRAI choix à faire ? L'auto-jeu n'a le droit de jouer que
   les coups sans alternative :
   - un dé encore jouable propose ≥2 coups (ex. un6 : sortir un pion de la
     base OU avancer celui qui est déjà en jeu) ;
   - ou une capture à la somme des2 dés est possible (recul vs avancer). */
function humanChoiceNeeded() {
  if (!G) return false;
  for (const i of [0, 1]) {
    if (G.dieUsed[i]) continue;
    if ((legal[i] || []).length >= 2) return true;
  }
  // somme : seul un recul-manger (capture) exige un vrai choix humain
  if ((legal.sum || []).some(m => m.capture)) return true;
  return false;
}
function humanChoiceHint() {
  const six = [0, 1].some(i => !G.dieUsed[i] && G.dice[i] === 6 &&
    (legal[i] || []).length >= 2);
  if (six) toast("🎲 6 ! À toi de choisir : clique sur un pion de la BASE pour sortir, ou sur ton pion EN JEU pour avancer.");
  else toast('♻️ Manger en arrière avec la somme possible — clique sur le pion concerné !');
}
function maybeAutoSinglePawn() {
  if (window.__LUDO_AUTOPLAY__ === false) return;
  if (!G || G.over || G.phase !== 'move' || !canAct()) return;
  if (activeCount() !== 1) return;
  clearAuto();
  autoTimer = setTimeout(autoStep, 600);
}
function autoStep() {
  autoTimer = null;
  if (window.__LUDO_AUTOPLAY__ === false) return;
  if (!G || G.over || G.phase !== 'move' || !canAct()) return;
  if (activeCount() !== 1) return;          /* un2e pion est sorti : l'humain reprend */
  if (busy()) { autoTimer = setTimeout(autoStep, 350); return; }
  if (G.rev === autoLastRev) {              /* en attente d'une réponse en ligne */
    autoStall++;
    if (autoStall > 4) { clearAuto(); return; }
    autoTimer = setTimeout(autoStep, 400);
    return;
  }
  autoStall = 0;
  /* un vrai choix attend l'humain (ex.6 : sortir ou avancer) → on s'arrête
     et on l'invite à décider ; l'auto ne reprendra que s'il ne reste plus
     aucun choix (ou au jet suivant) */
  if (humanChoiceNeeded()) { clearAuto(); humanChoiceHint(); return; }
  const best = pickAiMove();                /* le meilleur coup du pion unique */
  if (!best) return;
  autoLastRev = G.rev;
  executeMove(best.die, best.m);
  if (!autoTimer) autoTimer = setTimeout(autoStep, 900);
}
/* ============================================================
   SAUVEGARDE LOCALE — reprendre une partie locale / IA après un refresh
   ============================================================ */
const SAVE_KEY = 'syro_save_v1';
const SAVE_MAX_AGE = 24 * 3600 * 1000; // on ignore une sauvegarde de + 24 h
let saveTimer = null;

function saveLocalNow() {
  if (!G || !started || mode === 'online' || G.over) return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      v: 1, at: Date.now(), mode, G,
      aiColors: Array.from(aiColors || []),
      hotseat, you, setupColors, roomNames, seats, aiLevel,
      localPlayers, localCount, onlineCount
    }));
  } catch (e) { /* quota / navigation privée : on ignore */ }
}
function scheduleLocalSave() {
  if (!G || mode === 'online' || !started) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveLocalNow, 250);
}
function clearLocalGame() {
  clearTimeout(saveTimer); saveTimer = null;
  try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
  const b = document.getElementById('btnResume');
  if (b) b.style.display = 'none';
}
function readLocalGame() {
  try {
    const d = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (!d || !d.G || !d.G.players || !d.mode) return null;
    if (Date.now() - (d.at || 0) > SAVE_MAX_AGE) return null;
    if (d.G.over) return null;
    return d;
  } catch (e) { return null; }
}
function offerResume() {
  const d = readLocalGame();
  const b = document.getElementById('btnResume');
  if (!b) return;
  if (!d) { b.style.display = 'none'; return; }
  const label = d.mode === 'ai' ? 'contre l\'ordinateur' : d.mode === 'sim' ? 'simulateur' : 'à plusieurs';
  b.textContent = '▶ Reprendre la partie (' + label + ')';
  b.style.display = '';
}
function resumeLocalGame() {
  const d = readLocalGame();
  if (!d) { toast('Aucune partie à reprendre.'); offerResume(); return; }
  mode = d.mode; hotseat = !!d.hotseat; you = d.you || null;
  aiColors = new Set(Array.isArray(d.aiColors) ? d.aiColors : []);
  roomNames = Array.isArray(d.roomNames) ? d.roomNames : [];
  seats = Array.isArray(d.seats) ? d.seats : [];
  if (d.setupColors) setupColors = d.setupColors;
  if (typeof d.aiLevel === 'string') aiLevel = d.aiLevel;
  if (Array.isArray(d.localPlayers)) localPlayers = d.localPlayers;
  if (typeof d.localCount === 'number') localCount = d.localCount;
  if (typeof d.onlineCount === 'number') onlineCount = d.onlineCount;
  room = { code: null, token: null };
  started = true; overShown = false; selectedDie = null;
  clearFx();
  try { $('#modalOver').classList.add('hidden'); } catch (e) {}
  try { buildBoard(); } catch (e) {}
  const g = d.G;
  G = null;
  commitState(g, null, false, null);
  showScreen('game');
  toast('Partie reprise ✅');
}

function startSim() {
  clearLocalGame();
  mode = 'sim'; hotseat = false; you = null;
  const cols = simPlayers.slice(0, simCount).map(p=>p.color);
  const names = simPlayers.slice(0, simCount).map(p=>p.name.trim()||('Ordi '+(simPlayers.indexOf(p)+1)));
  started = true; overShown = false; selectedDie = null; simPaused = false;
  // thème foot : nouveau tirage à chaque partie pour varier
  try{ if(SyroAuth.getEq().board==='board_foot') footPick=pickFootClubs(); }catch(e){}
  try{ buildBoard(); }catch(e){}
  clearFx();
  $('#modalOver').classList.add('hidden');
  G = Ludo.createGame(cols);
  roomNames = names.slice(); while (roomNames.length < 4) roomNames.push('');
  aiColors = new Set(cols); // toutes les couleurs sont des IA
  seats = G.players.map((p,i)=>({ seat:i, color:p.color, joined:true }));
  legal = { 0:[],1:[], sum:[] };
  showScreen('game');
  renderPanel(); setTimeout(()=>{ try{ applySkinsToBoard(); renderDice(); }catch(e){} },80);
}
function startLocal() {
  clearLocalGame();
  mode = 'local'; hotseat = true; you = null; aiColors = new Set();
  started = true; overShown = false; selectedDie = null;
  try{ if(SyroAuth.getEq().board==='board_foot') footPick=pickFootClubs(); }catch(e){}
  try{ buildBoard(); }catch(e){}
  clearFx();
  $('#modalOver').classList.add('hidden');
  const cols = localPlayers.slice(0, localCount).map(p=>p.color);
  const names = localPlayers.slice(0, localCount).map(p=>p.name.trim()||('Joueur '+(localPlayers.indexOf(p)+1)));
  G = Ludo.createGame(cols);
  roomNames = names.slice();
  // compléter roomNames pour l'affichage des 4 couleurs
  while (roomNames.length < 4) roomNames.push('');
  seats = G.players.map((p, i) => ({ seat: i, color: p.color, joined: true }));
  legal = { 0: [], 1: [], sum: [] };
  showScreen('game');
  renderPanel(); setTimeout(()=>{ try{ applySkinsToBoard(); renderDice(); }catch(e){} },80);
}
function startAiGame() {
  clearLocalGame();
  mode = 'ai'; hotseat = false; overShown = false; selectedDie = null;
  started = true;
  try{ if(SyroAuth.getEq().board==='board_foot') footPick=pickFootClubs(); }catch(e){}
  try{ buildBoard(); }catch(e){}
  clearFx();
  $('#modalOver').classList.add('hidden');
  const human = setupColors.c1;
  const others = Ludo.COLORS.filter(c => c !== human);
  const ais = aiCount === 2 ? [Ludo.OPPOSITE[human]] : aiCount === 3 ? others.slice(0,2) : others;
  aiColors = new Set(ais);
  you = human;
  G = Ludo.createGame([human, ...ais]);
  seats = G.players.map((p, i) => ({ seat: i, color: p.color, joined: true }));
  legal = { 0: [], 1: [], sum: [] };
  showScreen('game');
  renderPanel(); setTimeout(()=>{ try{ applySkinsToBoard(); renderDice(); }catch(e){} },80);
}

/* ============================================================
   RÉSEAU (partie en ligne) — Firebase si configuré, sinon le serveur
   ============================================================ */
async function startWatch() {
  const seq = ++watchSeq;
  if (watchStop) { try { watchStop(); } catch (e) {} watchStop = null; }
  if (mode !== 'online' || !room.code || !Backend) return;
  try {
    const stop = await Backend.watch(room.code, room.token, onRoomState);
    if (seq !== watchSeq) { try { stop && stop(); } catch (e) {} return; }
    watchStop = stop;
  } catch (e) { /* réessaiera au prochain affichage */ }
}
function stopWatch() {
  watchSeq++;
  if (watchStop) { try { watchStop(); } catch (e) {} watchStop = null; }
}
function clearRoomUrl(){
  try { history.replaceState(null, '', location.pathname); } catch(e){}
  room = { code: null, token: null };
}
/* Sortie propre : coupe TOUS les minuteurs, le son, efface la sauvegarde
   et l'etat. Sans ca, l'IA continuait a jouer (sons) et le refresh
   reprenait la partie qu'on venait de quitter. */
function quitGame() {
  clearTimeout(aiTimer); aiTimer = null;
  clearTimeout(saveTimer); saveTimer = null;
  try { clearAuto(); } catch (e) {}
  try { clearChrono(); } catch (e) {}
  try { stopWatch(); } catch (e) {}
  try { setSimPaused(false); } catch (e) {}
  /* coupe un son eventuellement en cours */
  try { if (tomAudio) { tomAudio.pause(); tomAudio.currentTime = 0; } } catch (e) {}
  clearLocalGame();
  G = null; started = false; mode = null; you = null; overShown = false;
  room = { code: null, token: null };
  legal = { 0: [], 1: [], sum: [] };
  selectedDie = null; animating = false; rollAnim = false; queuedCommit = null;
  try { $('#modalOver').classList.add('hidden'); } catch (e) {}
  try { document.getElementById('screen-game').classList.remove('fs'); } catch (e) {}
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
  showScreen('hero');
}
window.quitGame = quitGame;

function quitOnlineToHome(){
  stopWatch();
  clearRoomUrl();
  mode = null;
  started = false;
  showScreen('hero');
}
let lastSnapAt = 0;   /* dernier événement reçu de l'écoute temps réel */
function onRoomState(resp) {
  if (!resp) return;
  lastSnapAt = Date.now();
  if (resp._transient) { /* Firestore reconnexion automatique — pas de kick */ return; }
  if (resp.error) {
    const fatal = /introuvable|n'existe plus|invalide|introuvable/i.test(resp.error);
    if (fatal) {
      stopWatch();
      clearRoomUrl();
      showScreen('hero');
    }
    toast(resp.error);
    return;
  }
  applyServer(resp, true);
}
let lastActionAt = 0;
async function postAction(action) {
  lastActionAt = Date.now();
  try {
    return await Backend.action(room.code, room.token, action);
  } finally {
    lastActionAt = Date.now();
  }
}
function roomLink() {
  return location.origin + location.pathname + '?room=' + room.code;
}
/* Enveloppe de sécurité : une erreur de rendu ne doit plus faire
   « disparaître » la partie sans rien dire. */
function applyServer(resp, animate) {
  try {
    applyServerRaw(resp, animate);
  } catch (e) {
    reportError('Mise à jour de la partie : ' + ((e && e.message) || e));
  }
}
function applyServerRaw(resp, animate) {
  const wasStarted = started;
  you = resp.you ? resp.you.color : null;
  youSeatNum = (resp.you && typeof resp.you.seat === 'number') ? resp.you.seat : -1;
  seats = resp.seats || seats;
  if (resp.names && resp.names.length >= 2) { roomNames = resp.names.slice(); while(roomNames.length < 4) roomNames.push(''); }
  started = resp.started === true;
  if (started && !wasStarted && mode === 'online') showScreen('game');
  if (!started && wasStarted && mode === 'online' &&
      !document.querySelector('#screen-game').classList.contains('hidden')) showScreen('lobby');
  if (G && overShown && !resp.state.over) {
    overShown = false;
    $('#modalOver').classList.add('hidden');
  }
  commitState(resp.state, resp.legal, animate);
  if (mode === 'online' && !document.querySelector('#screen-lobby').classList.contains('hidden')) renderLobby();
}
function renderLobby() {
  const box = document.querySelector('#lobbyPlayers');
  if (!box) return;
  const list = seats || [];
  box.innerHTML = list.map((s) => {
    const raw = roomNames[s.seat] ? String(roomNames[s.seat]).trim() : '';
    const nm = raw || (s.joined ? 'Joueur ' + (s.seat + 1) : 'en attente…');
    const isYou = s.joined && s.seat === youSeatNum;
    const st = !s.joined ? '<small class="lobby-st">en attente…</small>'
      : isYou ? `<small class="lobby-st">toi${youSeatNum === 0 ? ' — hôte' : ''}</small>`
      : '<small class="lobby-st">prêt ✓</small>';
    let sw = '';
    if (s.joined && !started) {
      sw = '<span class="mini-sws">' + Ludo.COLORS.map((c) =>
        `<button class="mini-sw${c === s.color ? ' sel' : ''}" data-color="${c}" style="background:${HEX[c]}" ` +
        `title="${LABEL[c]}"${s.seat === youSeatNum ? '' : ' disabled'}></button>`).join('') + '</span>';
    }
    return `<div class="pcard lobby-card${s.joined ? ' joined' : ''}">
      <span class="chip" style="background:${HEX[s.color]}"></span>
      <span class="who"><b>${esc(nm)}</b>${st}</span>${sw}
    </div>`;
  }).join('');
  box.querySelectorAll('.mini-sw:not([disabled])').forEach((btn) => {
    btn.onclick = async () => {
      const r = await postAction({ type: 'color', color: btn.dataset.color });
      if (r && r.error) toast(r.error);
      else if (r) applyServer(r, false);
    };
  });
  const total = list.length;
  const joined = list.filter(s=>s.joined).length;
  const allJoined = total>=2 && list.every(s=>s.joined);
  const both = allJoined; // compat
  const host = youSeatNum === 0;
  const inv = document.querySelector('#lobbyInvite');
  if (inv) inv.textContent = total>2 ? 'Envoie ce code (ou le lien) à tes amis :' : 'Envoie ce code (ou le lien) à ton ami :';
  const t = document.querySelector('#lobbyTitle');
  if (t) t.textContent = (!allJoined ? 'Partie créée ! ('+joined+'/'+total+')' : (host ? 'Tout le monde est prêt !' : 'Tu as rejoint !')) + ' · ' + APP_VERSION;
  const startBtn = document.querySelector('#btnHostStart');
  if (startBtn) startBtn.classList.toggle('hidden', !(host && allJoined && !started));
  const wait = document.querySelector('#lobbyWaiting');
  if (wait) {
    if (started) wait.classList.add('hidden');
    else if (!allJoined) {
      wait.classList.remove('hidden');
      wait.innerHTML = host
        ? '<span class="spinner"></span> En attente des autres joueurs ('+joined+'/'+total+')… partage le lien&nbsp;!'
        : '<span class="spinner"></span> En attente que l\'hôte lance la partie ('+joined+'/'+total+')…';
    } else if (!host) {
      wait.classList.remove('hidden');
      wait.innerHTML = '<span class="spinner"></span> L\'hôte va lancer la partie…';
    } else {
      wait.classList.remove('hidden');
      wait.innerHTML = '✅ Tout le monde est prêt — lance la partie&nbsp;!';
    }
  }
}
/* SYRO 2026-11-27 : sans session anonyme, Firestore refuse d'écrire.
   On prévient clairement au lieu d'échouer en silence. */
async function onlineAuthGuard() {
  if (!Backend || Backend.name !== 'fire' || !Backend.getAuthUid) return true;
  const uid = await Backend.getAuthUid();
  if (uid) return true;
  window.__SYRO_LASTJOIN__ = 'session Firebase indisponible (stockage ou réseau)';
  toast('Connexion au jeu impossible — désactive la navigation privée ou autorise le stockage.');
  console.warn('[SYRO] Pas de session Firebase anonyme : active « Anonyme » dans Authentication → Sign-in method, et vérifie que le stockage du site n\'est pas bloqué (navigation privée / mode strict iOS).');
  return false;
}
async function createOnline() {
  if (!(await onlineAuthGuard())) return;
  const nameEl = document.querySelector('#onlineName');
  const resp = await Backend.createRoom(setupColors.c1, nameEl ? nameEl.value : '', onlineCount);
  if (resp.error) { alert(resp.error); return; }
  room = { code: resp.code, token: resp.token };
  try { localStorage.setItem('ludo_t_' + room.code, room.token); sessionStorage.setItem('ludo_s_' + room.code, room.token); } catch (e) {}
  try { history.replaceState(null, '', '?room=' + room.code); } catch (e) {}
  $('#lobbyCode').textContent = room.code;
  $('#lobbyLink').value = roomLink();
  overShown = false;
  showScreen('lobby'); /* démarre l'écoute (startWatch) */
  renderLobby();
}
async function joinOnline(code, allowSpectate) {
  code = (code || '').trim().toUpperCase();
  if (!code) { showJoinError('Entre un code.'); return; }
  if (!(await onlineAuthGuard())) return;
  /* déjà un jeton enregistré pour cette partie ? */
  const saved = localStorage.getItem('ludo_t_' + code) || sessionStorage.getItem('ludo_s_' + code);
  let savedSeatLost = false;
  if (saved) {
    /* Rechargement : on retente une fois avant de conclure (iOS coupe parfois
       la 1re requête après un retour d'arrière-plan). */
    let r = await Backend.getState(code, saved);
    if (!r || r.error) {
      await new Promise(res => setTimeout(res, 700));
      r = await Backend.getState(code, saved);
    }
    if (r && !r.error && r.you) {
      room = { code, token: saved };
      try { localStorage.setItem('ludo_t_' + code, saved); sessionStorage.setItem('ludo_s_' + code, saved); } catch (e) {}
      overShown = false;
      applyServer(r, false);
      showScreen(r.started ? 'game' : 'lobby');
      if (!r.started) {
        $('#lobbyCode').textContent = code;
        $('#lobbyLink').value = roomLink();
        renderLobby();
      }
      return;
    }
    /* On ne supprime le jeton QUE si le serveur a répondu (pas sur une panne réseau). */
    if (r && !r.error && !r.you) {
      savedSeatLost = true;
      try { localStorage.removeItem('ludo_t_' + code); sessionStorage.removeItem('ludo_s_' + code); } catch (e) {}
    }
  }
  const joinNameEl = document.querySelector('#joinName');
  const resp = await Backend.joinRoom(code, joinNameEl ? joinNameEl.value : '');
  if (resp && resp.error === 'full') {
    const msg = resp.max ? 'Cette partie est complète ('+resp.max+' joueurs max).' : 'Cette partie a déjà 2 joueurs.';
    if (savedSeatLost) {
      showJoinError('Ton siège a été perdu (navigation privée ou stockage bloqué). Demande à l\'hôte de relancer une partie.');
      return;
    }
    if (!allowSpectate) { showJoinError(msg); return; }
    const r = await Backend.getState(code, null);
    if (r && !r.error) {
      room = { code, token: null };
      overShown = false;
      applyServer(r, false);
      showScreen('game');
      toast('Mode observation 👁');
    } else showJoinError('Code invalide ou partie introuvable.');
    return;
  }
  if (!resp || resp.error) { window.__SYRO_LASTJOIN__ = 'rejoindre : ' + ((resp && resp.error) || 'aucune réponse'); showJoinError((resp && resp.error) || 'Erreur reseau.'); return; }
  room = { code: resp.code, token: resp.token };
  try { localStorage.setItem('ludo_t_' + room.code, room.token); sessionStorage.setItem('ludo_s_' + room.code, room.token); } catch (e) {}
  try { history.replaceState(null, '', '?room=' + room.code); } catch (e) {}
  overShown = false;
  applyServer(resp, false);
  showScreen(resp.started ? 'game' : 'lobby');
  if (!resp.started) renderLobby();
}
function showJoinError(msg) {
  $('#joinBox').classList.remove('hidden');
  $('#joinError').textContent =
    msg === 'Partie introuvable (code invalide).' ? 'Code invalide ou partie introuvable.' : msg;
}

/* ============================================================
   ÉVÉNEMENTS / INIT
   ============================================================ */
function bind() {
  // Hero SYRO GAMES → navigation fluide (remplace le script inline)
  const goMenu = () => showScreen('menu');
  const goHero = () => { stopWatch(); showScreen('hero'); };
  if ($('#btnPlayGuest')) $('#btnPlayGuest').onclick = goMenu;
  if ($('#btnResume')) $('#btnResume').onclick = () => resumeLocalGame();
  if (document.getElementById('errReload')) document.getElementById('errReload').onclick = () => location.reload();
  const _rollBtn = document.getElementById('rollBtn');
  if (_rollBtn) _rollBtn.onclick = () => { try { Snd.unlock(); } catch (e) {} doRoll(); };
  const _sg = document.getElementById('soundGate');
  if (_sg) _sg.onclick = () => { Snd.unlock(); Snd.click(); _sg.classList.add('hidden'); haptic(12); };
  if ($('#btnBackHero')) $('#btnBackHero').onclick = goHero;
  if ($('#linkRulesHero')) $('#linkRulesHero').onclick = (e)=>{ e.preventDefault(); $('#modalRules').classList.remove('hidden'); };
  if ($('#btnBackToHero')) $('#btnBackToHero').onclick = goHero;

  // Menu (les deux versions hero+menu utilisent les mêmes handlers)
  const bindMode = (id, kind) => {
    const el = document.getElementById(id);
    const el2 = document.getElementById(id+'2');
    const h = () => { setupKind = kind; renderSetup(); showScreen('setup'); };
    if (el) el.onclick = h;
    if (el2) el2.onclick = h;
  };
  bindMode('btnAi', 'ai');
  bindMode('btnLocal', 'local');
  bindMode('btnSim', 'sim');
  bindMode('btnCreate', 'online');
  const j1 = $('#btnJoinShow'), j2 = $('#btnJoinShow2');
  const toggleJoin = () => {
    const box = $('#joinBox'); if (!box) return;
    // joinBox est dans le menu, on s'assure d'être sur le menu
    if (document.getElementById('screen-menu').classList.contains('hidden')) showScreen('menu');
    box.classList.toggle('hidden');
    $('#joinError').textContent = '';
    setTimeout(()=>{ const i=$('#joinCode'); if(i) i.focus(); }, 50);
  };
  if (j1) j1.onclick = toggleJoin;
  if (j2) j2.onclick = toggleJoin;
  if ($('#btnJoin')) $('#btnJoin').onclick = () => { mode = 'online'; hotseat = false; joinOnline($('#joinCode').value, false); };
  const jc = $('#joinCode'); if (jc) jc.addEventListener('keydown', e => { if (e.key === 'Enter') $('#btnJoin').click(); });

  $('#btnBackMenu').onclick = () => showScreen('menu');
  $('#btnStart').onclick = () => {
    if (setupKind === 'ai') startAiGame();
    else if (setupKind === 'online') { mode = 'online'; hotseat = false; createOnline(); }
    else if (setupKind === 'sim') startSim();
    else startLocal();
  };
  $('#aiCount').querySelectorAll('button').forEach(b => {
    b.onclick = () => {
      aiCount = +b.dataset.n;
      $('#aiCount').querySelectorAll('button').forEach(x => x.classList.toggle('sel', x === b));
      renderSetup();
    };
  });
  document.querySelectorAll('#aiLevel button').forEach(b=>{
    b.onclick=()=>{
      aiLevel=b.dataset.lvl;
      try{ localStorage.setItem('syro_aiLevel', aiLevel); }catch(e){}
      document.querySelectorAll('#aiLevel button').forEach(x=> x.classList.toggle('sel', x===b));
      const desc={easy:'😊 Facile joue au hasard — idéal pour apprendre.', normal:'😐 Normal cherche à rentrer et manger, sans voir trop loin.', hard:'😈 Difficile voit 2 coups devant : il punit si tu t\'exposes et bloque près de ta maison.'};
      const h=document.getElementById('aiLevelHint'); if(h) h.textContent=desc[aiLevel];
    };
  });
  $('#simCount').querySelectorAll('button').forEach(b => {
    b.onclick = () => {
      simCount = +b.dataset.n;
      $('#simCount').querySelectorAll('button').forEach(x => x.classList.toggle('sel', x === b));
      renderSetup();
    };
  });
  $('#localCount').querySelectorAll('button').forEach(b => {
    b.onclick = () => {
      localCount = +b.dataset.n;
      $('#localCount').querySelectorAll('button').forEach(x => x.classList.toggle('sel', x === b));
      renderSetup();
    };
  });
  $('#onlineCount').querySelectorAll('button').forEach(b => {
    b.onclick = () => {
      onlineCount = +b.dataset.n;
      $('#onlineCount').querySelectorAll('button').forEach(x => x.classList.toggle('sel', x === b));
      renderSetup();
    };
  });

  $('#btnCopy').onclick = async () => {
    const inp = $('#lobbyLink');
    try { await navigator.clipboard.writeText(inp.value); } catch (e) { inp.select(); document.execCommand('copy'); }
    toast('Lien copié !');
  };
  $('#btnHostStart').onclick = async () => {
    if (!room || !room.code) return;
    const r = await postAction({ type: 'start' });
    if (r && r.error) toast(r.error);
    else if (r) applyServer(r, false);
  };
  $('#btnLeaveLobby').onclick = () => {
    if (!confirm('Quitter le salon ?')) return;
    quitGame();
  };
/* ---------- plein écran plateau ---------- */
const btnFs = $('#btnFs');
if(btnFs){
  btnFs.onclick = () => {
    const g = document.getElementById('screen-game');
    const on = !g.classList.contains('fs');
    g.classList.toggle('fs', on);
    btnFs.textContent = on ? '⛶ Réduire' : '⛶ Plein écran';
    if(on && document.documentElement.requestFullscreen){
      document.documentElement.requestFullscreen().catch(()=>{});
    } else if(!on && document.fullscreenElement && document.exitFullscreen){
      document.exitFullscreen().catch(()=>{});
    }
    setTimeout(()=>{ if(G) { try{ renderDice(); syncPawns(); }catch(e){} } }, 60);
  };
  document.addEventListener('keydown', e => { if(e.key==='Escape' && g_fsActive()) btnFs.click(); });
  function g_fsActive(){ return document.getElementById('screen-game').classList.contains('fs'); }
}
  $('#btnLeave').onclick = () => {
    if (mode === 'online' && !confirm('Quitter la partie ?')) return;
    quitGame();
  };

  const simBtn=$('#simPauseBtn'); if(simBtn) simBtn.onclick = () => setSimPaused(!simPaused);
  $('#die0').onclick = () => onDieClick(0);
  $('#die1').onclick = () => onDieClick(1);
  // Accessibilité : les dés sont utilisables au clavier (Tab + Entrée/Espace)
  [$('#die0'), $('#die1')].forEach((el, i) => {
    if (!el) return;
    el.setAttribute('tabindex', '0');
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', 'Dé ' + (i + 1) + ' — appuyer pour lancer');
    el.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
        ev.preventDefault(); ev.stopPropagation();
        onDieClick(i);
      }
    });
  });
  $('#diceHint').onclick = () => {
    if (!G || busy()) return;
    if (G.phase === 'roll' && canAct()) doRoll();
  };
  $('#finishBtn').onclick = doFinish;

  const openRules = () => $('#modalRules').classList.remove('hidden');
  ['#btnRules', '#btnRules2', '#btnRules3'].forEach(s => { $(s).onclick = openRules; });
  $('#btnCloseRules').onclick = () => $('#modalRules').classList.add('hidden');
  $('#modalRules').onclick = (e) => { if (e.target.id === 'modalRules') $('#modalRules').classList.add('hidden'); };

  $('#btnReplay').onclick = async () => {
    $('#modalOver').classList.add('hidden');
    overShown = false;
    if (mode === 'local') startLocal();
    else if (mode === 'ai') startAiGame();
    else if (mode === 'sim') startSim();
    else {
      const resp = await postAction({ type: 'restart' });
      if (resp.error) { toast(resp.error); return; }
      applyServer(resp, false);
      if (!started) { showScreen('lobby'); renderLobby(); }
    }
  };
  $('#btnOverMenu').onclick = () => {
    $('#modalOver').classList.add('hidden');
    if (mode === 'online') quitOnlineToHome();
    else showScreen('hero');
  };

  function goHome(){
    showScreen('hero');
  }
  // Nav header neuve v2026-11-23
  const navShop = document.getElementById('btnNavShop'); if(navShop) navShop.onclick=()=> showScreen('shop');
  const brandHome = document.getElementById('brandHome'); if(brandHome) brandHome.onclick=()=> goHome();
  const heroShop = document.getElementById('heroShopBtn'); if(heroShop) heroShop.onclick=()=> showScreen('shop');
  const shopBack = document.getElementById('btnShopBack'); if(shopBack) shopBack.onclick=()=> goHome();
  const dashPlay = document.getElementById('dashPlay'); if(dashPlay) dashPlay.onclick=()=> showScreen('menu');
  const dashOnline = document.getElementById('dashOnline'); if(dashOnline) dashOnline.onclick=()=> { setupKind='online'; renderSetup(); showScreen('setup'); };
  const dashBot = document.getElementById('dashBot'); if(dashBot) dashBot.onclick=()=> { setupKind='ai'; renderSetup(); showScreen('setup'); };
  const dashShop = document.getElementById('dashShop'); if(dashShop) dashShop.onclick=()=> showScreen('shop');
  // pseudo supprimé — sans compte
  const btnPlayGuest=document.getElementById('btnPlayGuest'); if(btnPlayGuest) btnPlayGuest.onclick=()=> showScreen('pick');
  const pickBack=document.getElementById('pickBack'); if(pickBack) pickBack.onclick=()=> showScreen('hero');
  document.querySelectorAll('[data-game]').forEach(b=> b.onclick=()=>{
    if (b.dataset.game === 'spades') { if (window.SpadesUI) window.SpadesUI.open(); else showScreen('hero'); }
    else showScreen('menu');
  });
  const dashBoardBtn = document.getElementById('dashBoard'); if(dashBoardBtn) dashBoardBtn.onclick=()=> { _shopCat='plateau'; showScreen('shop'); };
  const dashSettings = document.getElementById('dashSettings'); if(dashSettings) dashSettings.onclick=()=> showScreen('auth');
  document.querySelectorAll('#shopTabs button').forEach(b=> b.onclick=()=>{ _shopCat=b.dataset.cat; renderShop(); });
  document.querySelectorAll('#themePick button').forEach(b=> b.onclick=()=>{ applyThemePack(b.dataset.theme); renderSetup(); toast('Thème '+b.dataset.theme+' ✓'); });
  renderClubPick();
  const btnSound = document.getElementById('btnSound'); if(btnSound) btnSound.onclick=()=>{
    const isOff=document.documentElement.dataset.sound==='off';
    if(isOff){ delete document.documentElement.dataset.sound; localStorage.setItem('syro_sound','on'); btnSound.textContent='🔊'; toast('Son activé'); Snd.unlock(); Snd.click(); }
    else { document.documentElement.dataset.sound='off'; localStorage.setItem('syro_sound','off'); btnSound.textContent='🔇'; toast('Son coupé'); }
  };
  // Online ping tracker
  const _origPost = window.postAction; // will be defined later, wrap applyServer instead
  // hook fetch for ping
  const _fetchOrig = window.fetch;
  if(_fetchOrig){
    const origFetch=window.fetch;
    window.fetch = async function(u,o){
      const s=Date.now();
      const r=await origFetch(u,o);
      try{ if(String(u).includes('/api/rooms')) trackPing(s); }catch(e){}
      return r;
    };
  }

  // Palier 2 — Auth SYRO (onglets premium)
  let authMode = 'login';
  function setAuthMode(m){
    authMode = m;
    document.querySelectorAll('.auth-tab').forEach(b=> b.classList.toggle('active', b.dataset.tab===m));
    const hint = document.getElementById('authTabHint');
    const btn = document.getElementById('btnAuthPrimary');
    const sw = document.getElementById('authSwitchHint');
    if(m==='login'){
      if(hint) hint.textContent='Déjà un compte ? Connecte-toi pour retrouver ton XP.';
      if(btn) btn.textContent='Se connecter →';
      if(sw) sw.innerHTML='Pas encore de compte ? <a href=\"#\" id=\"linkToSignup\">Créer un compte</a>';
    } else {
      if(hint) hint.textContent='Nouveau chez SYRO ? Crée ton compte — ton XP invité sera gardé.';
      if(btn) btn.textContent='Créer mon compte →';
      if(sw) sw.innerHTML='Déjà un compte ? <a href=\"#\" id=\"linkToLogin\">Se connecter</a>';
    }
    // rebind links
    const l1=document.getElementById('linkToSignup'); if(l1) l1.onclick=(e)=>{e.preventDefault(); setAuthMode('signup');};
    const l2=document.getElementById('linkToLogin'); if(l2) l2.onclick=(e)=>{e.preventDefault(); setAuthMode('login');};
    const err=document.getElementById('authError'); if(err) err.textContent='';
  }
  document.querySelectorAll('.auth-tab').forEach(b=> b.onclick=()=> setAuthMode(b.dataset.tab));
  // init
  setAuthMode('login');
  const doAuth = async ()=>{
    const email = document.getElementById('authEmail')?.value.trim();
    const pass = document.getElementById('authPassword')?.value.trim();
    const errEl = document.getElementById('authError');
    if(errEl) errEl.textContent='';
    if(!email || !pass){ if(errEl) errEl.textContent='Email + mot de passe requis (6 car. min)'; return; }
    const btn = document.getElementById('btnAuthPrimary');
    if(btn) btn.disabled=true;
    if(errEl) errEl.textContent='Chargement...';
    try{
      if(authMode==='login') await SyroAuth.signInEmail(email, pass);
      else await SyroAuth.signUpEmail(email, pass);
      if(errEl) errEl.textContent='';
      toast(authMode==='login'?'Connecté ✓':'Compte créé ✓ — XP gardé');
      if(window.SyroAuth && SyroAuth.renderAuthState) SyroAuth.renderAuthState();
    }catch(e){
      const msg = (window.SyroAuth && SyroAuth.friendlyError) ? SyroAuth.friendlyError(e) : (e.message||'Erreur');
      if(errEl) errEl.textContent = msg;
    }finally{
      if(btn) btn.disabled=false;
    }
  };
  if($('#btnAuthPrimary')) $('#btnAuthPrimary').onclick = doAuth;
  if($('#btnGoMenu')) $('#btnGoMenu').onclick = ()=> showScreen('menu');
  if($('#btnLogout')) $('#btnLogout').onclick = async ()=>{ await SyroAuth.signOut(); toast('Déconnecté'); };
  // Enter key
  ['authEmail','authPassword'].forEach(id=>{
    const el=document.getElementById(id);
    if(el) el.addEventListener('keydown', e=>{ if(e.key==='Enter') doAuth(); });
  });

  $('#board').addEventListener('click', () => hideMini());
  document.addEventListener('click', () => Snd.unlock(), { passive: true });
  /* SYRO 2026-11-27 : le son ne doit plus « disparaître ».
     Chrome/Safari suspendent l'audio dès qu'on change d'onglet ou avant
     le premier geste : on réveille l'AudioContext à chaque interaction
     et au retour sur l'onglet. */
  document.addEventListener('pointerdown', () => { Snd.unlock(); setTimeout(checkAudioGate, 150); }, { passive: true });
  document.addEventListener('touchstart', () => { Snd.unlock(); setTimeout(checkAudioGate, 150); }, { passive: true });
  document.addEventListener('keydown', () => { Snd.unlock(); setTimeout(checkAudioGate, 150); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    Snd.unlock();
    /* Retour d'une autre app / écran verrouillé (surtout iOS) :
       si le contexte ne revient pas « running », on le recrée après 400 ms.
       Le prochain appui du joueur le débloque définitivement. */
    setTimeout(() => {
      try {
        const st = Snd.state ? Snd.state() : 'none';
        if (st !== 'running' && st !== 'none') Snd.revive();
        setTimeout(checkAudioGate, 600);
      } catch (e) {}
    }, 400);
  });
}

async function init() {
  document.title = 'SYRO GAMES — Ludo à 2 ou 4 joueurs (' + APP_VERSION + ')';
  buildBoard();
  bind();
  /* Chronique : ouverte sur grand écran, repliée sur mobile
     (elle duplique les notes affichées dans la case du joueur). */
  try {
    const lw = document.getElementById('logWrap');
    if (lw) lw.open = window.innerWidth > 900;
  } catch (e) {}
  // init boutique (sans compte)
  if(window.SyroAuth) { SyroAuth.init(); setTimeout(()=>{ try{ applySkinsToBoard(); }catch(e){} }, 400); }
  /* backend de partie en ligne : Firebase si configuré, sinon le serveur (Arena) */
  Backend = LudoBackends.pick({
    engine: Ludo,
    config: window.FIREBASE_CONFIG || null,
    fetchFn: (u, o) => fetch(u, o),
    loadFirestore: async (cfg) => {
      const appMod = await import('https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js');
      const fsMod = await import('https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js');
      const app = appMod.initializeApp(cfg);
      /* SYRO 2026-11-27 : session ANONYME (invisible pour le joueur).
         Elle sert uniquement à ce que Firestore sache qui écrit :
         les règles n'autorisent une salle qu'aux joueurs assis dedans. */
      let uid = null;
      try {
        const authMod = await import('https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js');
        const auth = authMod.getAuth(app);
        const cred = auth.currentUser
          ? { user: auth.currentUser }
          : await authMod.signInAnonymously(auth);
        uid = (cred && cred.user && cred.user.uid) || null;
        window.__SYRO_UID__ = uid;
      } catch (e) {
        console.warn('[SYRO] Connexion anonyme indisponible (active « Anonyme » dans Firebase Auth) :',
          (e && e.code) || e);
      }
      return { db: fsMod.getFirestore(app), api: fsMod, uid };
    }
  });
  /* Diagnostic audio : taper  __SYRO_AUDIO__()  dans la console du navigateur */
  window.__SYRO_AUDIO__ = () => ({
    state: (Snd && Snd.state) ? Snd.state() : 'n/a',
    muted: document.documentElement.dataset.sound === 'off',
    pack: (window.SyroAuth && SyroAuth.getEq ? (SyroAuth.getEq() || {}).sound : null) || 'sound_foot',
    blocked: document.documentElement.dataset.audioBlocked === '1'
  });
  window.__LUDO_TEST__ = () => ({
    mode, phase: G && G.phase, turn: G && G.turn, over: G && G.over,
    dice: G && G.dice.slice(), logLen: G && G.log.length,
    selectedDie, you, current: G && Ludo.currentColor(G),
    ranks: G && G.ranks.slice(),
    legalLen: [(legal[0] || []).length, (legal[1] || []).length],
    sumLen: (legal.sum || []).length,
    bwdLen: (legal[0] || []).concat(legal[1] || []).filter(m => m.type === 'bwd').length,
    dieUsed: G && G.dieUsed.slice()
  });
  /* test uniquement : fabrique un état pour valider l'interface */
  window.__LUDO_TEST__SET__ = (mut) => {
    if (!G) return;
    clearAuto();
    const old = JSON.parse(JSON.stringify(G));
    mut(G);
    G.rev++;
    commitState(G, null, true, old);
  };
  const params = new URLSearchParams(location.search);
  const rc = params.get('room');
  if (rc) {
    mode = 'online'; hotseat = false;
    const jc = $('#joinCode'); if (jc) jc.value = rc;
    try { await joinOnline(rc, true); }
    catch (e) { reportError('Reprise : ' + ((e && e.message) || e)); }
    /* Échec de reprise : on dit POURQUOI au lieu de retomber à l'accueil */
    if (!room.code) {
      reportError('Reprise impossible pour la partie ' + rc +
        ' — ' + (window.__SYRO_LASTJOIN__ || 'raison inconnue') +
        '. Ouvre à nouveau le lien reçu, ou demande à ton ami de renvoyer le code.');
    }
    return;
  }
  // Accueil direct (sans compte)
  /* Une partie locale/IA a-t-elle été interrompue par un refresh ?
     → reprise AUTOMATIQUE : on retombe directement sur le plateau. */
  const _saved = readLocalGame();
  if (_saved) {
    try {
      resumeLocalGame();
    } catch (e) {
      reportError('Reprise automatique : ' + ((e && e.message) || e));
      setTimeout(() => showScreen('hero'), 50);
    }
  } else {
    setTimeout(() => showScreen('hero'), 200);
  }
  setTimeout(offerResume, 400);
  /* apres un refresh, l'audio est bloque jusqu'au premier geste */
  setTimeout(checkAudioGate, 900);
  /* precharge le cri Tom : sinon le 1er manger peut arriver avant le buffer */
  try { Snd.unlock(); } catch (e) {}

  // FLUIDITÉ : si l'utilisateur revient sur l'onglet, on re-sync sans refresh manuel
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && mode === 'online' && room.code) {
      // le watch Firestore/HTTP se recharge seul, mais on force un getState pour les vieux onglets en arrière-plan
      Backend.getState(room.code, room.token).then(r=>{ if(r && !r.error) applyServer(r,false); }).catch(()=>{});
    }
  });
  // Si l'utilisateur efface le ?room à la main ou fait retour navigateur
  window.addEventListener('popstate', () => {
    const p = new URLSearchParams(location.search).get('room');
    if (!p && mode === 'online' && !document.querySelector('#screen-game').classList.contains('hidden')) {
      stopWatch();
      room = { code:null, token:null };
    }
  });
  // Fluidité online : filet de sécurité anti-blocage + barre état
  // SYRO 2026-11-27 : on ne se fie plus à navigator.onLine (souvent faux sur mobile)
  // et on ne sonde pas pendant une animation ni juste après une action (anti-clignotement).
  let _onlineWatchdog=null, _lastWatchRestart=0, _syncFails=0, _stallRev=-1, _stallSince=0, _stallWarned=false, _animStuck=0;
  function startOnlineWatchdog(){
    if(_onlineWatchdog) clearInterval(_onlineWatchdog);
    _syncFails=0; _stallRev=-1; _stallSince=Date.now(); _stallWarned=false; _animStuck=0;
    _onlineWatchdog=setInterval(async()=>{
      if(mode!=='online' || !room.code) return;
      if(document.visibilityState==='hidden') return;
      /* Une animation qui ne se termine pas ne doit plus geler la synchro :
         au bout de 4 s on la coupe et on laisse l'état du serveur reprendre. */
      if(busy()){
        if(!_animStuck) _animStuck = Date.now();
        else if(Date.now() - _animStuck > 4000){
          animating = false; rollAnim = false; queuedCommit = null; _animStuck = 0;
        } else return;
      } else _animStuck = 0;
      try{
        const s=Date.now();
        const r=await Backend.getState(room.code, room.token);
        if(r && !r.error){
          /* Si le serveur a une révision différente, il fait FOI : on applique
             même si une animation est en cours (c'était la cause du « je dois
             rafraîchir pour voir le coup de l'adversaire »). */
          const serverRev = r.state ? r.state.rev : null;
          if(!G || (serverRev != null && serverRev !== G.rev)){
            animating = false; rollAnim = false; queuedCommit = null;
          }
          applyServer(r, false); trackPing(s); _syncFails=0;
          if (G && !G.over && started) {
            if (!canAct()) {
              if (G.rev !== _stallRev) { _stallRev = G.rev; _stallSince = Date.now(); _stallWarned = false; }
              else if (!_stallWarned && Date.now() - _stallSince > 45000) {
                _stallWarned = true;
                toast('⏳ Ton ami ne répond pas depuis 45 s');
              }
            } else { _stallRev = G.rev; _stallSince = Date.now(); _stallWarned = false; }
          }
        }
        else if(r && r.error){ _syncFails++; updateOnlineBar(false); }
      }catch(e){ _syncFails++; updateOnlineBar(false); }
      if(_syncFails===3) toast('📶 Synchronisation difficile — vérifie ta connexion');
      /* Écoute temps réel muette depuis 8 s ? On la relance (au plus toutes les 20 s).
         Firestore peut laisser un listener mort après une coupure réseau : c'est
         une des causes du « l'autre a joué mais je vois encore mon tour ». */
      if (Date.now() - lastSnapAt > 8000 && Date.now() - _lastWatchRestart > 20000) {
        _lastWatchRestart = Date.now();
        try { startWatch(); } catch (e) {}
      }
    }, 1500);
  }
  const _origStartWatch = startWatch;
  startWatch = async function(){ lastSnapAt = Date.now(); const r=await _origStartWatch.apply(this, arguments); updateOnlineBar(navigator.onLine!==false); startOnlineWatchdog(); return r; };
  const _origStopWatch = stopWatch;
  stopWatch = function(){ if(_onlineWatchdog){ clearInterval(_onlineWatchdog); _onlineWatchdog=null; } updateOnlineBar(true); return _origStopWatch.apply(this, arguments); };
  window.addEventListener('online', ()=> updateOnlineBar(true));
  window.addEventListener('offline', ()=> updateOnlineBar(false));
  // PWA : save beforeinstallprompt
  let _deferredPrompt=null;
  window.addEventListener('beforeinstallprompt', e=>{ e.preventDefault(); _deferredPrompt=e; });
}
init().catch(e => reportError('Demarrage : ' + ((e && e.message) || e)));

/* ---------- sélection du club (thème foot) ---------- */
function isFootTheme(){
  try{ return SyroAuth.getEq().board==='board_foot'; }catch(e){ return document.documentElement.dataset.boardSkin==='board_foot'; }
}
function renderClubPick(){
  const box=document.getElementById('clubPick');
  const block=document.getElementById('clubBlock');
  if(!box||!block) return;
  const on = isFootTheme();
  block.classList.toggle('hidden', !on);
  if(!on) return;
  const chips = [{code:'random',name:'AU HASARD'}, ...FOOT_CLUBS];
  box.innerHTML = chips.map(c=>{
    const sel = (myClub===c.code) ? 'sel' : '';
    if(c.code==='random'){
      return '<button class="club-chip random '+sel+'" data-club="random"><span class="rnd">🎲</span><span>'+c.name+'</span></button>';
    }
    return '<button class="club-chip '+sel+'" data-club="'+c.code+'">'
      + '<img src="img/crests/'+c.code+'.webp" alt="'+c.name+'"><span>'+c.name+'</span></button>';
  }).join('');
  box.querySelectorAll('[data-club]').forEach(b=> b.onclick=()=>{
    myClub=b.dataset.club;
    try{ localStorage.setItem('syro_foot_club', myClub); }catch(e){}
    footPick = pickFootClubs();
    try{ buildBoard(); if(G) syncPawns(); }catch(e){}
    renderClubPick();
    haptic(12);
    const nm=(FOOT_CLUBS.find(x=>x.code===myClub)||{}).name;
    toast(myClub==='random' ? 'Clubs tirés au hasard' : 'Ton club : ' + nm);
  });
}
try{ const saved=localStorage.getItem('syro_foot_club'); if(saved) myClub=saved; }catch(e){}
