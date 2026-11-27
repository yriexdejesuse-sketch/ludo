/* ============================================================
   ⚙️ CONFIGURATION FIREBASE
   ------------------------------------------------------------
   ⚠️ SÉCURITÉ (2026-11-27) : ne JAMAIS publier de règles
   `allow read, write: if true;`. La base serait lisible et
   modifiable par n'importe qui sur Internet.
   Les règles correctes sont dans /firestore.rules (dépôt) :
   - lecture : tout joueur connecté ;
   - écriture : uniquement les joueurs assis dans la salle.

   Prérequis (console Firebase) :
   1. Authentication → Sign-in method → **Anonyme : activer**
      (aucun compte pour le joueur : c'est une session invisible)
   2. Firestore → Règles → coller /firestore.rules → Publier

   Si l'auth anonyme est désactivée, le mode en ligne refuse de
   démarrer et l'affiche clairement au joueur.
   ============================================================ */
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyCexiSBen0liUjBb02T_DYuYnZyUeuUNrE",
  authDomain: "ludo-yriex-zbv338.firebaseapp.com",
  projectId: "ludo-yriex-zbv338",
  storageBucket: "ludo-yriex-zbv338.firebasestorage.app",
  messagingSenderId: "713866437537",
  appId: "1:713866437537:web:21ef574de4eeaf8b62e1e0"
};

/* Exemple (remplace par ta vraie configuration) :
window.FIREBASE_CONFIG = {
  apiKey: "AIza...",
  authDomain: "ton-projet.firebaseapp.com",
  projectId: "ton-projet",
  storageBucket: "ton-projet.appspot.com",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abcdef"
};
*/
