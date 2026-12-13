/**
 * BinB Auth Guard & User Profile Loader (Phases 4–9)
 * - Checks Firebase onAuthStateChanged (or DEMO_MODE local session)
 * - Redirects unauthenticated visitors to login.html
 * - Loads full profile from Firestore `users/{uid}` (including `avatarData`)
 * - Exports requireAuth(), loadUserProfile(), logoutUser()
 */

import {
  DEMO_MODE,
  auth,
  db,
  firebaseAuthModule,
  firebaseFirestoreModule,
  getDemoUser,
  setDemoUser,
  watchAuthState,
} from './firebase-config.js';

const DEMO_USERS_KEY = 'binb-demo-users';

function readDemoUserByUid(uid, email) {
  try {
    const raw = window.localStorage.getItem(DEMO_USERS_KEY);
    if (!raw) return null;
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return null;
    return (
      list.find((u) => u.uid === uid) ||
      (email ? list.find((u) => u.email?.toLowerCase() === email.toLowerCase()) : null) ||
      null
    );
  } catch {
    return null;
  }
}

function normalizeProfile(user, docData = null) {
  const email = docData?.email || user?.email || '';
  const fallbackName = email ? email.split('@')[0] : 'Người dùng';

  return {
    uid: user?.uid || docData?.uid || '',
    displayName: docData?.displayName || user?.displayName || fallbackName,
    email,
    role: docData?.role || 'Thành viên',
    bio: typeof docData?.bio === 'string' ? docData.bio : '',
    schoolTag: docData?.schoolTag || '',
    avatarData: typeof docData?.avatarData === 'string' ? docData.avatarData : '',
    createdAt: docData?.createdAt || null,
  };
}

export async function loadUserProfile(user) {
  if (!user) return null;

  if (DEMO_MODE) {
    const stored = readDemoUserByUid(user.uid, user.email) || getDemoUser();
    return normalizeProfile(user, stored);
  }

  try {
    const { doc, getDoc } = firebaseFirestoreModule;
    const snap = await getDoc(doc(db, 'users', user.uid));
    return normalizeProfile(user, snap.exists() ? snap.data() : null);
  } catch (error) {
    console.warn('[BinB] Không thể tải hồ sơ từ Firestore, dùng thông tin cơ bản:', error);
    return normalizeProfile(user, null);
  }
}

export function requireAuth({ redirectTo = 'login.html' } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const unsubscribe = watchAuthState(async (user) => {
      if (settled) return;
      settled = true;
      if (typeof unsubscribe === 'function') unsubscribe();

      if (!user) {
        window.location.replace(redirectTo);
        return;
      }

      const profile = await loadUserProfile(user);
      resolve({ user, profile });
    });
  });
}

export async function logoutUser({ redirectTo = 'login.html' } = {}) {
  try {
    if (!DEMO_MODE && auth && firebaseAuthModule) {
      await firebaseAuthModule.signOut(auth);
    } else {
      setDemoUser(null);
    }
  } catch (error) {
    console.warn('[BinB] Lỗi đăng xuất:', error);
  } finally {
    window.location.replace(redirectTo);
  }
}
