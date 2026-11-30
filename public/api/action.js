/* ============================================================
   /api/action — ARBITRE AUTORITAIRE (Vercel serverless, Node)
   ------------------------------------------------------------
   Le navigateur n'écrit plus l'état du jeu : il envoie seulement
   « je lance » ou « je joue ce pion ». Cette fonction :
     1. vérifie le jeton de siège (SHA-256 vs seats[i].tokenHash) ;
     2. lit la salle dans Firestore (droits admin, contourne les règles) ;
     3. applique engine.js (les mêmes règles que le client) ;
     4. réécrit l'état.
   Les dés sont donc tirés ICI (crypto.randomInt), jamais dans le
   navigateur du joueur.

   Variable d'environnement requise (Vercel → Settings → Environment) :
     FIREBASE_SA_JSON = le JSON du compte de service Firebase
   Sans elle, la fonction répond 501 et le client retombe sur l'ancien
   fonctionnement (le jeu reste jouable pendant la migration).
   ============================================================ */
'use strict';
const crypto = require('crypto');
const engine = require('../engine.js');

const PROJECT = process.env.FIREBASE_PROJECT_ID || 'ludo-yriex-zbv338';
const FS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const SCOPE = 'https://www.googleapis.com/auth/datastore';

let _tok = null, _tokExp = 0, _sa = null;

function b64u(input) {
  return Buffer.from(input).toString('base64')
    .replace(/=+$/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function serviceAccount() {
  if (_sa !== null) return _sa;
  const raw = process.env.FIREBASE_SA_JSON;
  if (!raw) { _sa = false; return false; }
  /* La variable contient le JSON tel quel : les \n de la clé privée sont
     DÉJÀ échappés dans la chaîne. Il ne faut donc surtout pas les remplacer
     (ça produisait un JSON invalide). On tente le parse direct, puis une
     version « unescape » seulement si le premier échoue. */
  try {
    _sa = JSON.parse(raw);
  } catch (e1) {
    try { _sa = JSON.parse(raw.replace(/\\n/g, '\n')); } catch (e2) { _sa = false; }
  }
  return _sa;
}
async function adminToken() {
  if (_tok && Date.now() < _tokExp - 60000) return _tok;
  const sa = serviceAccount();
  if (!sa) return null;
  const now = Math.floor(Date.now() / 1000);
  const claim = {
    iss: sa.client_email, scope: SCOPE, aud: 'https://oauth2.googleapis.com/token',
    iat: now, exp: now + 3600
  };
  const signingInput = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64u(JSON.stringify(claim));
  const sig = crypto.createSign('RSA-SHA256').update(signingInput).sign(sa.private_key);
  const jwt = signingInput + '.' + b64u(sig);
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=' + encodeURIComponent(jwt)
  });
  if (!res.ok) throw new Error('auth admin : ' + res.status);
  const j = await res.json();
  _tok = j.access_token;
  _tokExp = Date.now() + (j.expires_in || 3600) * 1000;
  return _tok;
}

/* ---------- conversion JSON <-> Firestore REST ---------- */
function toFS(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFS) } };
  const fields = {};
  Object.keys(v).forEach(k => { fields[k] = toFS(v[k]); });
  return { mapValue: { fields } };
}
function fromFS(f) {
  if (!f) return null;
  if ('nullValue' in f) return null;
  if ('booleanValue' in f) return f.booleanValue;
  if ('integerValue' in f) return Number(f.integerValue);
  if ('doubleValue' in f) return Number(f.doubleValue);
  if ('stringValue' in f) return f.stringValue;
  if ('timestampValue' in f) return f.timestampValue;
  if ('arrayValue' in f) return (f.arrayValue.values || []).map(fromFS);
  if ('mapValue' in f) {
    const o = {};
    Object.keys(f.mapValue.fields || {}).forEach(k => { o[k] = fromFS(f.mapValue.fields[k]); });
    return o;
  }
  return null;
}
function docToObj(doc) {
  const o = { _updateTime: doc.updateTime };
  Object.keys(doc.fields || {}).forEach(k => { o[k] = fromFS(doc.fields[k]); });
  return o;
}

async function getRoom(code, token) {
  const res = await fetch(`${FS}/rooms/${encodeURIComponent(code)}`, {
    headers: { Authorization: 'Bearer ' + token }
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('Firestore GET ' + res.status);
  return docToObj(await res.json());
}
async function writeRoom(code, room, token) {
  const fields = {};
  ['state', 'seats', 'names', 'started', 'updatedAt', 'createdAt', 'max'].forEach(k => {
    if (room[k] !== undefined) fields[k] = toFS(room[k]);
  });
  const mask = Object.keys(fields).map(k => 'updateMask.fieldPaths=' + k).join('&');
  const res = await fetch(`${FS}/rooms/${encodeURIComponent(code)}?${mask}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields })
  });
  if (!res.ok) throw new Error('Firestore PATCH ' + res.status + ' ' + (await res.text()).slice(0, 200));
}

function hashToken(t) {
  return crypto.createHash('sha256').update(String(t)).digest('hex');
}
function seatOf(room, tokenHash) {
  const seats = Array.isArray(room.seats) ? room.seats : [];
  for (let i = 0; i < seats.length; i++) {
    if (seats[i] && seats[i].tokenHash === tokenHash) return i;
  }
  return -1;
}
function publicState(room, seat) {
  const you = seat >= 0 ? { seat, color: room.state.players[seat].color } : null;
  let legal = { 0: [], 1: [], sum: [] };
  const started = !!room.started;
  if (you && started && room.state.phase === 'move' &&
      engine.currentColor(room.state) === you.color) {
    legal = {
      0: engine.movesForDie(room.state, 0),
      1: engine.movesForDie(room.state, 1),
      sum: engine.movesForSum(room.state)
    };
  }
  return {
    state: room.state, legal, you, started, names: room.names,
    seats: room.state.players.map((p, i) => ({ seat: i, color: p.color, joined: !!(room.seats && room.seats[i]) }))
  };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'Méthode non autorisée.' }); return; }
  const sa = serviceAccount();
  if (!sa) {
    res.status(501).json({
      error: 'not-configured',
      /* diagnostic temporaire : noms des variables vues par la fonction */
});
    return;
  }

  try {
    const body = typeof req.body === 'object' && req.body ? req.body : JSON.parse(req.body || '{}');
    const code = String(body.code || '').toUpperCase();
    const token = String(body.token || '');
    const action = body.action || {};
    if (!code || !token) { res.status(400).json({ error: 'Requête incomplète.' }); return; }

    const at = await adminToken();
    const room = await getRoom(code, at);
    if (!room) { res.status(404).json({ error: 'Partie introuvable.' }); return; }

    const seat = seatOf(room, hashToken(token));
    if (seat < 0) { res.status(403).json({ error: 'Token invalide.' }); return; }

    let st = room.state;
    const me = st.players[seat].color;
    let r = { ok: true };

    if (action.type === 'roll') {
      if (engine.currentColor(st) !== me) { res.status(400).json({ error: "Ce n'est pas à vous de jouer." }); return; }
      if (st.phase !== 'roll') { res.status(400).json({ error: 'Lancez les dés d\'abord.' }); return; }
      /* Tirage ICI : crypto.randomInt (CSPRNG du serveur), jamais dans le
         navigateur du joueur. Chaque appel de rng() = une face. */
      r = engine.actionRoll(st, () => crypto.randomInt(0, 1 << 30) / (1 << 30));
    } else if (action.type === 'move') {
      if (engine.currentColor(st) !== me) { res.status(400).json({ error: "Ce n'est pas à vous de jouer." }); return; }
      if (st.phase !== 'move') { res.status(400).json({ error: 'Lancez les dés d\'abord.' }); return; }
      r = engine.actionMove(st, action.pawn, action.to, action.die);
    } else if (action.type === 'color') {
      if (room.started) { res.status(400).json({ error: 'La partie a deja commence.' }); return; }
      if (!engine.COLORS.includes(action.color)) { res.status(400).json({ error: 'Couleur inconnue.' }); return; }
      const colors = st.players.map((p, i) => i === seat ? action.color : p.color);
      if (new Set(colors).size !== colors.length) { res.status(400).json({ error: 'Cette couleur est deja prise.' }); return; }
      st = engine.createGame(colors);
      room.state = st;
    } else if (action.type === 'start') {
      if (seat !== 0) { res.status(403).json({ error: "Seul l'hôte lance la partie." }); return; }
      room.started = true;
    } else if (action.type === 'restart') {
      st = engine.createGame(st.players.map(p => p.color));
      room.state = st;
      room.started = false;
    } else if (action.type === 'finish') {
      if (st.ranks.length === 0 && engine.currentColor(st) !== me) {
        res.status(403).json({ error: "Ce n'est pas à vous de jouer." }); return;
      }
      r = engine.finishNow(st);
    } else {
      res.status(400).json({ error: 'Action inconnue.' }); return;
    }

    if (r && r.error) { res.status(400).json({ error: r.error }); return; }

    room.state = st;
    room.updatedAt = Date.now();
    await writeRoom(code, room, at);
    res.status(200).json(publicState(room, seat));
  } catch (e) {
    res.status(500).json({ error: 'Erreur serveur : ' + ((e && e.message) || e) });
  }
};
