/**
 * BinB Login Controller (login.html)
 * - Exact Lucian UX/UI Prompt #402 spring stack state machine:
 *   .u402, .u402-st, .u402-b, .is-gone, .is-pick, .is-busy, .is-ok
 * - Supports exactly 3 methods:
 *   1) Email + Password (signInWithEmailAndPassword)
 *   2) Facebook (FacebookAuthProvider + signInWithPopup)
 *   3) Mail Trường Thủy Lợi (@e.tlu.edu.vn / @tlu.edu.vn + Google OAuth hd=tlu.edu.vn)
 * - On success: .is-ok ("Đã kết nối") -> 700ms -> projects.html
 */

import './theme.js';
import {
  DEMO_MODE,
  auth,
  firebaseAuthModule,
  setDemoUser,
  watchAuthState,
} from './firebase-config.js';

const REDIRECT_TARGET = 'projects.html';
const SUCCESS_DELAY_MS = 700;
const TLU_DOMAIN_REGEX = /^[^\s@]+@(e\.)?tlu\.edu\.vn$/i;

const buttons = Array.from(document.querySelectorAll('.u402-b'));
const drawer = document.getElementById('u402-drawer');
const form = document.getElementById('auth-form');
const emailInput = document.getElementById('auth-email');
const emailLabel = document.getElementById('auth-email-label');
const passwordInput = document.getElementById('auth-password');
const submitBtn = document.getElementById('auth-submit-btn');
const tluGoogleWrap = document.getElementById('tlu-google-wrap');
const tluGoogleBtn = document.getElementById('tlu-google-btn');
const resetBtn = document.getElementById('auth-reset-btn');
const alertBox = document.getElementById('auth-alert');

let activeProvider = null;
let isLocked = false;
let isCompletingLogin = false;

function sleep(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function getButtonByProvider(provider) {
  return buttons.find((btn) => btn.dataset.provider === provider) || null;
}

function setButtonLabel(btn, text) {
  const lb = btn?.querySelector('.u402-lb');
  if (lb) lb.textContent = text;
}

function showError(message) {
  if (!alertBox) return;
  alertBox.textContent = message;
  alertBox.hidden = false;
}

function clearError() {
  if (!alertBox) return;
  alertBox.textContent = '';
  alertBox.hidden = true;
  emailInput?.classList.remove('is-error');
  passwordInput?.classList.remove('is-error');
}

function setFormDisabled(disabled) {
  if (emailInput) emailInput.disabled = disabled;
  if (passwordInput) passwordInput.disabled = disabled;
  if (submitBtn) submitBtn.disabled = disabled;
  if (tluGoogleBtn) tluGoogleBtn.disabled = disabled;
  if (resetBtn) resetBtn.disabled = disabled;
}

function openDrawerFor(provider) {
  const isTlu = provider === 'tlu';

  if (emailLabel) {
    emailLabel.textContent = isTlu ? 'Email Trường Thủy Lợi' : 'Email';
  }
  if (emailInput) {
    emailInput.placeholder = isTlu ? 'mssv@e.tlu.edu.vn' : 'ten@example.com';
    emailInput.value = '';
  }
  if (passwordInput) {
    passwordInput.value = '';
  }
  if (tluGoogleWrap) {
    tluGoogleWrap.hidden = !isTlu;
  }

  drawer?.classList.add('is-open');
  drawer?.setAttribute('aria-hidden', 'false');
  if (resetBtn) resetBtn.hidden = false;

  window.setTimeout(() => emailInput?.focus(), 180);
}

function closeDrawer() {
  drawer?.classList.remove('is-open');
  drawer?.setAttribute('aria-hidden', 'true');
  if (resetBtn) resetBtn.hidden = true;
}

function pickButton(provider) {
  activeProvider = provider;
  buttons.forEach((btn) => {
    const isTarget = btn.dataset.provider === provider;
    btn.classList.remove('is-busy', 'is-ok');
    btn.classList.toggle('is-pick', isTarget);
    btn.classList.toggle('is-gone', !isTarget);
    btn.setAttribute('aria-expanded', isTarget && provider !== 'facebook' ? 'true' : 'false');
    setButtonLabel(btn, btn.dataset.label || '');
  });
}

function resetStack() {
  if (isLocked) return;
  activeProvider = null;
  clearError();
  closeDrawer();
  buttons.forEach((btn) => {
    btn.disabled = false;
    btn.classList.remove('is-gone', 'is-pick', 'is-busy', 'is-ok');
    btn.removeAttribute('aria-expanded');
    setButtonLabel(btn, btn.dataset.label || '');
  });
}

function setBusy(provider, busyLabel = 'Đang kết nối...') {
  isLocked = true;
  clearError();
  setFormDisabled(true);
  const btn = getButtonByProvider(provider);
  if (!btn) return;
  btn.disabled = true;
  btn.classList.remove('is-ok');
  btn.classList.add('is-pick', 'is-busy');
  setButtonLabel(btn, busyLabel);
}

function clearBusy(provider, { keepFormOpen = true } = {}) {
  isLocked = false;
  setFormDisabled(false);
  const btn = getButtonByProvider(provider);
  if (btn) {
    btn.disabled = false;
    btn.classList.remove('is-busy', 'is-ok');
    setButtonLabel(btn, btn.dataset.label || '');
  }
  if (!keepFormOpen) {
    resetStack();
  }
}

async function completeLogin(provider, userProfile) {
  isCompletingLogin = true;
  closeDrawer();
  clearError();

  if (DEMO_MODE && userProfile) {
    setDemoUser(userProfile);
  }

  const btn = getButtonByProvider(provider);
  if (btn) {
    btn.classList.remove('is-busy');
    btn.classList.add('is-pick', 'is-ok');
    setButtonLabel(btn, 'Đã kết nối');
  }

  await sleep(SUCCESS_DELAY_MS);
  window.location.href = REDIRECT_TARGET;
}

function formatFirebaseError(error, provider) {
  const code = error?.code || '';

  switch (code) {
    case 'auth/invalid-email':
      return 'Địa chỉ email không đúng định dạng.';
    case 'auth/user-disabled':
      return 'Tài khoản này đã bị vô hiệu hóa.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Email hoặc mật khẩu không chính xác.';
    case 'auth/too-many-requests':
      return 'Thử quá nhiều lần. Vui lòng đợi một lát rồi đăng nhập lại.';
    case 'auth/operation-not-allowed':
      if (provider === 'facebook') {
        return 'Đăng nhập Facebook chưa được bật trên Firebase Console (Authentication → Sign-in method).';
      }
      if (provider === 'tlu') {
        return 'Phương thức đăng nhập Google/Email chưa được bật trên Firebase Console.';
      }
      return 'Phương thức đăng nhập này chưa được kích hoạt trên Firebase Console.';
    case 'auth/unauthorized-domain':
      return 'Tên miền hiện tại chưa được cấp phép trong Firebase Console.';
    case 'auth/popup-blocked':
      return 'Trình duyệt đã chặn cửa sổ bật lên. Vui lòng cho phép popup rồi thử lại.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Cửa sổ đăng nhập đã bị đóng trước khi hoàn tất.';
    case 'auth/account-exists-with-different-credential':
      return 'Email này đã liên kết với phương thức đăng nhập khác.';
    case 'auth/network-request-failed':
      return 'Lỗi kết nối mạng. Vui lòng kiểm tra Internet và thử lại.';
    default:
      return error?.message || 'Đăng nhập không thành công. Vui lòng thử lại.';
  }
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isTluEmail(value) {
  return TLU_DOMAIN_REGEX.test(value);
}

async function handleFacebookLogin() {
  pickButton('facebook');
  setBusy('facebook', 'Đang kết nối Facebook...');

  try {
    if (DEMO_MODE) {
      await sleep(480);
      await completeLogin('facebook', {
        uid: 'demo-fb-user',
        email: 'facebook.user@binb.demo',
        displayName: 'Tài khoản Facebook',
        provider: 'facebook',
      });
      return;
    }

    isCompletingLogin = true;
    const provider = new firebaseAuthModule.FacebookAuthProvider();
    await firebaseAuthModule.signInWithPopup(auth, provider);
    await completeLogin('facebook');
  } catch (error) {
    isCompletingLogin = false;
    clearBusy('facebook', { keepFormOpen: false });
    showError(formatFirebaseError(error, 'facebook'));
  }
}

async function handleTluGoogleLogin() {
  if (isLocked) return;
  setBusy('tlu', 'Đang kết nối Mail TLU...');

  try {
    if (DEMO_MODE) {
      await sleep(480);
      await completeLogin('tlu', {
        uid: 'demo-tlu-user',
        email: 'sinhvien@e.tlu.edu.vn',
        displayName: 'Sinh viên Thủy Lợi',
        provider: 'tlu-google',
      });
      return;
    }

    isCompletingLogin = true;
    const provider = new firebaseAuthModule.GoogleAuthProvider();
    provider.setCustomParameters({
      hd: 'tlu.edu.vn',
      prompt: 'select_account',
    });

    const cred = await firebaseAuthModule.signInWithPopup(auth, provider);
    const signedEmail = cred?.user?.email || '';

    if (!isTluEmail(signedEmail)) {
      await firebaseAuthModule.signOut(auth);
      isCompletingLogin = false;
      clearBusy('tlu', { keepFormOpen: true });
      showError('Vui lòng chọn email thuộc Trường Thủy Lợi (@tlu.edu.vn hoặc @e.tlu.edu.vn).');
      return;
    }

    await completeLogin('tlu');
  } catch (error) {
    isCompletingLogin = false;
    clearBusy('tlu', { keepFormOpen: true });
    showError(formatFirebaseError(error, 'tlu'));
  }
}

async function handleFormSubmit(event) {
  event.preventDefault();
  if (isLocked || !activeProvider) return;

  clearError();

  const email = (emailInput?.value || '').trim();
  const password = passwordInput?.value || '';

  if (activeProvider === 'tlu') {
    if (!isTluEmail(email)) {
      emailInput?.classList.add('is-error');
      emailInput?.focus();
      showError('Email phải kết thúc bằng @e.tlu.edu.vn hoặc @tlu.edu.vn.');
      return;
    }
  } else if (!isValidEmail(email)) {
    emailInput?.classList.add('is-error');
    emailInput?.focus();
    showError('Vui lòng nhập địa chỉ email hợp lệ.');
    return;
  }

  if (password.length < 6) {
    passwordInput?.classList.add('is-error');
    passwordInput?.focus();
    showError('Mật khẩu phải có ít nhất 6 ký tự.');
    return;
  }

  setBusy(activeProvider, 'Đang xác thực...');

  try {
    if (DEMO_MODE) {
      await sleep(450);
      await completeLogin(activeProvider, {
        uid: `demo-${activeProvider}-${Date.now()}`,
        email,
        displayName: email.split('@')[0],
        provider: activeProvider,
      });
      return;
    }

    isCompletingLogin = true;
    await firebaseAuthModule.signInWithEmailAndPassword(auth, email, password);
    await completeLogin(activeProvider);
  } catch (error) {
    isCompletingLogin = false;
    clearBusy(activeProvider, { keepFormOpen: true });
    showError(formatFirebaseError(error, activeProvider));
  }
}

// Wire Prompt #402 Stack Buttons
buttons.forEach((btn) => {
  btn.addEventListener('click', () => {
    if (isLocked) return;
    const provider = btn.dataset.provider;

    // Clicking the already-picked Email/TLU button collapses back to all 3 options
    if (activeProvider === provider && provider !== 'facebook') {
      resetStack();
      return;
    }

    clearError();

    if (provider === 'facebook') {
      handleFacebookLogin();
      return;
    }

    pickButton(provider);
    openDrawerFor(provider);
  });
});

form?.addEventListener('submit', handleFormSubmit);
tluGoogleBtn?.addEventListener('click', handleTluGoogleLogin);
resetBtn?.addEventListener('click', resetStack);

// Redirect away if already signed in before starting a login flow
watchAuthState((user) => {
  if (user && !isCompletingLogin) {
    window.location.href = REDIRECT_TARGET;
  }
});
