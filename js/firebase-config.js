/**
 * BinB Firebase v10+ Modular SDK Configuration (CDN)
 * - Loads Auth & Cloud Firestore from https://www.gstatic.com/firebasejs/10.12.2/
 * - Automatically enables DEMO_MODE when real Firebase credentials are not configured,
 *   so every page remains runnable and inspectable without crashing.
 */

export const FIREBASE_SDK_VERSION = '10.12.2';
export const FIREBASE_CDN_BASE = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;

export const firebaseConfig = {
  apiKey: 'YOUR_FIREBASE_API_KEY',
  authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
  projectId: 'YOUR_PROJECT_ID',
  storageBucket: 'YOUR_PROJECT_ID.appspot.com',
  messagingSenderId: 'YOUR_MESSAGING_SENDER_ID',
  appId: 'YOUR_APP_ID',
};

const DEMO_SESSION_KEY = 'binb-demo-user';

function isPlaceholderConfig(config) {
  if (!config || !config.apiKey || !config.projectId) return true;
  return (
    config.apiKey.startsWith('YOUR_') ||
    config.projectId.startsWith('YOUR_') ||
    config.appId.startsWith('YOUR_')
  );
}

let DEMO_MODE = isPlaceholderConfig(firebaseConfig);
let app = null;
let auth = null;
let db = null;
let firebaseAuthModule = null;
let firebaseFirestoreModule = null;

if (!DEMO_MODE) {
  try {
    const [appMod, authMod, firestoreMod] = await Promise.all([
      import(`${FIREBASE_CDN_BASE}/firebase-app.js`),
      import(`${FIREBASE_CDN_BASE}/firebase-auth.js`),
      import(`${FIREBASE_CDN_BASE}/firebase-firestore.js`),
    ]);

    app = appMod.initializeApp(firebaseConfig);
    auth = authMod.getAuth(app);
    db = firestoreMod.getFirestore(app);
    firebaseAuthModule = authMod;
    firebaseFirestoreModule = firestoreMod;
  } catch (error) {
    console.warn('[BinB] Không thể khởi tạo Firebase SDK, tự động chuyển sang DEMO_MODE.', error);
    DEMO_MODE = true;
  }
}

export function getDemoUser() {
  try {
    const raw = window.localStorage.getItem(DEMO_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setDemoUser(user) {
  try {
    if (user) {
      window.localStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(DEMO_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors
  }
  window.dispatchEvent(new CustomEvent('binb:authchange', { detail: { user } }));
}

/**
 * Unified auth state listener:
 * - Uses Firebase `onAuthStateChanged(auth, callback)` when configured
 * - Falls back cleanly to local demo session when DEMO_MODE is active
 */
export function watchAuthState(callback) {
  if (!DEMO_MODE && auth && firebaseAuthModule) {
    return firebaseAuthModule.onAuthStateChanged(auth, callback);
  }

  // Defer slightly to mirror async Firebase onAuthStateChanged semantics
  queueMicrotask(() => callback(getDemoUser()));

  const onLocalAuth = (event) => callback(event.detail?.user ?? getDemoUser());
  const onStorage = (event) => {
    if (event.key === DEMO_SESSION_KEY) {
      callback(getDemoUser());
    }
  };

  window.addEventListener('binb:authchange', onLocalAuth);
  window.addEventListener('storage', onStorage);

  return () => {
    window.removeEventListener('binb:authchange', onLocalAuth);
    window.removeEventListener('storage', onStorage);
  };
}

export {
  DEMO_MODE,
  app,
  auth,
  db,
  firebaseAuthModule,
  firebaseFirestoreModule,
};
