/**
 * Configuração Firebase · v1.x
 *
 * Exporta `firebaseReady` · promise que resolve quando o Firebase está
 * inicializado (ou resolve null se a config não estiver preenchida).
 * O local-store.js faz `await firebaseReady` antes de decidir o backend,
 * garantindo a ordem correta de inicialização.
 */

// ─── CONFIG DO PROJETO FIREBASE ─────────────────────────────────────
const firebaseConfig = {
  apiKey: "AIzaSyAlO8A5cs5pAC7gu2yum2FeDxXzjyg7_Qc",
  authDomain: "ar24-teste.firebaseapp.com",
  projectId: "ar24-teste",
  storageBucket: "ar24-teste.firebasestorage.app",
  messagingSenderId: "939880289182",
  appId: "1:939880289182:web:202d2b8e32a8fd32727c8f"
};

// reCAPTCHA v3 site key · App Check. "PREENCHER..." desativa.
// No ar24-teste o App Check está OFF (handoff) · deixar desativado.
const RECAPTCHA_V3_SITE_KEY = "PREENCHER_SE_USARES_APPCHECK_NO_TESTE";

// ─── Bootstrap · exporta promise para garantir ordem ─────────────────
async function bootstrapFirebase() {
  const configValida = !firebaseConfig.apiKey.startsWith('PREENCHER');
  if (!configValida) {
    console.log('[Firebase] Config ainda não preenchida · backend localStorage');
    return null;
  }

  const [
    { initializeApp },
    firestore,
    appCheckMod,
    authMod
  ] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/10.13.2/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js'),
    import('https://www.gstatic.com/firebasejs/10.13.2/firebase-app-check.js'),
    import('https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js')
  ]);

  const app = initializeApp(firebaseConfig);

  // v2.28.25 · No iPhone/iPad e no Safari, a cache persistente partilhada entre separadores
  // (IndexedDB multi-tab) perde o controlo quando a app vai para segundo plano ou está
  // aberta em dois sítios; a partir daí TODAS as gravações falham com
  // "failed-precondition" até recarregar. Nesses browsers usa-se cache em memória
  // (a app já carrega tudo ao abrir); nos restantes mantém-se a cache persistente.
  const ua = navigator.userAgent || '';
  const webkitApple = /iPhone|iPad|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ||
    (/Safari/.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/.test(ua));
  const db = firestore.initializeFirestore(app, {
    localCache: webkitApple
      ? firestore.memoryLocalCache()
      : firestore.persistentLocalCache({ tabManager: firestore.persistentMultipleTabManager() })
  });
  console.log('[Firebase] cache local:', webkitApple ? 'memória (iOS/Safari)' : 'persistente');

  if (RECAPTCHA_V3_SITE_KEY && !RECAPTCHA_V3_SITE_KEY.startsWith('PREENCHER')) {
    try {
      appCheckMod.initializeAppCheck(app, {
        provider: new appCheckMod.ReCaptchaV3Provider(RECAPTCHA_V3_SITE_KEY),
        isTokenAutoRefreshEnabled: true
      });
      console.log('[Firebase] App Check ativo');
    } catch (e) {
      console.warn('[Firebase] App Check falhou:', e);
    }
  }

  const auth = authMod.getAuth(app);
  await authMod.setPersistence(auth, authMod.browserLocalPersistence);

  window.__firebase = {
    app, db, auth,
    firestoreFns: {
      collection: firestore.collection, doc: firestore.doc,
      getDoc: firestore.getDoc, getDocs: firestore.getDocs,
      getDocFromServer: firestore.getDocFromServer,
      getDocsFromServer: firestore.getDocsFromServer,
      setDoc: firestore.setDoc, deleteDoc: firestore.deleteDoc,
      writeBatch: firestore.writeBatch, onSnapshot: firestore.onSnapshot,
      query: firestore.query, where: firestore.where,
      documentId: firestore.documentId
    },
    authFns: {
      GoogleAuthProvider: authMod.GoogleAuthProvider,
      signInWithPopup: authMod.signInWithPopup,
      signInWithRedirect: authMod.signInWithRedirect,
      getRedirectResult: authMod.getRedirectResult,
      signOut: authMod.signOut,
      onAuthStateChanged: authMod.onAuthStateChanged,
      // ── Bloco 1 · login do condómino por email/password ──
      signInWithEmailAndPassword: authMod.signInWithEmailAndPassword,
      updatePassword: authMod.updatePassword,
      sendPasswordResetEmail: authMod.sendPasswordResetEmail,
      reauthenticateWithCredential: authMod.reauthenticateWithCredential,
      EmailAuthProvider: authMod.EmailAuthProvider
    }
  };

  console.log('[Firebase] Inicializado · projeto:', firebaseConfig.projectId);
  return window.__firebase;
}

// Promise única · resolve quando Firebase pronto (ou null)
export const firebaseReady = bootstrapFirebase().catch((e) => {
  console.error('[Firebase] Bootstrap falhou:', e);
  return null;
});
