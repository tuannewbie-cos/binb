/**
 * BinB Registration Controller (register.html)
 * - Auto-tags `Sinh viên TLU` when email matches @e.tlu.edu.vn or @tlu.edu.vn
 * - Creates Firebase Auth user, calls updateProfile({ displayName }),
 *   and writes `users/{uid}` in Cloud Firestore:
 *   { uid, displayName, email, role, schoolTag, avatarData: "", createdAt: serverTimestamp() }
 * - Clean Vietnamese validation & Firebase error handling
 * - Redirects directly to projects.html on success
 */

import './theme.js';
import {
  DEMO_MODE,
  auth,
  db,
  firebaseAuthModule,
  firebaseFirestoreModule,
  setDemoUser,
  watchAuthState,
} from './firebase-config.js';

const REDIRECT_TARGET = 'projects.html';
const DEMO_USERS_KEY = 'binb-demo-users';
const TLU_DOMAIN_REGEX = /^[^\s@]+@(e\.)?tlu\.edu\.vn$/i;
const ALLOWED_ROLES = ['Thành viên', 'Trưởng nhóm', 'Frontend', 'Backend', 'Thiết kế'];

const form = document.getElementById('register-form');
const nameInput = document.getElementById('reg-name');
const emailInput = document.getElementById('reg-email');
const roleSelect = document.getElementById('reg-role');
const passwordInput = document.getElementById('reg-password');
const confirmInput = document.getElementById('reg-confirm');
const tluBadge = document.getElementById('tlu-badge');
const alertBox = document.getElementById('reg-alert');
const submitBtn = document.getElementById('reg-submit');
const submitSpin = document.getElementById('reg-spin');
const submitLabel = document.getElementById('reg-submit-label');

let isSubmitting = false;

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function getSchoolTag(email) {
  return TLU_DOMAIN_REGEX.test(email.trim()) ? 'Sinh viên TLU' : '';
}

function syncTluBadge() {
  if (!tluBadge || !emailInput) return;
  const isTlu = Boolean(getSchoolTag(emailInput.value));
  tluBadge.hidden = !isTlu;
}

function clearErrors() {
  if (alertBox) {
    alertBox.textContent = '';
    alertBox.hidden = true;
  }
  [nameInput, emailInput, passwordInput, confirmInput].forEach((el) => {
    el?.classList.remove('is-error');
  });
}

function showError(message, field) {
  if (alertBox) {
    alertBox.textContent = message;
    alertBox.hidden = false;
  }
  if (field) {
    field.classList.add('is-error');
    field.focus();
  }
}

function setLoading(loading) {
  isSubmitting = loading;
  if (submitBtn) submitBtn.disabled = loading;
  if (submitSpin) submitSpin.hidden = !loading;
  if (submitLabel) submitLabel.textContent = loading ? 'Đang tạo tài khoản...' : 'Tạo tài khoản';
  [nameInput, emailInput, roleSelect, passwordInput, confirmInput].forEach((el) => {
    if (el) el.disabled = loading;
  });
}

function readDemoUsers() {
  try {
    const raw = window.localStorage.getItem(DEMO_USERS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function writeDemoUsers(users) {
  try {
    window.localStorage.setItem(DEMO_USERS_KEY, JSON.stringify(users));
  } catch {
    // Ignore storage errors
  }
}

function formatFirebaseError(error) {
  const code = error?.code || '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'Email này đã tồn tại. Vui lòng đăng nhập hoặc dùng email khác.';
    case 'auth/invalid-email':
      return 'Địa chỉ email không đúng định dạng.';
    case 'auth/weak-password':
      return 'Mật khẩu phải có ít nhất 6 ký tự.';
    case 'auth/operation-not-allowed':
      return 'Đăng ký bằng Email/Mật khẩu chưa được bật trên Firebase Console.';
    case 'auth/network-request-failed':
      return 'Lỗi kết nối mạng. Vui lòng kiểm tra Internet và thử lại.';
    case 'auth/too-many-requests':
      return 'Thao tác quá nhanh. Vui lòng thử lại sau ít phút.';
    default:
      return error?.message || 'Không thể tạo tài khoản. Vui lòng thử lại.';
  }
}

function bindPasswordToggles() {
  document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-toggle-password');
      const input = targetId ? document.getElementById(targetId) : null;
      if (!input) return;

      const willShow = input.type === 'password';
      input.type = willShow ? 'text' : 'password';
      btn.setAttribute('aria-pressed', String(willShow));
      btn.setAttribute('aria-label', willShow ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
    });
  });
}

async function handleSubmit(event) {
  event.preventDefault();
  if (isSubmitting) return;

  clearErrors();

  const displayName = (nameInput?.value || '').trim();
  const email = (emailInput?.value || '').trim().toLowerCase();
  const rawRole = roleSelect?.value || 'Thành viên';
  const role = ALLOWED_ROLES.includes(rawRole) ? rawRole : 'Thành viên';
  const password = passwordInput?.value || '';
  const confirmPassword = confirmInput?.value || '';
  const schoolTag = getSchoolTag(email);

  if (displayName.length < 2) {
    showError('Vui lòng nhập họ và tên (ít nhất 2 ký tự).', nameInput);
    return;
  }

  if (!isValidEmail(email)) {
    showError('Địa chỉ email không hợp lệ.', emailInput);
    return;
  }

  if (password.length < 6) {
    showError('Mật khẩu phải có ít nhất 6 ký tự.', passwordInput);
    return;
  }

  if (password !== confirmPassword) {
    showError('Mật khẩu xác nhận không khớp.', confirmInput);
    return;
  }

  setLoading(true);

  try {
    if (DEMO_MODE) {
      const demoUsers = readDemoUsers();
      if (demoUsers.some((u) => u.email?.toLowerCase() === email)) {
        setLoading(false);
        showError('Email này đã tồn tại. Vui lòng đăng nhập hoặc dùng email khác.', emailInput);
        return;
      }

      const demoProfile = {
        uid: `demo-${Date.now()}`,
        displayName,
        email,
        role,
        schoolTag,
        avatarData: '',
        createdAt: new Date().toISOString(),
      };

      demoUsers.push(demoProfile);
      writeDemoUsers(demoUsers);
      setDemoUser(demoProfile);

      window.location.href = REDIRECT_TARGET;
      return;
    }

    const { createUserWithEmailAndPassword, updateProfile } = firebaseAuthModule;
    const { doc, setDoc, serverTimestamp } = firebaseFirestoreModule;

    const credential = await createUserWithEmailAndPassword(auth, email, password);
    const { user } = credential;

    await updateProfile(user, { displayName });

    await setDoc(doc(db, 'users', user.uid), {
      uid: user.uid,
      displayName,
      email,
      role,
      schoolTag,
      avatarData: '',
      createdAt: serverTimestamp(),
    });

    window.location.href = REDIRECT_TARGET;
  } catch (error) {
    setLoading(false);
    const focusField = error?.code === 'auth/email-already-in-use' || error?.code === 'auth/invalid-email'
      ? emailInput
      : error?.code === 'auth/weak-password'
        ? passwordInput
        : null;
    showError(formatFirebaseError(error), focusField);
  }
}

emailInput?.addEventListener('input', syncTluBadge);
emailInput?.addEventListener('change', syncTluBadge);
form?.addEventListener('submit', handleSubmit);
bindPasswordToggles();
syncTluBadge();

watchAuthState((user) => {
  if (user && !isSubmitting) {
    window.location.href = REDIRECT_TARGET;
  }
});
