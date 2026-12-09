# 🎲 Ludo — Documentation complète du projet

> **Document de cession destiné à un développeur** (et aux porteurs du projet).
> Il raconte le parcours complet : de quoi ça marche, comment c'est construit,
> quelles règles sont implémentées (et pourquoi), et **comment modifier le
> projet** sans casser le reste.
>
> Dernière mise à jour : 20 novembre 2026 — **v2026-11-24 Vercel unique + fix plateau haut** — boutique 100% gratuite + Tom scream + capture séquentielle + choix clamp + Vercel seul + miniChoice flip
> (site https://syro-ludo.vercel.app en v2026-11-24, GitHub Pages `gh-pages` supprimé — 404 volontaire, `syro-store.js` sans Supabase).

---

##1. Présentation

**Un jeu de Ludo (type Parchís) jouable dans un navigateur**, en français,
avec des **règles maison** précises (voir §6). Deux dés par jet, décisions du
joueur à chaque étape, mode multijoueur en ligne, partie contre l'ordinateur,
classement complet à la fin (1er, 2e, 3e, dernier) et **bilan des captures**
(le plus violent / le plus violenté).

**Stack : zéro framework, zéro build.** Du JavaScript vanilla, un SVG pour le
plateau, un serveur Node minimal pour le multijoueur local (et Firebase en
option). Tout se modifie avec un éditeur de texte, on recharge la page.

| Partie | Technologie |
|---|---|
| Interface | HTML + CSS + JavaScript vanilla (SPA4 écrans) |
| Plateau | SVG généré à la volée (`buildBoard`) |
| Moteur de jeu | `engine.js` — pur, sans DOM, testable sous Node |
| Multijoueur | Serveur Node (API REST + fichiers statiques) **ou** Firebase |
| Sons | WebAudio synthétisé (`Snd` — aucun fichier audio) |
| Tests | Node (moteur + backends) + JSDOM (bout en bout) |

---

##2. Démarrage rapide

```bash
# lancer le serveur (port3000 par défaut, variable PORT)
cd ludo && node server.js
# → ouvrir http://localhost:3000

# ── les3 suites de tests (tout doit passer) ──
node test.js               # moteur :15 règles/jeu (« Tous les tests passent ✅ »)
node test_backends.js      # API + Firebase factice (« Tous les tests backend passent ✅ »)
cd ../ludotest && node smoke.js   # E2E navigateur (JSDOM) — le serveur doit tourner
```

> Les tests E2E (`smoke.js`) chargent la **vraie page sur le vrai serveur** :
> ils lancent le serveur d'abord. Ils pilotent la page via les crochets de
> test `__LUDO_TEST__()`, `__LUDO_TEST__SET__(fn)` et le flag
> `__LUDO_AUTOPLAY__` (voir §10).

---

##3. Arborescence

```
ludo/
├── DOCUMENTATION.md        ← ce document
├── README.md               ← règles + guide d'hébergement (déploiement)
├── server.js               ← serveur HTTP : fichiers statiques + API salles (≈194 l.)
├── test.js                 ← tests moteur :15 scénarios (≈314 l.)
├── test_backends.js        ← tests de l'API + Firebase factice (≈185 l.)
└── public/
    ├── index.html          ← structure : écrans menu/préparation/lobby/partie, modales (≈163 l.)
    ├── style.css           ← tout le style (plateau, dés, mini-choix, modales…) (≈248 l.)
    ├── engine.js           ← ★ LE MOTEUR : règles pures, sans DOM (≈493 l.)
    ├── app.js              ← ★ L'INTERFACE : rendu, clics, animations, IA, en ligne (≈1237 l.)
    ├── backends.js         ← couche multijoueur : HTTP (défaut) ou Firebase (≈238 l.)
    └── firebase-config.js  ← config Firebase (vide = on utilise le serveur HTTP)

ludotest/
├── smoke.js                ← tests E2E (JSDOM) —≈515 l.
└── node_modules/           ← dépendances de test (jsdom) — hors snapshot
```

**Règle d'or : `engine.js` ne touche jamais au DOM, `app.js` ne contient
jamais de règles de jeu.** Toute logique de Ludo vit dans le moteur ; toute
décision d'affichage dans l'interface. C'est ce qui rend le moteur testable
seul (d'où les15 tests en une seconde).

---

##4. Architecture & flux

```
                 ┌────────────────────────────────────────────┐
                 │                index.html                  │
                 │  écrans : menu → setup → lobby → partie    │
                 └───────────────┬────────────────────────────┘
                                 │ charge
        ┌────────────────────────┼─────────────────────────┐
        │                        │                         │
 ┌──────▼──────┐          ┌──────▼──────┐           ┌──────▼──────┐
 │  engine.js  │◄─────────│   app.js    │──────────►│ backends.js │
 │ règles pures│  appelle │  interface  │  3 modes  │ HTTP ou FB  │
 │ (testées)   │          │ (rendu/clic)│           └──────┬──────┘
 └─────────────┘          └──────┬──────┘                  │
                                 │ mode local/IA    ┌───────▼────────┐
                                 │ (état en mémoire)│   server.js    │
                                 │                  │ statique + API │
                                 │        ┌─────────┤ /api/rooms…    │
                                 │        │ en ligne└────────────────┘
                                 ▼        ▼
                              état G (une seule source de vérité)
```

**Les3 modes de jeu** (tous partagent le même moteur et la même interface) :

| Mode | `mode` | Qui joue | État stocké |
|---|---|---|---|
| **Locale (2 joueurs)** | `'local'` |2 humains sur le même écran (hot-seat) | mémoire du navigateur |
| **Contre l'ordinateur** (2 ou4 joueurs) | `'ai'` |1 humain +1 ou3 IA | mémoire du navigateur |
| **En ligne (2 joueurs)** | `'online'` |2 humains, chacun son navigateur | serveur (ou Firebase) |

- Hot-seat : `you = null`, chaque siège joue à son tour.
- IA : `you` = couleur humaine, `aiColors` = ensemble des couleurs IA.
- En ligne : `room.code` + `room.token` (identifie le siège), état synchronisé
  par `watch` (polling750 ms côté HTTP, `onSnapshot` côté Firebase).

---

##5. Le moteur (`engine.js`)

###5.1 API exportée (ce que `Ludo.*` propose)

| Fonction / constante | Rôle |
|---|---|
| `createGame(colors)` | crée l'état initial (voir §5.2) |
| `actionRoll(state, rng?)` | lance les2 dés → phase `'move'` |
| `actionMove(state, pawn, to, die)` | joue un coup (`die` = `0`, `1` ou `'sum'`) |
| `movesForDie(state, i)` | coups légaux pour le dé i (règle stricte : capture avec un dé seul exige un autre pion pour l'autre dé, `home_retour` inclus) |
| `movesForSum(state)` | coups légaux à la **somme** des2 dés — **uniquement pour capturer** (recul, entrée, sortie_mange) ; sortie de base exclue (`filter capture`) |
| `playableDice(state)` | dés encore jouables |
| `finishNow(state)` | bouton « Terminer » → classement par progression |
| `currentColor(state)` | couleur du joueur au trait |
| `ringIdxOf(color, pos)` | position logique → case absolue (0..51) |
| `intruderInfo(pos) / isIntruderPos(pos)` | décode un pion debout dans un couloir adverse (`{host, cell}` ou `null`) |
| `cellAt / visualCell(color, pos)` | position logique → cellule SVG `[x,y]` |
| `RING, COLORS, INFO, OPPOSITE, SAFE` | géométrie et constantes du plateau |
| `progressScore(player)` | score de progression (pour le classement) |

###5.2 L'état de partie (`state`) — source unique de vérité

```js
{
  players: [ { color:'red', pawns:[-1,-1,-1,-1], rank:null }, … ],
  turn:    0,                 // index du joueur au trait
  phase:   'roll',            // 'roll' → 'move' → ('roll' | 'over')
  dice:    [null, null],      // valeurs du jet courant
  dieUsed: [false, false],    // chaque dé = un déplacement
  sixStreak: 0,               // doubles6 consécutifs (3 = tour perdu)
  eaten:   null,              // index du pion qui a mangé ce tour (verrou)
  turnCaptured: false,        // a mangé pendant ce jet → jet supplémentaire
  turnArrived: false,         // pion rentré → jet supplémentaire
  ranks:   [],                // couleurs classées dans l'ordre d'arrivée
  stats:   { red:{ate:0,lost:0}, … },   // bilan des captures
  log:     ['…'],             // journal (max40 lignes, affiché à droite)
  over:    false,
  rev:     0                  // compteur d'itération (synchro en ligne)
}
```

###5.3 Système de positions — LE point crucial

```
position logique d'un pion :
   -1  = en base
   -2  = LE TROU — case de l'anneau juste derrière sa ligne de départ
 0..50  = l'anneau (52 cases, cercle partagé par les4 couleurs)
 51..56 = la maison (51 = première case intérieure,56 = arrivée)
 -(10×(c+1)+k) = debout dans le COULOIR adverse de la couleur d'index c,
                  case k (1..5) ; ex. couloir du bleu = -41..-45

case absolue (0..51) = (start[color] + pos) % 52     // pour pos ∈ [-2..50]
cellule du couloir   = INFO[host].home[k-1]          // pour un pion piégé
```

```
            CASES DE DÉPART / BOUCHES (anneau52 cases)
   rouge : départ 1 , bouche 51 , trou 0        ⭐=départ 🏠=bouche
   vert  : départ 14, bouche 12 , trou13
   jaune : départ 27, bouche 25 , trou26
   bleu  : départ 40, bouche 38 , trou39

   ORDRE SUR L'ANNEAU (sens horaire) — exemple côté rouge :
        … → [50] → [51 = bouche 🏠] → [0 = TROU] → [1 = départ ⭐] → [2] …
                              │                        │
                    le pion bifurque            un ennemi ici est
                    vers la maison              mangeable en recul de1
```

- **`SAFE` (cases protégées, pas de capture)** = les départs et les cases
  +8 : `{1,9, 14, 22, 27, 35, 40, 48}`. **Les trous (0,13,26,39) ne sont
  PAS protégés** → on peut y manger.
- Le trou n'existe que **pour ta couleur** (les autres y passent normalement) ;
  en position `pos = -2`, `ringIdxOf` renvoie `(start+51)%52`.
- Jamais de `pos =51` dans l'anneau : un recul qui aboutirait sur la case51
  est **mapé en `-2`** (le trou). La maison commence à51 *logique* (intérieure).

###5.4 Rôles des fonctions internes

| Fonction | Rôle |
|---|---|
| `rawMovesFor(state, value)` | génère **tous** les coups pour une valeur de dé : sortie (`out`), avancer (`fwd`), reculer-manger (`bwd`), depuis le trou |
| `movesForDie` | applique les **règles strictes** (verrou du pion qui a mangé, protection des cases SAFE, interdit le recul-capture au dé simple pour un pion seul…) |
| `movesForSum` | captures **avec la somme des2 dés** (recul, entrée, sortie_mange — `filter capture===true`, sortie de base exclue) — autorisées même avec un pion seul car consomme les 2 dés d'un coup |
| `actionMove` | applique le déplacement, gère capture (boucle sur les ennemis sur la case), verrou, arrivée, classement, fin de partie, statistiques |
| `actionRoll` | tire les2 dés, réinitialise les verrous (`eaten`, `turnCaptured`, `turnArrived`) |
| `endTurn` | passe la main — **branches de relance** (double6 / manger / maison) |
| `advance` | joueur suivant (saute les joueurs classés) |
| `finishRemaining` | classe tout le monde par progression (fin manuelle) |

---

##6. Règles implémentées (spécification maison)

> Ce sont les règles **décidées par le projet** (cf. §12 — historique).
> Un développeur doit les respecter : ce ne sont pas les règles officielles
> du Parchís.

1. **Deux dés par jet** ; chaque dé = **un** déplacement ; on choisit **le dé
   puis le pion** ; si un pion a plusieurs coups possibles → mini-choix près
   du pion (libellés : « Avancer (dé3) », « Reculer (dé3) »…).
2. **Sortie au6** : un6 sort un pion de la base (le pion peut ensuite
   enchaîner avec l'autre dé). **Un6 simple ne donne PAS de jet en plus.**
3. **Jets supplémentaires (relance)** sur :
   - le **double6** (3 doubles6 de suite = **tour perdu**) ;
   - **un manger** (capture) ;
   - **une arrivée à la maison** (même le pion qui rentre n'est pas revêtu
     d'obligation de rejouer avec ce pion — le jet suivant est offert).
4. **Recul (en arrière) UNIQUEMENT pour manger** un pion ennemi non protégé ;
   **jamais depuis la maison**. L'anneau est un cercle : le recul peut
   traverser le trou (`pos -2`) — y compris derrière sa propre ligne de
   départ (règle du « trou », validée en jeu).
5. **Règle stricte de capture** (règle maison du projet) :
   - manger avec un dé **seul** n'est possible **que si un autre pion du
     joueur peut encore jouer l'autre dé** ;
   - **pion seul en jeu → pas de manger au dé simple**, y compris `home_retour` (rentrer dans sa maison pour manger l'intrus reste soumis à la règle : il faut un autre pion pour l'autre dé, sinon coup interdit) ;
   - en revanche **la somme des2 dés peut manger** (recul/entrée) si elle
     tombe pile sur l'ennemi — autorisée même avec un pion seul car elle consomme les 2 dés d'un coup — **mais la somme ne permet jamais de sortir de base** (seul un `6` direct sort, pas `4+2=6`).
6. **Après un manger, le pion qui a mangé ne rejoue plus du tout ce tour**
   (verrou `eaten`, déverrouillé au jet suivant).
7. **Cases protégées** (étoiles) : départ et case+8 de chaque couleur →
   impossible d'y atterrir si un pion y est déjà.
8. **Le trou** (case juste avant son départ) est une case **ordinaire et non
   protégée** : un pion qui vient de sortir peut reculer dessus pour manger
   l'ennemi qui s'y trouve (mini-choix « Reculer »), et un pion peut
   s'y arrêter en avançant.
9. **Fin de partie** : la partie continue **tant qu'au moins deux joueurs
   n'ont pas fini** ; dès qu'il n'en reste qu'un seul → il prend la dernière
   place et **la partie s'arrête** (donc à2 joueurs : **un vainqueur suffit** ;
   à4 : on établit2e et3e puis on s'arrête). Le bouton « Terminer » reste
   disponible (classement par progression).
10. **Bilan final** : le modal des résultats affiche le **plus violent**
    (le plus de pions mangés), le **plus violenté** (le plus de pions perdus)
    et un tableau mangés/perdus par couleur (provenance : `state.stats`).
11. **Partie qui continue après la1re victoire** (pour le classement) —
    conséquence directe de la règle9.
12. **Couloir adverse** : quand un pion atterrit (en avant **ou** en
    recul) sur la **bouche** d'un adversaire dont au moins un pion est
    dans son couloir (les5 cases avant sa maison), il peut **entrer dans
    ce couloir et manger** le pion visé sur n'importe laquelle des5
    cases (mini-choix « 🚪 Entrer dans le couloir »). Une fois dedans :
    il s'y déplace (avant jusqu'à la case5, **recul uniquement pour
    manger**), mange les pions du propriétaire qu'il atteint, **ne peut
    en sortir que par un double6** (→ réapparaît sur la bouche + jet
    supplémentaire ; le pion sorti ne rejoue plus ce tour). Le
    propriétaire peut **manger l'intrus** dans son couloir depuis **n'importe où** si `dé == cellule` (téléport en `50+cell` → `home_retour`) : capture normale (retour en base) **soumise à la règle stricte** (il faut un autre pion pour l'autre dé, déduplication avec l'avancée normale déjà proposée).

13. **Lobby en ligne** : chaque joueur écrit son **nom** (affiché dans
    les cartes du lobby/du jeu et dans la bannière du tour) et choisit sa
    **couleur** dans le lobby (tant que rien n'a commencé ; une couleur
    déjà prise est refusée). **Rien ne démarre tout seul** : seul
    l'hôte (siège0) clique « ▶ Lancer la partie » quand les deux sont
    prêts ; « Rejouer » ramène au lobby (l'hôte relancera).
14. **Commentaires hors plateau** : aucun message posé sur le plateau
    (en mobile ils gênaient le clic sur les pions). **Tout** part dans la
    **case du joueur concerné** : le dernier message du journal qui cite
    cette couleur **et** les retours transitoires (erreurs, invites
    «6 ! », recul possible… — ciblés sur la couleur citée, sinon sur le
    joueur courant). Fusion journal + retours par horodatage interne
    (`logNotes` / `toastNotes` + `noteStamp`). La **barre flottante**
    (`#toast`, en haut) ne s'affiche **que hors du jeu** (menu/lobby) —
    il n'y a jamais de plateau à l'écran à ce moment-là.
15. **Badge de couleur** : pastille fixe **en bas à gauche** de l'écran
    (`#myColorBadge`) — en ligne et contre l'ordinateur : **ta couleur**
    (« Ta couleur : Rouge ») ; en local : les **deux** couleurs. Rafraîchi
    par `renderMyColor()` (appelé depuis `showScreen`, `renderChrome` et
    `renderLobby`).
16. **Orientation du plateau** : la **case de départ** de la couleur du
    joueur regarde **toujours le coin bas-gauche de son écran** — le
    plateau pivote (`#board` + `BOARD_ROT` : 🔵0°, 🟡+90°, 🔴-90°,
    🟢180°). Référence : en ligne/IA = **ta couleur** (`you`), en local =
    celle du **joueur1** (un seul écran). Appelé à chaque `renderPanel()`
    (`applyBoardOrientation()`), transition CSS douce, et le mini-choix
    suit via `rotBoardPoint()` (rotation du point du viewBox).

### Choix évidents (simplifications d'interface)

- Clic sur un pion = **menu libellé de tous ses coups** (jamais de refus).
- Un seul dé jouable → sélection automatique ; doubles → dé présélectionné ;
  après un coup, le dé restant se re-sélectionne tout seul.
- Bascule automatique : si le pion cliqué n'est jouable que par l'autre dé.
- **Mode zéro clic** : avec **exactement un seul pion en jeu**, le jeu joue
  les deux dés **tout seul — mais uniquement quand il n'y a aucun choix**.
  **Dès qu'un vrai choix existe, le jeu s'arrête et invite le joueur** :
  - un dé propose ≥2 coups (cas typique : **un6 → sortir un pion OU
    avancer celui qui est en jeu**) → toast « 🎲6 ! À toi de choisir… » ;
  - ou une **capture à la somme** est possible → toast « ♻️ Manger en
    arrière… ».
  *(Implémentation : `humanChoiceNeeded()` / `humanChoiceHint()` /
  `autoStep()` dans `app.js`.)*
- **Les commentaires de coup n'apparaissent plus sur le plateau** (le
  journal reste dans le panneau de droite) ; les messages fonctionnels
  (propositions, invitations) s'affichent en **bas de l'écran** (`.toast`
  en `position:fixed`) pour ne jamais cacher de pions.

### IA (ordinateur)

- `pickAiMove()` choisit le meilleur coup selon `scoreAi()` :
  maison **+160**, manger **+110**, sortir **+80**, avancer `+0,4×case`,
  case protégée **+26**, case dangereuse (ennemi à1..6 cases) **−55**,
  aléatoire **+0..8**.
- Délais : lancer650 ms, coup430 ms. Le mode zéro clic humain utilise les
  mêmes scores (`autoStep`), mais **bridé par `humanChoiceNeeded()`**.

---

##7. Flux de jeu côté interface (`app.js`)

###7.1 Déroulé d'un tour (humain)

```
phase 'roll' :  #diceHint cliqué → doRoll()
                → engine.actionRoll → commitState(anim)
                → startRollAnimation (950 ms) → à la fin :
                     • toast « ♻️ Manger en arrière possible… » si recul existant
                     • maybeAutoSinglePawn()  ← mode zéro clic

phase 'move' :  clic sur un dé      → onDieClick(i) → selectedDie = i
                clic sur un pion    → onPawnClick(color, idx)
                     •1 seule option      → exécution directe
                     • plusieurs options  → showMiniChoice(...) près du pion
                executeMove(die, m) → engine.actionMove → commitState/applyServer
                     • animation (waypoints), son, journal, relance éventuelle
                     • maybeAutoSinglePawn() ← reprend l'auto si plus aucun choix

si plus aucun dé jouable → endTurn() → relance ou joueur suivant
si over → showOver() (classement + bilan)
```

###7.2 Les grandes fonctions de `app.js`

| Zone | Fonctions clés |
|---|---|
| **État global** | `G` (état de partie), `legal` (`{0:[],1:[],sum:[]}`), `mode`, `you`, `selectedDie`, `room` |
| **Plateau** | `buildBoard()` (SVG), `syncPawns()` (positions + pile), `cellCenter`, `baseSlot` |
| **Animations** | `animateDiff` (diff ancien/nouveau état), `waypoints`, `runTransition`, `commitState` |
| **Rendu** | `renderPanel` → `renderChrome` (bannière/journal) + `syncPawns` + `renderDice` + `renderHint` |
| **Interactions** | `doRoll`, `onDieClick`, `onPawnClick`, `showMiniChoice`, `executeMove`, `doFinish` |
| **Auto / IA** | `maybeAutoSinglePawn`, `humanChoiceNeeded`, `autoStep`, `scheduleAi`, `aiStep`, `pickAiMove`, `scoreAi` |
| **En ligne** | `startWatch`, `onRoomState`, `postAction`, `applyServer`, `commitState` |
| **Fin** | `checkOver`, `showOver`, `renderBilan` |
| **Écrans** | `showScreen`, `renderSetup`, `startLocal`, `startAiGame` |
| **Divers** | `Snd` (sons), `toast`, `busy()` (= `animating \|\| rollAnim`) |

###7.3 Gestion du temps / animations

- `busy()` — empêche tout clic pendant une animation (le zéro clic le sait
  aussi : `autoStep` se repousse de350 ms si `busy()`).
- Verrou réseau : `autoLastRev` / `autoStall` évitent que l'auto rejoue
  pendant un échange en ligne (max4 attentes puis arrêt).
- `queuedCommit` — un état reçu pendant une animation est rejoué après.

---

##8. Multijoueur

###8.1 `backends.js` — deux fournisseurs

| | **http** (défaut) | **fire** (Firebase) |
|---|---|---|
| Activation | toujours | si `firebase-config.js` a un `projectId` |
| État | en mémoire du serveur `server.js` | Firestore (partageable sans serveur) |
| Synchro | polling `GET /api/rooms/:code` toutes les **750 ms** | `onSnapshot` en direct |
| Tests | `test_backends.js` (API réelle) | `test_backends.js` (Firestore factice) |

Interface commune (appelée par `app.js`) : `createRoom(color, name)`,
`joinRoom(code, name)`, `getState(code, token)`, `action(code, token, action)`,
`watch(code, token, cb)` — les deux fournisseurs implémentent exactement
ces5 méthodes. Les réponses publient `names` (2 chaînes : noms des joueurs)
et `started` (vrai **seulement** après le top de l'hôte).

###8.2 API REST du serveur (`server.js`)

| Route | Corps / params | Rôle |
|---|---|---|
| `POST /api/rooms` | `{color, name}` | crée une salle → `{code, token, state, names}` |
| `POST /api/rooms/:code/join` | `{name}` | rejoint →2e `{token, state, names}` (refus `403 full` si complet) |
| `GET /api/rooms/:code?token=` | — | récupère l'état (`publicState` masque l'autre token) |
| `POST /api/rooms/:code/action` | `{token, action}` | joue une action (voir ci-dessous) |
| `GET /*` | — | fichiers statiques de `public/` |

`action` ∈ :
```json
{ "type": "start" }                                   // top de l'hôte (siège0 seul)
{ "type": "color", "color": "green" }                 // changer de couleur (lobby, avant start)
{ "type": "roll" }
{ "type": "move",  "pawn": 0, "to": 14, "die": 0 }     // die :0 |1 | "sum"
{ "type": "finish" }                                    // bouton Terminer
{ "type": "restart" }                                   // rejouer (après over)
```
Le serveur **revérifie tout** (tour du siège, légalité via le moteur) :
c'est le serveur qui a toujours raison (état revérifié par le moteur). Salles purgées après2 h d'inactivité.
**En ligne =2 joueurs maximum** (2e siège seulement).
**Démarrage** : une salle rejointe n'est PAS lancée — `started` ne devient
vrai qu'après l'action `start` de l'hôte (siège0 ; le siège1 est refusé) ;
`restart` remet `started = false` (retour au lobby, l'hôte relancera).
Les noms vivent dans `room.names` (hors `state`, le moteur n'y touche pas).
**Couleurs** : l'action `color` reconstruit l'état via `createGame`
(uniquement tant que `!started`, couleurs distinctes exigées).

---

##9. Fin de partie & bilan

- **Déclencheur** : dans `actionMove`, après l'arrivée d'un pion (`done`),
  on compte les joueurs **sans rang** :
  - `≥2` → `advance()` (on continue, on établit les places suivantes) ;
  - `≤1` → ce joueur prend la dernière place, `over = true`, `phase='over'`.
- `finishNow` (bouton « Terminer ») → `finishRemaining` : classe tous les
  restants par `progressScore` (maison ×1000 + avancement).
- **Bilan** : `state.stats[color] = {ate, lost}` alimenté dans `actionMove`
  à chaque capture ; `renderBilan()` construit le HTML dans `#overBilan`
  (modal des résultats) : ligne « 🗡️ Le plus violent », ligne
  « 😵 Le plus violenté », puis le tableau complet (égalités comprises ;
  si zéro capture : « 😌 Aucune capture pendant la partie »).

---

##10. Tests

###10.1 `test.js` — moteur (20 scénarios, ~0,4 s)

| # | Ce qu'il verrouille |
|---|---|
|1|200 parties aléatoires : jamais d'erreur, ça termine toujours |
|2|recul pour manger |
|3|règle stricte (pion seul → pas de recul simple) |
|4|sortie au6 + enchaînement de l'autre dé |
|5|double6 relance / triple6 perdu / simple6 rien |
|6|cases protégées |
|7|**fin de partie** : à2 un vainqueur suffit ; à4 on continue tant qu'≥2 non finis ; « Terminer » |
|8|somme des2 dés = capture uniquement (recul/entrée/sortie_mange, sortie de base exclue) |
|9|aucun recul depuis la maison |
|10|verrou du pion qui a mangé (déverrouillé au jet suivant) |
|11|arrivée maison = tour qui continue avec l'autre dé |
|12|après un manger, un AUTRE pion joue le2e dé |
|13|manger = jet supplémentaire **+ compteurs `stats`** |
|14|pion à la maison = jet supplémentaire |
|15|**trou** : recul derrière le départ + repartie depuis le trou |
|16|**entrée dans le couloir** (en avançant) : proposition, capture, stats |
|17|entrée **en recul**, sur n'importe quelle case (case5) |
|18|pion piégé : déplacements internes, recul = manger, pas de sortie |
|19|**sortie = double6** + jet supplémentaire (un6 simple ne sort pas) |
|20|le propriétaire **mange l'intrus** dans son couloir (`home_retour` dé==cell, dédupliqué, **soumis à la règle stricte même seul**) |

###10.2 `smoke.js` — E2E (JSDOM, vraie page, vrai serveur)

Enchaîne : partie locale (clics réels), mini-choix, verrou du mangeur,
choix évidents, doubles, somme, **zéro clic**, **le6 qui attend le choix**,
reprise auto après choix, **trou**, puis IA à4, puis en ligne (2 fenêtres).

**Flux en ligne vérifié en E2E** : aucun démarrage automatique (le
rejoignant arrive au lobby), **noms affichés des deux côtés**, puis le
**top de l'hôte** qui fait entrer les deux joueurs dans le jeu et la
synchro des dés. Le harness neutralise `firebase-config.js` (remplacement
du `<script>` par `FIREBASE_CONFIG = null`) pour rester sur le backend
HTTP — jsdom29 n'expose plus `ResourceLoader`.

###10.3 Crochets de test (dans `app.js`)

```js
window.__LUDO_TEST__()            // snapshot {phase, dice, dieUsed, turn, legalLen…}
window.__LUDO_TEST__SET__(fn)     // modifie l'état VIVANT (fn reçoit le state réel)
window.__LUDO_AUTOPLAY__ = false  // désactive l'auto-jeu pour piloter à la main
window.__errors                   // erreurs JS capturées par la page
```
**Pièges :**
- le snapshot `__LUDO_TEST__()` **ne contient pas `players`** — pour lire les
  pions, utiliser le motif `snapLive(w)` de `smoke.js` (capture via `SET`) ;
- les fonctions passées à `SET` s'exécutent **côté Node** : pas de `window`
  ni de `Ludo` dedans, seulement l'argument `st` (et les fermetures Node) ;
- un `SET` qui change les dés déclenche l'animation de lancer → donc
  `maybeAutoSinglePawn` (utile pour tester le zéro clic sans cliquer) ;
- pensez à `st.eaten = null` dans un `SET` de reprise (verrou résiduel).

---

##11. Guide de modification (« je veux changer X »)

| Je veux… | Je touche… | Où exactement |
|---|---|---|
| **Changer une règle de déplacement / capture / recul** | `engine.js` | `rawMovesFor()` (génération), `movesForDie()` (filtres stricts) |
| **Autoriser / interdire une capture** | `engine.js` | `movesForDie` (bloc `bwd`), `SAFE` pour les cases protégées |
| **Changer les relances (jets supplémentaires)** | `engine.js` | `actionRoll` (réinitialisation des drapeaux), `endTurn` (branches), `actionMove` (pose `turnCaptured` / `turnArrived`) |
| **Changer la condition de fin** | `engine.js` | `actionMove`, bloc `if (done)` (comptage « sans rang »), `finishRemaining` |
| **Ajouter une statistique de fin** | `engine.js` + `app.js` | compteur dans `actionMove`, affichage dans `renderBilan` |
| **Rendre l'IA plus forte / plus bête** | `app.js` | `scoreAi()` (pondérations), délais dans `scheduleAi` |
| **Modifier le mode zéro clic / les choix évidents** | `app.js` | `humanChoiceNeeded`, `autoStep`, `onPawnClick`, `syncSelection` |
| **Changer un message / une invite** | `app.js` | `toast(…)` aux emplacements concernés, `renderHint` |
| **Modifier le plateau (couleurs, cases, étoiles)** | `engine.js` | `RING`, `INFO` (départs/bouches), `SAFE` — puis `buildBoard` si forme |
| **Ajouter un écran ou un bouton** | `index.html` + `style.css` + `app.js` | structure, style, `showScreen` / gestionnaire |
| **Ajouter une route API** | `server.js` | fonction `api()` (même motif que les routes existantes) |
| **Passer en ligne sur Firebase** | `firebase-config.js` | renseigner `projectId` (auto-activation, cf. `backends.js`) |
| **Ajouter un test** | `test.js` (moteur) ou `ludotest/smoke.js` (E2E) | suivre le motif des tests voisins |
| **Changer les règles affichées au joueur** | `README.md` + modale règles (`index.html`) | texte des règles |

**Check-list avant de rendre une modification :**
```bash
node --check public/engine.js && node --check public/app.js   # syntaxe
node test.js && node test_backends.js                         # règles
cd ../ludotest && node smoke.js                               # E2E (serveur lancé)
# puis redémarrer le serveur si engine.js / app.js ont bougé :
#   kill $(ss -ltnp | grep :3000 | grep -o 'pid=[0-9]*' | cut -d= -f2 | head -1)
#   cd ludo && node server.js &
```

---

##12. Historique du parcours (pourquoi le code est comme ça)

Le projet s'est construit **par vagues de règles validées avec le
commanditaire** — comprendre ce parcours évite de « simplifier » une règle
qui est en fait un choix assumé.

1. **Cadrage initial** (4 questions ouvertes) : modes = locale **et** en
   ligne ; sortie = **au6** ; recul = **manger seul** ; victoire = **custom**
   (la partie continue pour le classement). Puis règle stricte de capture
   (un seul pion en jeu = pas de manger au dé simple) — *règle maison
   réaffirmée plusieurs fois par le commanditaire*.
2. **Deux dés** : chaque dé = un coup ; on choisit le dé puis le pion ;
   mini-choix près du pion ; menu libellé au clic sur un pion (jamais de
   refus).
3. **Choix évidents** : sélection auto du dé unique / après le1er coup ;
   doubles sans choix de dé ; bascule automatique.
4. **Somme des2 dés** : recul-capture combiné (les2 dés d'un coup) proposé
   automatiquement quand il est possible.
5. **Verrous du manger** : pion qui a mangé bloqué le reste du tour ;
   l'IA calcule et **propose** tout recul possible à chaque jet.
6. **Relances** : double6 **+ manger + maison** (3 doubles6 = tour perdu) ;
   **zéro clic** quand un seul pion est en jeu ; menus libellés systématiques.
7. **Le trou** : case derrière la ligne de départ ouverte au recul-manger
   (position sentinelle `-2`), même pour le pion qui vient de sortir.
8. **Dernière vague** : le **6 avec un seul pion** ne se joue plus tout seul
   (le joueur décide sortir vs avancer) ; **bilan de fin** (plus violent /
   plus violenté) ; **fin de partie** = arrêt dès qu'un seul joueur n'a pas
   fini ; **commentaires retirés du plateau** (journal uniquement) + messages
   restants déplacés hors du plateau.
9. **Lobby, noms, top de l'hôte** (round14) : noms saisis à la
   création/rejoindre, **couleurs libres dans le lobby**, **démarrage
   manuel par l'hôte** (plus aucun auto-start) ; **commentaires dans la
   case du joueur concerné** (toast en haut, plus rien sur le plateau) ;
   retour au lobby après « Rejouer ». **Contrainte permanente** : mettre
   `DOCUMENTATION.md` + `README.md` à jour **à chaque modification**.
10. **Round14bis** : plus **aucune** barre flottante en jeu (tout part
    dans les cases — les retours d'erreur y compris) ; **badge de
    couleur en bas à gauche** (online/IA = ta couleur, local = les deux) ;
    **version visible** (`APP_VERSION` dans le titre de l'onglet + le
    titre du lobby) pour diagnostiquer les onglets périmés à distance.
11i. **Simulateur entre ordinateurs** : nouveau `setupKind='sim'` (bouton menu 🔬) — `simCount` 2/3/4 + `simPlayers[4]` (nom/couleur comme en local) ; `startSim()` crée `G=createGame(cols)` avec `aiColors=Set(cols)` pour que `isAiTurn()` soit vrai pour tous ; le moteur et l'IA existants rejouent jusqu'au classement (`scheduleAi`/`aiStep`/`pickAiMove` sans humain).

11h. **IA à 2/3/4 joueurs** : `#aiCount` passe de 2/4 à 2/3/4 (toi + 1/2/3 ordinateurs) — `startAiGame` choisit `ais = 1→OPPOSITE, 2→others.slice(0,2), 3→others`.

11g. **Mode local 2/3/4 avec noms et couleurs (round17)** : le bloc `#localPlayersBlock` remplace l'ancien `#pick2` + `#localExtra` — `localPlayers[4]` (nom + couleur) + `localCount` (2/3/4) génèrent dynamiquement N lignes (input + swatches) ; clic couleur = échange si déjà prise ; `startLocal()` utilise `cols = localPlayers.slice(0,N).map(p=>p.color)` et `roomNames = …map(p=>p.name)` puis `createGame(cols)` (moteur générique) ; `nameOf()` affiche déjà `roomNames[i]` dans les cartes et le journal ; menu « Partie locale » renommé « 2, 3 ou 4 joueurs ».

11f. **Nouvelles règles maison (round16)** : six demandes validées une par une —
    1) **Manger dehors** garde la règle stricte (capturer avec un dé n'est autorisé que si un autre pion peut jouer l'autre dé) ; la somme est à part.
    2) **Intrus dans le couloir adverse** : avance ET recule **libres** (ex : 2 = +2 ou -2 au choix) — seule la **sortie** est verrouillée : soit **double 6** (consomme les 2 dés → 1 seul jet supp., triple double 6 = tour perdu), soit **sortie en mangeant dehors** (`sortie_mange` : depuis la bouche, à ±valeur sur l'anneau, sans double 6).
    3) **Sortie double 6 corrigée** : les 2 dés sont annulés, 1 seul jet supplémentaire (l'ancien code laissait un 6 rejouable).
    4) **Propriétaire mange dans sa maison depuis n'importe où** : si un intrus est en cellule N (1..5) de ta maison, tout pion en jeu qui fait exactement N peut **téléporter en 50+N et le manger** (`home_retour`).
    5) **Plus de relance après manger/arrivée** : seule le double 6 relance (`endTurn` simplifié — `turnCaptured`/`turnArrived` conservés pour compat mais ignorés).
    6) **Jamais mixer avant/arrière dans le même jet** : `turnDir` (`fwd`/`bwd`) posé au premier coup (`actionMove`) et filtré dans `movesForDie` ; la somme peut être jouée en avant **ou** en arrière mais jamais 1 dé en avant + 1 dé en arrière. `humanChoiceNeeded` et `hasBwd` ne considèrent plus la somme avant comme un choix.
    Moteur : `rawMovesFor` intrus libre + `sortie_mange` + `home_retour`, `movesForDie` filtre direction, `movesForSum` rendu avant/arrière, `advance`/`actionRoll`/`endTurn` gèrent `turnDir`.

11e. **Vrai hasard + anti-cache (round15)** : les jets utilisent
    `crypto.getRandomValues()` (`sysRandom()` dans engine — entropie
    matérielle, indépendant de tout état ; repli `Math.random`) ;
    **tous les assets** de `index.html` sont suffixés `?v=VERSION`
    (avec `APP_VERSION`) pour forcer le rechargement — réponse au
    « mode local reste toujours à2 » : non reproductible sur le live
    (flux exact Joueur2=vert →3 cartes/12 pions → red, green, yellow
    ont joué — `ludotest/theirflow.js`) ; l'origine la plus probable
    était un onglet à cache mixte. `smoke.js` neutralise
    `firebase-config.js` par regex (compatible `?v=`).
11d. **Partie locale à 3/4 joueurs** : sélecteur `#localCount` (2/3/4)
    sur l'écran de choix local — les joueurs 3 et 4 reçoivent
    **automatiquement** les couleurs restantes (`#localExtra` les
    affiche) ; `startLocal()` assemble `cols` sur `localCount` puis
    `createGame` (moteur générique — `test.js` simule des parties à 3
    et 4 jusqu'au classement complet ; smoke vérifie le câblage du
    sélecteur ; `play4.js` démarre réellement une partie à 4 : 4 cartes,
    16 pions).
11c. **README restructuré** (demande « revois le README ») : le lien
    live + le mode d'emploi « jouer en ligne » sont **en tête** ; arbre
    des fichiers corrigé (`firebase-config.js` **déjà rempli** — plus
    « À REMPLIR », + `DOCUMENTATION.md`/`MISE_EN_LIGNE.md`/tests) ;
    section mise en ligne reformulée : **« c'est déjà fait ✓ »** (état
    réel : Pages = branche `gh-pages`, projet `ludo-yriex-zbv338`) au
    lieu d'un tutoriel depuis zéro, renvoi vers `MISE_EN_LIGNE.md` pour
    le détail ; flux d'invitation ré-aligné (hôte crée → envoie le lien →
    l'ami rejoint → **l'hôte lance**).
11b. **Round14quater** : le plateau **pivote pour que la case du joueur
    soit en bas à gauche** de son écran (règle16) — vérifié par
    `ludotest/shot_orient.js` (vert → `rotate(180deg)`, case verte en
    bas à gauche) + assertions dans `test_live.js` (hôte et ami reçoivent
    des orientations **différentes**).
12. **v2026-11-13r — comptage exact maison adverse** : `public/engine.js` `addExactEntryMoves(fromAbs,value)` — `distFwd=(mouth-fromAbs+52)%52` / `distBwd=(fromAbs-mouth+52)%52` vérifie `dist+cell==value` pour chaque `cell 1..5` occupée ; `addEntryMoves` dépréciée ; `node test.js` 200 parties + tests 16/17 mis à jour (dés `1,4→3,4` pour respecter `1+2=3`).

13. **v2026-11-13s — historique bloqué** : `movesForSum` ne renvoyait que `rawMovesFor(sum)` donc `4+2=6` sortait de base via somme → tour restait chez Vert sans `Aucun coup possible` mais `onPawnClick` bloquait (`capture` seul) ; corrigé en `return all.filter(m=>m.capture)` (somme = uniquement pour capturer, jamais pour `out`) → Vert `4+2` passe bien à `Aucun coup possible` et rend la main à Jaune ; `index.html`/`app.js` bump `r→s`.

14. **v2026-11-13t — home_retour strict** : `public/engine.js` `movesForDie` avait `if (m.type==='home_retour'||m.type==='sortie_mange') return true` → même seul on pouvait rentrer dans sa maison pour manger ; supprimé → `home_retour` respecte la règle stricte (il faut un autre pion pour l'autre dé, sinon coup interdit) ; déduplication `!out.some(pawn&&to)` avec l'avancée normale ; `test.js` 20e test mis à jour : `seul pion → 0 coup` / `avec 2e pion → 1 coup` ; bump `s→t`.

15. **v2026-11-14 — Palier 1 SYRO + rebrand LUDO AFRIK → SYRO GAMES** : `public/style.css` réécrit thème SYRO (Baloo 2/Nunito, vars light/dark `data-theme`, header sticky `.ludo-header`, hero `.hero` badges/CTA), `public/index.html` hero + header SYRO GAMES + auth mock + footer CGU/CGV/SYRO GAMES, `public/app.js` `APP_VERSION v2026-11-14` + `showScreen` étendu à hero/auth + `localStorage syro_theme`. Déployé `main 41ae5c4 → gh-pages e79aa47`.

16. **v2026-11-14b — Rebrand complet** : header `LUDO AFRIK` → `SYRO GAMES`, title/meta, footer/auth `Édité par SEEDVISION` retiré (demande porteur : SYRO GAMES partout, pas édité par SEEDVISION). Commit `362a454 → b118866` puis `2595b20 → cf66a90`.

17. **v2026-11-15 — Online fluide + accueil sans doublons + lien salon** : `public/backends.js` HTTP polling 750→500ms + `visibilitychange` re-sync + Firebase `onSnapshot` transient non fatal, `public/app.js` `quitOnlineToHome()` qui nettoie `?room` + `mode=null` + `showScreen('hero')`, `bind()` centralise navigation hero/menu via `showScreen` (suppression script inline qui bypassait `startWatch`), `public/index.html` hero = landing pur (retrait `menu-cards` dupliqué) + menu = seul endroit avec 5 modes + `joinBox` déplacé, `btnBackToHero`. Déployé `cd767f9 → 0a8f96a`.

18. **v2026-11-16 — Moteur strict SYRO** : `public/engine.js` réécrit v2026-11-16 — (1) étoiles/départs 100% protégés : `SAFE` vérifié à `rawMovesFor` (`capture:false` dessus) + `actionMove` (`if(SAFE[ri]) ne mange pas`) + `movesForSum` filtré, empilement offset -8/+8 ; (2) anti-mix même pion : `state.pawnDir={}` posé à `actionRoll`/`actionMove` et filtré dans `movesForDie`/`movesForSum` → même pion ne peut pas fwd puis bwd, 2 pions différents OK ; (3) 5 dernières cases 51-55 recul possible : `pos>=51&&pos<=55` → `toB=pos-value` reste couloir (`corridorAt`) ou retombe anneau (`ringIdxOf` + `SAFE` + `occupiedBy`) ; (4) suppression `home_retour` (saut magique n'importe où → maison) ; (5) capture universelle anneau + somme respectant `SAFE`, 56 intouchable. Tests 20 passent. Déployé `f62ca92 → fee591f`.

19. **v2026-11-16 docs** : restauration `DOCUMENTATION.md` trace complète (ce document) + `README.md` épuré public (sans Q&A perso) — commit `8b15871` annulé et reconstitué ici.

20. **v2026-11-22 — boutique gratuite + Tom + capture + choix + thèmes** : `syro-supabase.js` `SHOP_CATALOG` tous `price:0` + `board_sunset` + `sound_tom`, `app.js` `tomAudio/playTomScream` + `animateDiff` séquentiel + `showMiniChoice` clamp initial (viewport) + `style.css` board_sunset, déployé `main 26963c4 → gh-pages 482cab1` (Vercel `syro-ludo` prêt).

21. **v2026-11-23 — sans compte** : `public/index.html` hero 1 CTA + dashboard sans XP, `public/syro-store.js` nouveau store local (pseudo `localStorage`, `SHOP_CATALOG` gratuit, `equipItem` direct), `public/app.js` suppression auth/leaderboard/XP + handlers pseudo badge, déployé `main 75a6626 → gh-pages 654b6d4`.

22. **v2026-11-24 — Vercel unique + fix plateau haut** : suppression `gh-pages` (GitHub Pages → 404 volontaire, `git push --delete gh-pages`), `vercel.json` `git.deploymentEnabled {main:true, gh-pages:false}` + `public/vercel.json false` pour bloquer les Preview Error rouges, `public/style.css` `.mini-choice z-index:50` + `max-width:92vw`, `public/app.js` `showMiniChoice` refait : `headerBottom` + `boardRect` + double `rAF` + flip `translate(14%)` dessous si `my<130` ou `r.top<headerBottom`, déployé `main eeae5a3` → Vercel prod `dpl_An2fQ` `age:0 MISS` `v2026-11-24` live. `README.md` mis à jour vers `https://syro-ludo.vercel.app` + arbre `syro-store.js` + section Vercel.

11. **Round14ter** : la pastille `#diceHint` (« 👆 Clique pour lancer »)
    est **sortie du plateau** — elle vit désormais dans `.panel` (jamais
    de commentaire sur le plateau, mobile comme bureau). Correctif
    d'alignement : en mobile le `.game-layout` est en **`display:block`**
    (et non flex column) — en flex column le SVG ne repropage pas sa
    hauteur (**contribution de300 px au lieu de334** : c'est la taille
    intrinsèque par défaut des SVG), le plateau débordait de34 px et
    recouvrait le bandeau du tour. Mesures de non-régression :
    `ludotest/measure.js` / `measure_desktop.js` (chevauchements
    plateau/bandeau + pastille sur plateau = false/false).

---

##13. Pièges & conventions (à lire avant de toucher)

1. **`pos = -2` (le trou)** doit être géré partout où l'on teste une
   position : `ringIdxOf`, `cellAt`, `occupiedBy`, boucle de capture,
   `syncPawns`, `waypoints`, `scoreAi`, `activeCount`. Un `pos < 0` naive
   le confond avec la base (`-1`).
2. **`51` n'est jamais une position d'anneau** côté recul (mapé en `-2`) ;
   la maison occupe `51..56` en logique intérieure.
3. **L'état est muté par le moteur** (`actionRoll`/`actionMove` modifient
   `state` en place) — l'interface clone l'ancien état avant (`old`) pour
   calculer l'animation.
4. **`legal` est recalculé** à chaque application d'état
   (`movesForDie` + `movesForSum`) — ne jamais le persister.
5. **L'IA n'a pas le droit de se tromper de tour** : `aiStep` vérifie
   `isAiTurn()` ; l'humain `canAct()`.
6. **Les scores de l'IA ne s'appliquent jamais en tant que règles** —
   `pickAiMove` ne choisit que *parmi* les coups renvoyés par le moteur.
7. **En ligne, le client ne décide de rien** : ~~tout passe par le serveur~~ —
   ⚠️ **faux depuis la v2 Firestore** : avec `backends.js`, c'est le navigateur
   du joueur qui exécute `engine.actionRoll` / `engine.actionMove` dans une
   transaction Firestore (les *règles* empêchent un inconnu d'écrire dans une
   salle, pas un occupant de tricher sur SA partie). Le serveur `server.js`
   reste autoritaire, mais il n'est **pas** utilisé par le site Vercel.
   Correction prévue : serveur Socket.IO (voir §12).
8. **Les tests sont le filet de sécurité** : toute règle touchée doit
   laisser les3 suites vertes (§10). Le scénario1 des tests moteur joue
   **200 parties aléatoires** — il attrape l'essentiel des régressions.
9. **Langue** : toute l'interface et le journal sont **en français** —
   garder cette convention dans les nouveaux textes.
10. **README.md** reste le document « joueurs/hébergement » ; **ce document**
    est le document « développeur ». Les deux doivent rester cohérents.

---

### Où commencer si on est nouveau1. Lire `engine.js` de haut en bas (493 lignes : c'est tout le jeu).
2. Ouvrir `app.js` et suivre `doRoll → onDieClick → onPawnClick → executeMove`.
3. Lancer `node test.js` : chaque test décrit une règle en clair.
4. Lancer le serveur, jouer une partie locale, ouvrir la console du navigateur.
5. Revenir à ce document §11 chaque fois qu'on veut modifier quelque chose.

---

## 12. Journal — v2026-11-27 : sécurité, son, accessibilité

### Ce qui a été fait

| Sujet | Détail |
|---|---|
| **Règles Firestore** | `firestore.rules` : session Firebase anonyme obligatoire ; lecture = tout joueur connecté ; écriture = occupants de la salle (`uid` dans chaque siège) ; `delete` = membre. Publiées via Firebase CLI (`firebase deploy --only firestore:rules`). |
| **Session anonyme** | `app.js` → `loadFirestore` : `signInAnonymously` invisible, `uid` renvoyé à `backends.js` (`makeFire`) qui l'écrit dans `seats[i].uid`. `onlineAuthGuard()` prévient si l'auth est désactivée. |
| **XSS** | `esc()` appliqué au bandeau de tour et à la chronique (le journal et les noms viennent du réseau). |
| **Son** | déclenchement du manger déplacé dans `playStateSounds(oldS,newS)` (diff de `stats.*.ate`) : il sonne chez tous les joueurs. `Snd.unlock()` sur pointerdown/touchstart/keydown/visibilitychange (Chrome suspend l'audio en arrière-plan). |
| **Clavier** | `pawnEl` et les deux dés : `tabindex=0`, `role=button`, `aria-label`, `Entrée`/`Espace`. Focus visible (halo SVG) + `prefers-reduced-motion`. |
| **Déploiement** | `public/vercel.json` : `deploymentEnabled: {main:true}` — le fichier est lu comme **config** (Root Directory = `public`), son `false` bloquait tous les pushs. |
| **Nettoyage** | `syro-supabase.js`, `auth.js`, `supabase-config.js` supprimés (jamais chargés par `index.html`). Faux compteur, mention Supabase, favicon 404, `user-scalable=no`, liens morts du footer corrigés. Open Graph ajouté. |

### Vérifications exécutées

- `node test.js` → 16/16
- `node test_backends.js` → 10/10
- Sonde anonyme : `GET /documents/rooms` sans jeton → **403** ; avec session anonyme → **200**
- `audit/scripts/verify-rules2.js` : création 200, coup joué 200, sabotage 403, suppression par un inconnu 403, join 200
- Uniformité des dés : 36 combinaisons entre 14 790 et 15 211 sur ~533 000 lancers

### Dette technique connue

1. **Autorité client** (point 7 ci-dessus) : un occupant peut falsifier sa propre partie. Vraie correction = serveur Socket.IO / Durable Objects.
2. **Chrono 15 s** (`app.js` `startChrono`) : côté client seulement, il joue un coup **au hasard** et ne se déclenche pas si l'adversaire a fermé son onglet.
3. **`stackOffsets`** : renvoie 4 positions max ; 5 pions sur la même case ⇒ `undefined[0]` (rendu gelé).
4. **PNG lourd** : `public/img/foot-players.png` = 2,8 Mo (à passer en WebP).
5. **Anciennes salles** (avant `uid`) : inaccessibles sous les nouvelles règles — normal.

### v2026-11-27c — passe esthétique (polices, CSS mort, contrastes)

| Changement | Détail |
|---|---|
| **Polices** | `@import` retiré de `style.css` ; chargement via `<link rel="preconnect">` ×2 + `<link rel="stylesheet">` dans `index.html`. L'`@import` bloquait le premier affichage et n'était pas préchargeable. |
| **Purge CSS** | 551 → 500 lignes : suppression de `.syro-user`, `.lang-switch`, `.auth-tabs/.auth-tab/#authForm`, `.leaderboard-list/.lb-*`, `.dash-stats/.dstat/.xp-*` (écrans compte/XP supprimés en v2026-11-24). `.dash*` conservés (l'écran existe encore, masqué). |
| **Contrastes** | `.pcard-note` #b45309 (3,3:1) → #fbbf24 (~7:1) + variante claire #92400e ; `.online-bar` #15803d → #4ade80 + variante claire. |
| **`color-scheme`** | `:root { color-scheme: dark }` et `[data-theme="light"] { color-scheme: light }` : ascenseurs et champs natifs assortis au thème. |

Non traité volontairement (décisions à prendre, voir dette) : plateau beige codé en dur en thème sombre (`#board{background:#f4f1ea}`), 6 animations infinies simultanées, pastilles de couleur de 16 px dans le lobby, `top:61px` magique de la barre « en ligne », `#diceHint` dans le conteneur flex des dés (il s'affiche à côté au lieu d'au-dessus).

### v2026-11-27d — disposition de l'écran de jeu (mobile)

**Problème constaté** : dans `#screen-game`, l'`<aside class="panel">` (indice, tour, chrono, joueurs, chronique 210 px, boutons) était **avant** `.board-wrap` dans le DOM. En desktop, le flex le plaçait à gauche (acceptable) ; en mobile, `.game-layout{display:block}` respectait cet ordre → **le plateau arrivait après ~500 px de panneau**.

**Correction** :

1. Nouveau bloc `.game-status` (`#diceHint` + `#turnBanner` + `#turnTimer`) placé **au-dessus** de tout : on voit toujours à qui c'est le tour et le chrono, sans faire défiler.
2. Ordre du DOM inversé : `status → .board-wrap → .panel`. Le plateau est donc **le premier élément** sur mobile, et à gauche sur desktop.
3. `.log-wrap` devient un `<details id="logWrap">` avec `<summary>Chronique</summary>` : fermé sur mobile (`window.innerWidth <= 900`), ouvert sur desktop. La chronique dupliquait les notes déjà affichées dans la carte du joueur (`.pcard-note`) et les toasts.

**À vérifier sur téléphone** : le tour + chrono restent visibles au-dessus du plateau ; le tiroir « Chronique ▾ » s'ouvre au tap ; les boutons Plein écran / Règles / Quitter sont sous le plateau.

### v2026-11-27e — allègement de l'écran de jeu (mobile)

Trois éléments retirés ou compactés au-dessus/autour du plateau :

1. **Header** : `body.in-game` réduit le header (padding 5 px, logo 30 px, sous-titre masqué, boutons 32 px) et décale `.online-bar` à `top:44px` — gain ≈ 20 px de hauteur utile.
2. **Indice** : `#diceHint` ne s'affiche plus que si `G.rev <= 1` (avant le tout premier lancer). Ensuite le bandeau de tour porte l'information ; l'indice du bandeau (`renderChrome`) rappelle « Clique sur les dés » / « Choisis un dé ».
3. **Joueurs** : sous 760 px, `.players` passe en grille 2 colonnes, `.pcard` compact, la ligne « x/4 à la maison » est masquée (les pastilles `.pip` de 9 px la remplacent visuellement). Le **médaille de classement reste visible** (résultat de partie).

Ordre mobile final : header compact → bandeau (tour + chrono) → **plateau** → joueurs compacts → boutons → chronique repliée.

### v2026-11-27f — son de capture + couleurs (thèmes et dés)

**Bug son (cause racine)** : `playTomScream()` commençait par
`if (eq.sound !== 'sound_tom' && eq.sound !== 'sound_pop') return;`.
Or `applyThemePack` équipe **tout** le pack, son compris : dès qu'un joueur
choisissait Foot / Musique / Afro / Gaming / Animé, `eq.sound` valait
`sound_foot` & co → **silence total à la capture**. C'était le « des fois le
son ne joue pas » (en réalité : ça ne jouait que sur 2 packs sur 7).

**Correctifs** :

1. Le son de capture est **garanti** : cri Tom pour les packs `pop`/`tom`,
   sinon `Snd.capture()` (synthèse) en repli. Plus aucun pack muet.
2. Le cri est **décodé en mémoire** (`decodeAudioData` au premier `unlock`)
   et joué via WebAudio : il fonctionne donc aussi quand la capture est causée
   par **l'adversaire** (aucun geste utilisateur dans ce navigateur).
3. `haptic(40)` retiré de `playTomScream` (il était déjà appelé dans
   `playStateSounds` → double vibration).
4. **Dés sombres** : les points passaient en `#1e293b` sur fond sombre
   (invisibles sur les skins *music*, *afro*, *gaming*) → `#fff` (et brun sur
   *gold*).
5. **Fond de plateau thémable** : `--board-bg` (`#0b1220` en sombre,
   `#f4f1ea` en clair) — fini le beige qui brûle les yeux en mode nuit.
6. **Thème clair** : `.error` passe en `#b91c1c` et la pastille de couleur
   des cartes joueur reçoit un liseré (elle était invisible sur fond blanc).

### v2026-11-27g — fiabilité audio générale

**Contexte** : le son manquait « parfois » sur tous les effets (dés, pas, capture),
pas seulement la capture. Cause = `AudioContext` en état `suspended` (Chrome,
après passage en arrière-plan) ou `interrupted` (iOS/Safari, après verrouillage
d'écran). L'ancien code ne testait que `suspended` et ne signalait rien.

**Changements** :

1. `ac()` demande la reprise pour **tout** état ≠ `running` (couvre `interrupted`),
   avec `catch` sur la promesse (plus de rejet silencieux).
2. Si le contexte reste bloqué 500 ms, on pose `data-audio-blocked` et on affiche
   **un** message : « 🔇 Son bloqué par le navigateur — appuie sur l'écran ».
3. Réactiver le son avec 🔊 joue un **blip de confirmation** (on entend tout de suite
   si ça marche).
4. Diagnostic : `__SYRO_AUDIO__()` dans la console renvoie
   `{ state, muted, pack, blocked }`.
5. `Snd.state()` exposé pour les tests.

**Rappels à vérifier côté appareil** : le bouton 🔊 (état `off` persistant en
`localStorage`), le mode silencieux iOS (il coupe WebAudio), et le volume média
du téléphone. Sur iOS, le son ne démarre qu'après **un** geste (un tap suffit).

### v2026-11-27h — iOS : son perdu au retour d'une autre application

**Symptôme rapporté** : sur iPhone, après être allé dans une autre app puis être
revenu, plus aucun son.

**Cause** : Safari iOS ne remet pas l'`AudioContext` à `running` au retour au
premier plan ; il reste en `interrupted` et `resume()` n'a aucun effet (comportement
connu de WebKit). Il faut **jeter le contexte** et en créer un neuf.

**Correctif** :

- `Snd.revive()` : ferme le contexte courant et remet `ctx = null` ;
- sur `visibilitychange → visible` : `unlock()` puis, après 400 ms, si l'état
  n'est pas `running`, `revive()` ;
- `blockedWarned` remis à zéro pour que l'alerte puisse réapparaître après un retour ;
- le prochain appui du joueur crée un contexte neuf, débloqué immédiatement
  (c'est le geste qui autorise l'audio sur iOS).

**Reste impossible à corriger en code** : le mode silencieux de l'iPhone coupe
WebAudio, et l'audio ne démarre jamais avant un premier geste.

### v2026-11-27i — rechargement : la partie « quittait »

**Symptôme** : rafraîchir la page en pleine partie en ligne renvoyait à l'accueil.

**Cause** (`joinOnline`) : au rechargement, `Backend.getState(code, saved)` est
appelé **une fois**. Si cette requête échoue (iOS coupe fréquemment la première
requête après un retour d'arrière-plan), le code faisait
`localStorage.removeItem('ludo_t_' + code)` → le jeton de siège était perdu →
`joinRoom` répondait `full` (le siège était toujours occupé, par soi-même) →
mode observation, ou retour à l'accueil.

**Correctifs** :

1. **2ᵉ tentative** (700 ms) avant de conclure à un échec.
2. Le jeton n'est supprimé **que** si le serveur répond sans erreur **et** sans
   `you` (jeton réellement invalide). Une panne réseau ne détruit plus le siège.
3. **Miroir `sessionStorage`** (`ludo_s_CODE`) : le siège survit à un
   rechargement même si `localStorage` a été vidé partiellement.
4. Si le siège est réellement perdu : message explicite (« Ton siège a été perdu
   (navigation privée ou stockage bloqué) ») au lieu d'un écran muet.
5. Si `?room=` est présent mais la reprise échoue : toast d'explication au lieu
   de retomber sur l'accueil sans rien dire.
6. `onlineAuthGuard` mentionne la navigation privée / stockage bloqué.

**Limite assumée** : un rechargement ne restaure **pas** une partie locale ou
contre l'IA (aucune sauvegarde d'état) — seul le mode en ligne est repris.

### v2026-11-27j — reprise d'une partie locale / IA après refresh

**Avant** : seul le mode en ligne reprenait (via `?room=` + jeton). Un refresh en
partie locale, contre l'IA ou en simulateur renvoyait à l'accueil, partie perdue.

**Ajouté** :

| Élément | Rôle |
|---|---|
| `SAVE_KEY = 'syro_save_v1'` | clé `localStorage` |
| `saveLocalNow()` / `scheduleLocalSave()` | sauvegarde différée de 250 ms, appelée depuis `renderPanel()` (donc à chaque état affiché) |
| `readLocalGame()` | relit la sauvegarde ; ignore si > 24 h ou si la partie est finie |
| `offerResume()` | affiche « ▶ Reprendre la partie (contre l'ordinateur / à plusieurs / simulateur) » sur l'accueil |
| `resumeLocalGame()` | restaure `mode`, `G`, `aiColors`, `hotseat`, `you`, `setupColors`, `roomNames`, `seats`, `aiLevel`, `localPlayers` ; recalcule `legal` via `commitState` |
| `clearLocalGame()` | appelée au lancement d'une nouvelle partie et à la fin de partie (`checkOver`) |

**Sérialisé** : `G` tel quel (l'état du moteur est 100 % données : nombres,
tableaux, objets) — pas de fonction, pas de classe, donc `JSON.stringify` suffit.

**Limites** : pas de reprise entre appareils ; une sauvegarde de plus de 24 h est
ignorée ; en navigation privée le stockage peut être refusé (le jeu continue,
simplement sans reprise).

### v2026-11-27k — chrono plus juste, animations calmées

**Chrono (en ligne)**

| Avant | Après |
|---|---|
| 15 s par tour | **30 s** (`TURN_SECONDS`) |
| coup **tiré au hasard** à l'expiration | **meilleur coup** via `pickAiMove()` (mêmes scores que l'IA : rentrer, manger, sortir, avancer) |
| alerte à 5 s | alerte visuelle à **10 s** (`TURN_WARN_AT`) |

**Adversaire injoignable** : en ligne, aucun code côté client ne peut forcer le
navigateur de l'autre joueur à jouer (il faudrait un serveur). On détecte donc
l'attente : si `G.rev` ne change pas pendant **45 s** alors que ce n'est pas
ton tour, un message « ⏳ Ton ami ne répond pas depuis 45 s » s'affiche.

**Animations** : 6 clignotements simultanés → 3.

- supprimé : pulsation de l'indice `#diceHint`, pulsation du pion « menacé »
  (le halo rouge reste, mais **statique**), pulsation du point « en ligne ».
- conservé : dé jouable (appel à l'action), pion déplaçable, marqueurs de
  destination, chrono en alerte, et l'animation de lancer.

`prefers-reduced-motion` continue de tout désactiver.

### v2026-11-27l — fin des échecs silencieux (diagnostic)

Le bug « je rafraîchis et la partie part » n'a pas été reproduit à distance : il
fallait donc arrêter de deviner. Ajout d'un **bandeau d'erreur visible** (`#errBar`).

**Ce qui est maintenant capté et affiché** :

| Source | Message |
|---|---|
| `window.onerror` | message JS brut |
| `unhandledrejection` | promesse rejetée (message) |
| `init()` | `init().catch(...)` → « Démarrage : … » |
| `applyServer` | enveloppé (`applyServerRaw`) → « Mise à jour de la partie : … » |
| reprise `?room=` | « Reprise impossible pour la partie X — <raison> » |
| échec d'authentification | `__SYRO_LASTJOIN__` = « session Firebase indisponible » |
| échec de join | `__SYRO_LASTJOIN__` = « rejoindre : … » |

Les 5 derniers messages restent lisibles dans `window.__SYRO_ERR__`.

**Objectif** : si le rechargement échoue encore, le joueur voit la cause exacte
(et nous aussi) au lieu de retomber sur l'accueil sans explication.

### v2026-11-27m — lancer de dés automatique

**Demande** : ne plus avoir à cliquer les dés.

**Implémentation** : `maybeAutoRoll()`, appelée depuis `renderPanel()`.

| Condition | Effet |
|---|---|
| `G.phase === 'roll'`, `started`, pas `over` | programme un `doRoll()` après **650 ms** |
| `busy()` / `rollAnim` | reporté (l'animation en cours est respectée) |
| `isAiTurn()` | ignoré (l'IA a déjà `scheduleAi`) |
| `!canAct()` | ignoré (ce n'est pas ton tour en ligne) |
| mode `local` / `ai` (ton tour) | lancer auto aussi, y compris en hot-seat |
| mode `sim` | ignoré (les IA seules jouent déjà) |

`doRoll()` garde ses protections (`phase !== 'roll'`, `busy()`) : un clic pendant
la temporisation ne lance donc pas deux fois.

L'indice de tour affiche « 🎲 Les dés se lancent… ». Le clic sur les dés reste
possible (utile si on veut lancer plus vite).

**Non implémenté volontairement** : le choix du pion reste manuel — c'est le cœur
du jeu, l'automatiser en ferait un film.

### v2026-11-27n — reprise automatique après refresh (local / IA)

`init()` : si `readLocalGame()` renvoie une sauvegarde valide, on appelle
**directement** `resumeLocalGame()` au démarrage (plus de passage par l'accueil).
En cas d'échec, `reportError` affiche la cause et on retombe sur l'accueil ;
le bouton « ▶ Reprendre la partie » reste présent comme filet de sécurité.

Conditions (inchangées) : sauvegarde < 24 h, partie non terminée, stockage autorisé.
En navigation privée, le navigateur peut refuser l'écriture : la partie se joue,
mais sans reprise.

#### Précision sur l'aléatoire des dés (question récurrente)

`engine.js` : `sysRandom()` utilise `crypto.getRandomValues` (générateur
**cryptographique fourni par le système**, pas `Math.random`), avec un repli sur
`Math.random` uniquement si l'API est absente. Tirage :
`1 + Math.floor(rand() * 6)`, deux appels **indépendants** (un par dé).

Conséquence : la distribution est uniforme (1/6 par face, 1/36 par double) et
**identique sur Chrome, Safari et Firefox** — le résultat ne dépend pas du
navigateur, seulement de la source d'entropie du système. Il n'y a ni graine
partagée, ni séquence pré-générée, ni « code connu à l'avance ».

Limite connue : en ligne, le lancer est calculé par le navigateur du joueur
(`backends.js`) ; un client modifié pourrait se donner des 6. Pour une
garantie totale, il faut un serveur autoritaire (Socket.IO).

### v2026-11-27o — arbitre serveur (option 2) : dés et coups côté serveur

**Objectif** : que le résultat des dés **ne dépende plus du navigateur du joueur**,
et que les coups soient validés par un arbitre.

**Ajout** : `public/api/action.js` (fonction serverless Vercel, Node, **zéro dépendance**).

```
POST /api/action   { code, token, action }
  → vérifie le jeton de siège (SHA-256 vs seats[i].tokenHash)
  → lit rooms/{code} via l'API Firestore avec un jeton admin (JWT signé localement)
  → applique engine.js (roll | move | start | restart | finish | color)
  → écrit l'état avec les droits admin (contourne les règles Firestore)
  → renvoie { state, legal, you, started, names, seats }
```

- **Dés** : `crypto.randomInt(0, 2^30) / 2^30` → deux appels indépendants par
  lancer, exécutés **sur le serveur**. Le navigateur ne choisit plus rien.
- **Conversion** : `toFS()` / `fromFS()` convertissent l'état JSON vers le
  format typé Firestore REST (pas de `firebase-admin` → cold start rapide).
- **Repli** : le client (`backends.js`) essaie `/api/action` puis, sur **501**
  (variable absente) ou **5xx**, repasse par l'ancien chemin transactionnel.
  Le jeu reste donc jouable **avant** la configuration.

**Configuration (à faire une fois)** : Vercel → projet → Settings →
Environment Variables → `FIREBASE_SA_JSON` = contenu du JSON du compte de
service (le même type de clé que pour publier les règles), puis **Redeploy**.

**Étape suivante (à faire après vérification)** : publier des règles Firestore
qui **interdisent au client d'écrire `state`** (seul le serveur le fait, via
admin). C'est ce qui rend la triche **impossible** et pas seulement « déconseillée » :

```
allow update: if authed() && saneRoom()
  && (
       (!isMember() && freeSeat() && tookAFreeSeat()
        && request.resource.data.diff(resource.data)
             .affectedKeys().hasOnly(['seats','names','updatedAt']))
    || (isMember()
        && request.resource.data.state == resource.data.state   // état figé côté client
        && request.resource.data.diff(resource.data)
             .affectedKeys().hasOnly(['seats','names','updatedAt']))
     );
```

À ne publier **qu'après** avoir vérifié que `/api/action` répond 200 (sinon
les coups seraient refusés partout).

### v2026-11-30 — arbitre serveur ACTIVÉ (Vercel + compte de service)

- Variable Vercel `FIREBASE_SA_JSON` créée via l'API Vercel (projet `syro-ludo`,
  `prj_5PaoBMUOzU8yNgdMDKyBAj3kj2NN`, Root Directory `public`), cibles
  production + preview + development.
- Clé de compte de service générée via l'API IAM (session Firebase CLI), stockée
  **hors dépôt** dans `SYRO GAMES/secrets/firebase-sa.json`. Vérifiée : lecture
  Firestore en admin = HTTP 200 (les règles ne s'appliquent pas aux comptes de service).
- Test de bout en bout : `audit/scripts/test-arbiter.js` crée une salle, lance les
  dés via `/api/action`, vérifie le refus au mauvais joueur et le refus d'un
  jeton invalide, puis supprime la salle.
- Le client appelle désormais `/api/action` en premier ; le repli local ne sert
  plus qu'en cas de 501/5xx.

### v2026-11-30a — anti-triche complet (état figé côté client)

**Règles Firestore republiées** (via Firebase CLI) :

```
allow update: if authed()
  && saneRoom()
  && request.resource.data.state.rev == resource.data.state.rev   // état figé
  && request.resource.data.diff(resource.data)
       .affectedKeys().hasOnly(['seats','names','updatedAt'])
  && ( (!isMember() && freeSeat() && tookAFreeSeat()) || isMember() );
```

**Vérifications exécutées** (`audit/scripts/`) :

| Test | Résultat |
|---|---|
| Écriture de `state` par un joueur connecté (`verify-rules2.js` §2) | **403** ✅ (comportement voulu) |
| Sabotage d'une salle d'autrui | 403 ✅ |
| Suppression par un inconnu | 403 ✅ |
| Rejoindre une salle (seats + names) | 200 ✅ |
| `/api/action` : lancer du bon joueur | 200 ✅ dés `[5,4]` tirés côté serveur |
| `/api/action` : lancer par le joueur sans la main | 400 ✅ |
| `/api/action` : jeton invalide | 403 ✅ |

**Conséquence** : la triche par modification du client n'est plus possible. Le
navigateur ne peut plus changer l'état ; il ne peut que **demander** une action
au serveur, qui la valide avec `engine.js`.

**Reste ouvert** : `allow create` autorise encore un client à fabriquer l'état
initial de **sa propre** salle (il ne peut pas toucher aux autres). Pour fermer
aussi ça, il faudrait déplacer la création dans une fonction serveur.

### v2026-11-30b — bouton « Activer le son » après un refresh

**Symptôme** : après un rechargement, plus aucun son.

**Cause** : politique d'autoplay — un `AudioContext` créé au chargement reste
`suspended` jusqu'à un **geste utilisateur**. Comme la partie reprend
automatiquement et que les dés se lancent seuls (v2026-11-27m), aucun son ne
sort tant que le joueur n'a pas touché l'écran — et rien ne l'indiquait.

**Correctif** :

- `#soundGate` (bouton flottant « 🔊 Activer le son ») affiché par
  `checkAudioGate()` tant que `Snd.state() !== 'running'` ;
- au clic : `Snd.unlock()` + blip de confirmation + disparition ;
- le bouton est réévalué au démarrage (900 ms) et 600 ms après chaque
  `visibilitychange` → visible ;
- les écouteurs `pointerdown` / `touchstart` / `keydown` rappellent aussi
  `checkAudioGate()` : il disparaît dès le premier geste, même hors du bouton.

Aucun réglage côté joueur : soit le son est déjà actif, soit le bouton lui
indique quoi faire.

### v2026-11-30c — le cri Tom est restauré à la capture (tous les thèmes)

**Régression introduite en v2026-11-27f** : pour éviter le silence avec les packs
Foot/Musique/Afro/Gaming/Animé, `playTomScream()` avait été conditionné à
`pack === 'sound_tom' || pack === 'sound_pop'`. Résultat : avec un thème équipé,
le cri Tom & Jerry ne jouait plus (remplacé par un son synthétisé).

**Correctif** : le filtre est **supprimé** — le cri joue pour tous les packs.

Ordre de secours (pour ne jamais rester silencieux) :

1. `Snd.scream()` — buffer WebAudio décodé (fonctionne même quand la capture
   vient de l'adversaire, donc sans geste local) ;
2. élément `<audio>` (repli si le buffer n'est pas prêt) ;
3. `Snd.capture()` synthétisé (dernier recours).

`Snd.unlock()` est aussi appelé au démarrage (`init`) pour **précharger** le
buffer : sans ça, un manger survenant dans la première seconde pouvait tomber
avant le décodage.

Fichier vérifié sur la prod : `/sounds/tom-scream.mp3` → HTTP 200, `audio/mpeg`, 46 228 octets.

### v2026-11-30d — un seul thème : Foot

**Demande** : supprimer tous les thèmes et ne garder que Foot.

| Élément | Avant | Après |
|---|---|---|
| `THEME_PACKS` (app.js) | 6 packs | `{foot: …}` uniquement |
| `currentTheme()` | cherchait le pack correspondant | renvoie toujours `'foot'` |
| Sélecteur `#themePick` (index.html) | 6 boutons | **1 bouton** « ⚽ Foot — thème unique » |
| `SHOP_CATALOG` (syro-store.js) | 27 articles (6 thèmes) | **4 articles** : `pawn_foot`, `board_foot`, `dice_foot`, `sound_foot` |
| Valeurs par défaut | `board_classic` / `sound_pop` | `board_foot` / `sound_foot` (forcées à l'init) |
| Replis dans app.js | `*_classic` (9 occurrences) | `*_foot` (plus aucun `classic`) |

Les anciennes sauvegardes `syro_eq` pointant vers un thème supprimé sont **écrasées**
à chaque chargement (`SyroAuth.init`), donc un joueur qui avait « Musique » ou
« Afro » repasse automatiquement en Foot.

**Conservé** : la palette de club (16 blasons) et le sélecteur de club, qui
n'existaient déjà que pour le thème Foot.

**Nettoyage non fait** (volontairement, sans risque) : le CSS des anciens skins
(`.board-die.skin-music`, `[data-board-skin="board_neon"]`…) reste dans
`style.css` mais n'est plus jamais appliqué.

### v2026-12-01a — piles de pions : 4 → 8 (correctif du rendu gelé)

**Règle concernée** (`engine.js`) : sur une case protégée (⭐ / ⭘), atterrir est
**autorisé** et **sans capture** — `capture: false` :

```
var isSafeG = !!SAFE[rg];
if (isSafeG) {
  out.push({ pawn: i, to: fwdG, type: 'fwd', capture: false, dir: 'fwd' });
}
```

Conséquence : 4 pions d'une couleur **et** 4 pions d'une autre peuvent occuper la
même étoile → **8 pions sur une seule case** (pas seulement 4).

**Bug** : `stackOffsets(n)` renvoyait 4 offsets quel que soit `n` au-delà de 3.
`syncPawns` faisait `stackOffsets(grp.length)[index]` → `undefined[0]` dès le
5ᵉ pion → exception dans le rendu (plateau figé).

**Correctif** :

- `stackOffsets` gère **1 à 8** positions (cercle de rayon 9 / 11 / 12 selon n) ;
- l'accès est sécurisé : `... || [0, 0]`.

Vérifié en isolation : pour n = 1…8, le nombre de positions et leur unicité sont
corrects (8 positions distinctes à n = 8).

**Note** : les cas 2 et 3 gardent leurs positions d'origine ; le cas 4 change
légèrement (cercle au lieu des 4 coins) — même lisibilité.

### v2026-12-01b — fond du thème Foot en WebP

| | Avant | Après |
|---|---|---|
| Fichier chargé | `img/foot-players.png` | `img/foot-players.webp` |
| Poids | 2 765 Ko | **247 Ko** |
| Dimensions | 1408 × 768 | identiques (aucun redimensionnement) |
| Qualité | — | WebP q=82, méthode 6 |

Conversion faite avec Pillow (`Image.save(..., 'WEBP', quality=82, method=6)`).
Le PNG d'origine est **conservé** comme source et n'est plus référencé (donc plus
téléchargé par les joueurs).

Gain estimé sur mobile : ~2,5 Mo de moins au premier affichage du thème Foot.

### v2026-12-01c — licence + mentions légales / confidentialité

| Fichier | Contenu |
|---|---|
| `LICENSE` (nouveau) | MIT standard, © 2026 SYRO GAMES — le README annonçait MIT sans fichier |
| `public/mentions.html` (nouveau) | éditeur + contact, hébergement (Vercel, Firebase), données traitées (pseudo, salle, apparences locales, IP), finalités, conservation, droits RGPD, cookies, propriété intellectuelle, âge |
| `public/index.html` | lien « Mentions & confidentialité » dans le pied de page (il n'y en avait plus) |
| `README.md` / `DOCUMENTATION.md` | journal |

**Points de fond** :

- le prénom est visible des joueurs de la même salle : c'est dit explicitement ;
- les apparences restent en `localStorage`, jamais envoyées : c'est dit aussi ;
- les **écussons de clubs** sont signalés comme marques de leurs propriétaires,
  utilisés à titre d'identification — c'est un risque juridique réel à traiter
  (remplacement par des blasons génériques possible plus tard).

### v2026-12-01d — purge du CSS des thèmes supprimés

Depuis v2026-11-30d (thème unique Foot), de nombreux blocs CSS n'étaient plus
jamais appliqués. Supprimés (35 lignes, 590 → 555) :

- `[data-board-skin="board_neon|savanna|ocean|music|afro|gaming|anime"]`
- `.board-die.skin-crystal|gold|music|afro|gaming|anime`
- `.pawn-skin-neon|gold|fire|music|afro|gaming|anime` et `@keyframes fireFlick`
- les surcharges `.board-die.skin-*.pipd`

**Conservé** : `.pawn-skin-foot`, `.board-die.skin-foot`,
`[data-board-skin="board_foot"]` (fond, ballon, dés carton, ombres).

**Non touché volontairement** : les listes de classes dans `app.js`
(`classList.remove('skin-music', …)`). Elles ne servent plus à rien, mais les
retirer n'apporte aucun gain visible et toucherait du code de rendu — laissé
pour une passe dédiée.

### v2026-12-02a — moteur du Pique (Spades), étape A

**Fichiers** : `public/spades.js` (règles pures, UMD, sans DOM) et
`test-spades.js` (17 tests). Aucun fichier du site ne les charge encore.

**Règles implémentées**

| Point | Choix retenu |
|---|---|
| Joueurs / équipes | 4 joueurs, équipes **sièges 0+2** contre **1+3** (`teamOf = seat % 2`) |
| Donne | 52 cartes, 13 par joueur, donneur qui tourne ; le joueur à gauche du donneur entame les annonces |
| Annonces | 0 à 13, une par joueur ; 0 = **NIL** |
| Jeu | obligation de fournir la couleur demandée ; **pique non entamable** tant qu'il n'a pas été joué sur une autre couleur (sauf main 100 % pique) |
| Pli | plus fort atout, sinon plus forte carte de la couleur demandée ; le gagnant entame le suivant |
| Score équipe | annonce tenue : `10 × annonce + (plis − annonce)` ; échouée : `−10 × annonce` |
| Sacs | `+1` par pli au-delà de l'annonce ; **10 sacs = −100**, compteur remis à 0 |
| NIL | `+100` si 0 pli, `−100` sinon |
| Fin | premier à **500**, ou 10 donnes |

**Variante à valider** : les plis pris par un joueur en NIL **comptent** dans le
total de son équipe (donc dans les sacs). Exemple testé : nil raté + 5 annoncés /
6 pris → `−100 + 50 + 1 = −49`. Certaines variantes excluent ces plis.

**Tests** (17/17) : distribution (52 uniques, 13/joueur) · rotation du donneur ·
annonces invalides refusées · passage annonces→jeu · NIL · obligation de fournir ·
pique non entamable · main 100 % pique · pique cassé · atout le plus fort ·
plus fort de la couleur · 13 plis → `scored` · annonce tenue · annonce échouée ·
nil réussi/raté · 10 sacs · fin à 500.

**Décision de séquencement** : l'étape B (coquille multi-jeux) seule n'apporterait
qu'un bouton mort — elle sera faite **avec** l'interface des cartes (étape C).

### v2026-12-02b — mains cachées (rooms/{code}/hands/{seat})

**Problème** : le Ludo se joue à information parfaite (tout est public). Les cartes
non : si les mains vivent dans le document de la salle, **n'importe quel joueur
connecté** peut les lire — la règle actuelle autorise la lecture à tout compte
authentifié.

**Solution** : sous-collection séparée, une règle par siège.

```
match /rooms/{code} {
  ...
  match /hands/{seat} {
    function seatUid() {
      return get(/databases/$(database)/documents/rooms/$(code))
               .data.seats[int(seat)].uid;
    }
    allow read:  if authed() && seatUid() == request.auth.uid;
    allow write: if false;          // seul /api/action (admin) écrit
  }
}
```

**Vérifications exécutées** (`audit/scripts/test-hands.js`, deux comptes anonymes réels) :

| Test | Résultat |
|---|---|
| Salle créée avec deux `uid` | 200 ✅ |
| Mains `hands/0` et `hands/1` écrites en admin | 200 ✅ |
| A lit sa main | 200 ✅ |
| **A lit la main de B** | **403** ✅ |
| B lit sa main | 200 ✅ |
| **B lit la main de A** | **403** ✅ |
| Nettoyage | 200 ✅ |

Le `get()` dans les règles **ne dépend pas** des règles de lecture de la salle :
même si un joueur ne peut pas lire tout le document, la vérification du siège
fonctionne.

**Non fait à ce stade** : le serveur ne distribue pas encore les mains (l'écriture
en admin est faite par le test) ; l'interface des cartes n'existe pas.


### v2026-12-02c — écran de Pique jouable en local (démo)

**Fichiers**

| Fichier | Rôle |
|---|---|
| `public/spades-ui.js` (nouveau) | écran complet, état local, aucune dépendance au Ludo |
| `public/index.html` | section `#screen-spades`, bouton « 🃏 Pique (local) » dans l'accueil, chargement de `spades.js` + `spades-ui.js` |
| `public/style.css` | styles `.sp-*` (table verte, cartes, main, annonces, scores) |

**Fonctionnement**

1. Accueil → bouton **🃏 Pique (local)** → écran Pique ;
2. « Distribuer » : 4 joueurs, 13 cartes, 2 équipes (sièges 1+3 contre 2+4) ;
3. **Annonces** : joueur par joueur, `0 (NIL)` à 13 ;
4. **Jeu** : la main est **floutée** jusqu'à l'appui sur « 👁 Voir ma main — joueur N » (jeu à tour de rôle sur un seul appareil) ; les cartes non jouables sont désactivées (`legalCards`) ;
5. Le pli s'affiche au centre, le gagnant entame le suivant ;
6. Après 13 plis : scores de la donne, puis « Donne suivante » ;
7. Fin à 500 points : écran de victoire + « Nouvelle partie ».

**Ce qui n'est pas fait**

- **aucun réseau** : c'est une démo locale, pas une partie en ligne. L'écran l'indique (« partie locale ») ;
- les mains ne passent pas par `rooms/{code}/hands/{seat}` (la brique serveur existe et est testée, elle sera branchée à l'étape suivante) ;
- pas d'animation de carte, pas de gestion du clavier dans cet écran.

**Non modifié** : `app.js`, `backends.js`, `api/action.js`, `firestore.rules`. Le Ludo est intact.


### v2026-12-02d — page d'accueil multi-jeux + écran de choix

**Demande** : une vraie page d'accueil « site de jeux », et un bouton principal qui demande d'abord à quel jeu jouer.

**Accueil (`#screen-hero`)** — 4 sections :

| Section | Contenu |
|---|---|
| Hero | « Des jeux de société entre amis, sans compte » + bouton **🎮 Choisir un jeu** (ancien bouton « Jouer maintenant ») |
| Nos jeux | 2 cartes : *Ludo africain* (2-4, local/IA/en ligne) et *Pique* (4 joueurs, 2 équipes, local) |
| Comment ça marche | 3 étapes : choisir → créer/rejoindre par code → jouer |
| Ce qu'il y a dedans | sans compte · gratuit · mobile · anti-triche (4 tuiles) |

**Écran de choix (`#screen-pick`)** : deux grandes cartes cliquables + Retour.

**Navigation** (`app.js`, 3 modifications) :

1. `'pick'` ajouté à la liste des écrans de `showScreen` ;
2. `#btnPlayGuest` pointe vers `showScreen('pick')` (au lieu du menu Ludo), aux deux endroits où il était lié ;
3. un gestionnaire `[data-game]` : `ludo` → `showScreen('menu')`, `spades` → `SpadesUI.open()`.

`#heroShopBtn`, `#linkRulesHero`, `#btnResume` conservent leurs identifiants et leurs liaisons.

**Non modifié** : `spades-ui.js`, `spades.js`, `backends.js`, `api/action.js`, `firestore.rules`.

### v2026-12-08a — nouvelle palette « Nuit néon »

**Demande** : le jaune des boutons principaux ne plaît plus ; passer à une palette « jeu ».

**Palette retenue** (option A) :

| Rôle | Avant | Après |
|---|---|---|
| Fond | `#0f172a` | `#0b0f1e` (indigo profond) |
| Cartes / surfaces | `#1e293b` | `#161b33` / `#151a30` |
| Accent principal (boutons) | `#e0a82e` jaune | **`#7c5cff` violet** |
| Accent secondaire | `#3b82f6` bleu | **`#22d3ee` cyan** |
| Texte | `#e2e8f0` | `#e8eaf6` |
| Texte secondaire | `#94a3b8` | `#9aa3c7` |

**Méthode** : les valeurs codées en dur ont été remplacées par des variables
(`--accent`, `--accent2`, `--accent-rgb`, `--accent2-rgb`, `--on-accent`) puis les
deux blocs `:root` / `[data-theme="light"]` réécrits. Plus aucune occurrence de
`#e0a82e` / `#f59e0b` dans `style.css`.

**Détail** : `--yellow` (couleur du **joueur jaune** au Ludo) est conservée à
`#e0a82e` — c'est une couleur de pion, pas la couleur d'interface.
La table du Pique passe de la feutrine verte à l'indigo (`#241a52` → `#0b0f1e`).
`theme-color` (barre du navigateur mobile) passe à `#7c5cff`.

**Non modifié** : aucune logique, aucun écran, aucune règle.

### v2026-12-09a — URGENT : lancer manuel + synchronisation forcée

**1. Lancer automatique supprimé**

`maybeAutoRoll()` (ajouté en v2026-11-27m) lançait les dés 650 ms après le début
du tour. Supprimé : le joueur clique lui-même les dés. Le bandeau rappelle
« Clique sur les deux dés au milieu du plateau » et l'indice reprend
« 👆 Clique sur les dés pour lancer ».

**2. Synchronisation en ligne corrigée**

Le chien de garde (`startOnlineWatchdog`) sortait immédiatement si `busy()`
(animation en cours) était vrai. Si une animation ne se terminait pas — erreur
pendant `animateDiff`, onglet en arrière-plan, etc. — **il ne sondait plus jamais**
et l'adversaire restait invisible jusqu'au rechargement.

Nouveau comportement :

| Avant | Après |
|---|---|
| `if (busy()) return;` | si `busy()` depuis **> 4 s**, on force `animating = false`, `rollAnim = false`, `queuedCommit = null` |
| applique sans comparer | compare `resp.state.rev` à `G.rev` : **si différent, le serveur fait foi**, les animations sont coupées et l'état est appliqué |
| intervalle 2,5 s | **1,5 s** |
| `lastActionAt < 2000 ms` → retour | supprimé (plus de trou de 2 s après une action) |

En clair : même si une animation se bloque, la partie se resynchronise en 1,5 s
au maximum, sans rafraîchir la page.

### v2026-12-09b — synchro : lecture serveur forcée + écoute qui se relance

**Symptôme rapporté** : après le coup de l'adversaire, le jeu affiche encore
« c'est au tour de l'autre » ; il faut recharger.

**Deux causes cumulées, corrigées :**

1. **Lecture depuis le cache** — `getState` utilisait `getDoc`, qui peut répondre
   depuis le cache local Firestore. Si l'écoute temps réel est morte, le cache ne
   bouge plus : le sondage renvoyait donc **le même état figé** toutes les 1,5 s.
   → `getDocFromServer` quand disponible (repli `getDoc` hors ligne).

2. **Écoute temps réel morte sans se rallumer** — un `onSnapshot` peut rester
   silencieux après une coupure réseau.
   → on horodate chaque événement (`lastSnapAt`) ; si aucun événement depuis
   **8 s**, on relance l'écoute (`startWatch`), au plus une fois toutes les 20 s.

**Ajouts visibles** :

- bouton **🎲 Lancer les dés** dans le bandeau (visible seulement quand c'est ton
  tour et que la phase est au lancer) — il sert aussi de témoin : si l'adversaire
  ne le voit jamais, c'est qu'il n'a pas de siège ;
- message « 👁 Tu regardes la partie : tu n'as pas de siège » si un joueur est en
  spectateur malgré lui.

**Vérification en base** (lecture réelle des salles) : la salle `5UKQY` a bien
**deux sièges complets** (`uid+tokenHash`) et deux noms (SYRO, Elo) — le join
fonctionne. Le problème n'était donc pas l'attribution des sièges, mais la
lecture de l'état.

### v2026-12-09c — Pique : deux modes (solo / équipes)

**Décision** : les liens fournis décrivaient **deux jeux différents** — `Dame de pique`
(Hearts : éviter les points) et `Atout Pique` (Spades : annonces, atout, équipes).
L'utilisateur a confirmé **Pique / Spades**.

**Moteur (`spades.js`) réécrit** :

| Ajout | Détail |
|---|---|
| `createGame({mode})` | `'teams'` (défaut) ou `'solo'` |
| `mode: 'solo'` | chacun pour soi : `players[i].score`, `players[i].bags`, contrat individuel |
| `rounds: 4` | la partie s'arrête après **4 manches** (ou si le score atteint `target`) |
| `target: 500` | conservé (le texte de l'utilisateur) |
| `winSeat` | vainqueur individuel en solo (null si égalité) |

Règles inchangées : 13 cartes, pique atout, annonces 0-13 (0 = NIL), obligation de
fournir, pique non entamable, contrat tenu = 10×annonce + sacs, raté = −10×annonce,
10 sacs = −100, nil = ±100.

**Tests : 22/22** (17 existants + 5 nouveaux) — mode par défaut, score solo,
10 sacs solo, fin après 4 manches, vainqueur solo.

**Interface (`spades-ui.js`)** : écran de choix « 👤 Solo / 👥 Équipes », tableau de
score à 4 colonnes en solo (avec sacs), écran de fin adapté.

**Reste à faire** : le **Pique en ligne** (salles + serveur + mains cachées), et
éventuellement le **Double Nil** (zéro sans regarder les cartes, 200 points).

**Variante non retenue** : `clubdejeux` interdit de défausser un pique quand on n'a
pas la couleur. Nous autorisons la défausse (règle standard). À trancher si besoin.

### v2026-12-09d — bouton Quitter : sortie réellement propre

**Symptômes** : après « Quitter », l'IA continuait à jouer (sons en arrière-plan),
et un rechargement reprenait la partie qu'on venait de quitter.

**Cause** : le gestionnaire de `#btnLeave` ne faisait que `showScreen('hero')` —
il ne coupait ni le chrono, ni `autoTimer`, ni la sauvegarde locale, et laissait
`mode = 'ai'` + `G` en mémoire. `scheduleAi()` pouvait donc relancer l'IA, qui
continuait à jouer et à déclencher des sons.

**Correctif** : nouvelle fonction unique `quitGame()` (exposée en `window.quitGame`) :

| Action | Détail |
|---|---|
| minuteurs | `aiTimer`, `autoTimer` (via `clearAuto`), `turnTimer` (via `clearChrono`), `saveTimer` |
| réseau | `stopWatch()` |
| son | `tomAudio.pause()` + `currentTime = 0` |
| sauvegarde | `clearLocalGame()` → **plus de reprise au refresh** |
| état | `G = null`, `mode = null`, `you = null`, `started = false`, `room` vidé, animations remises à zéro |
| URL | `?room=` retiré |
| écran | `modalOver` fermé, plein écran quitté, retour à l'accueil |

`#btnLeave` et `#btnLeaveLobby` appellent `quitGame()`.

**Côté Pique** : `close()` remet `st = null`, `gate = false` — rouvrir l'écran
repart d'une nouvelle partie, et rien ne continue en arrière-plan (l'écran Pique
n'a ni minuteur ni son propre).

### v2026-12-09e — annonces : voir sa main AVANT d'annoncer

**Défaut signalé (à juste titre)** : en phase d'annonces, l'écran n'affichait que le
sélecteur « combien de plis ? ». On annonçait donc **sans voir ses 13 cartes** —
ce qui n'est pas le jeu.

**Déroulement réel (rappel)** :

1. distribution de 13 cartes ;
2. chaque joueur **regarde sa main** puis annonce 0 à 13 plis ;
3. les annonces des partenaires s'additionnent (contrat d'équipe) ;
4. 13 plis sont joués (obligation de fournir, atout pique) ;
5. décompte : contrat tenu/raté, sacs, nil.

**Correctif (`spades-ui.js`)** :

- `bidView()` commence par le **voile** « 👁 Voir mes cartes — joueur N » ;
- une fois révélées, les 13 cartes s'affichent (non cliquables) **au-dessus** des
  contrôles d'annonce ;
- `startMatch()` met `gate = true` : le premier annonceur voit d'abord sa main ;
- après chaque annonce, `gate = true` pour le joueur suivant ; après la 4ᵉ annonce,
  le jeu démarre et le premier à jouer révèle sa main de la même façon.

### v2026-12-09f — cartes visibles dès l'annonce (position)

Le bloc d'annonce (`bidView()`) était rendu **après** la table de jeu. Sur mobile,
le bouton « 👁 Voir mes cartes » se trouvait donc **sous l'écran** : le joueur
annonçait sans jamais voir sa main.

Désormais, en phase d'annonces, le bloc est rendu **au-dessus** de la table :
voile → appui → les 13 cartes → le sélecteur d'annonce, tout en haut de l'écran.

Un seul appel à `bidView()` subsiste (vérifié : 1 occurrence).

### v2026-12-09g — écran Pique en vraie table de jeu

**Retour utilisateur** : « les cartes ne sont pas censées être cachées ; on partage
les cartes, je vois mes cartes, je vois la distribution, et le plateau doit être un
rectangle avec chacun d'un côté ».

**Refonte (`spades-ui.js` + CSS)** :

| Avant | Après |
|---|---|
| voile « 👁 Voir mes cartes » avant chaque annonce | **aucun voile** : les cartes du joueur dont c'est le tour sont visibles |
| table = 4 emplacements en grille 2×2 | **table en croix** : le joueur actif en bas, les trois autres autour (gauche / haut / droite) |
| pas d'animation de distribution | **animation de distribution** (1 s) : dos de cartes qui apparaissent en éventail chez chaque joueur, puis la main se déplie |
| cartes des autres invisibles sans repère | **dos de cartes visibles** (nombre restant), jamais les valeurs |

**Principe retenu** : le joueur dont c'est le tour est **toujours en bas** (rotation
automatique à chaque tour). C'est ce qui remplace le voile : chacun voit sa main
sans cliquer, et ne voit des autres que le nombre de cartes.

Les cartes jouées s'affichent au centre, chacune étiquetée `J1`, `J2`…

**Non fait** : l'animation ne montre pas les cartes « voler » depuis le centre vers
chaque siège (elles apparaissent en éventail). À améliorer si besoin.

### v2026-12-09h — le vrai mode : TOI contre 3 ORDINATEURS

**Correction de fond** : l'écran « 4 joueurs sur un appareil » était une erreur de
conception. Au Pique, on ne montre pas ses cartes aux autres : faire tourner
l'appareil ne tient pas. Le mode visé est :

- **solo** = 1 humain + **3 ordinateurs**, chacun pour soi ;
- **en ligne** (à venir) = 1 à 4 humains sur leurs écrans, les sièges restants
  tenus par des ordinateurs ;
- **aucune équipe, aucun partenaire** — jeu individuel.

**Ajouts**

| Fichier | Rôle |
|---|---|
| `public/spades-ai.js` (nouveau) | IA : annonce (As, Rois protégés, longueur à pique, coupes) et jeu (gagne au plus petit, défausse la plus basse hors pique) |
| `public/spades-ui.js` (réécrit) | table fixe : **toi en bas**, Ordi 1 à gauche, Ordi 2 en haut, Ordi 3 à droite ; les bots jouent avec 650/750 ms de délai |
| `index.html` | chargement de `spades-ai.js` |

**Vérification** : 300 parties simulées (4 IA), 900 manches, **0 erreur** — aucune
carte illégale, aucune partie bloquée.

**Interface** : plus de choix Solo/Équipes (le jeu est individuel) ; écran de départ
« ▶ Commencer », ta main visible en bas, dos de cartes des trois ordinateurs autour,
pli au centre, scores sur 4 colonnes, manche suivante, fin de partie.

**À faire ensuite** : le **multijoueur en ligne** (1 à 4 humains, sièges restants en
IA) — les mains cachées par siège sont déjà en place et testées.
