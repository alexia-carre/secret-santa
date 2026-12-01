// Connexion à Firebase : remplace ces valeurs par celles de ton projet
// (Console Firebase > Paramètres du projet > Vos applications > Config).
// Ces valeurs ne sont pas secrètes : elles identifient le projet, la sécurité vient des règles Firestore.
export const firebaseConfig = {
  apiKey: "AIzaSyCrA9qjwTefAG357raMyRLtWm-hOk63DsA",
  authDomain: "secret-santa-famille-1413a.firebaseapp.com",
  projectId: "secret-santa-famille-1413a",
  storageBucket: "secret-santa-famille-1413a.firebasestorage.app",
  messagingSenderId: "21859481892",
  appId: "1:21859481892:web:b13e3df30446703e5edbb1"
};

// Empreinte SHA-256 du code qui ouvre les outils de l'organisatrice (adresse se terminant par #organisatrice).
export const ADMIN_CODE_SHA256 = "8acc8ce0c2d9775f38939c02cd233a8b743f3b84c9e7f10ec6a7ba059f8a82e8";
