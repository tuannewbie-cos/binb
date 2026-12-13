/**
 * BinB Theme Controller
 * - No-FOUC initialization (paired with inline <head> snippet)
 * - Persists `data-theme="light" | "dark"` in localStorage
 * - Exports toggleTheme(), setTheme(), getTheme(), initTheme(), bindThemeControls()
 * - Keyboard shortcuts: Ctrl+Shift+L, Cmd+Shift+L, Cmd+R (outside text inputs)
 */

export const THEME_STORAGE_KEY = 'binb-theme';

function isValidTheme(value) {
  return value === 'light' || value === 'dark';
}

function getSystemTheme() {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function readStoredTheme() {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isValidTheme(saved) ? saved : null;
  } catch {
    return null;
  }
}

function applyThemeToDOM(theme) {
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.style.colorScheme = theme;
  syncToggleButtons(theme);
}

function syncToggleButtons(theme) {
  const isDark = theme === 'dark';
  const label = isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối';
  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(isDark));
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', `${label} (Ctrl+Shift+L)`);
  });
}

export function getTheme() {
  const current = document.documentElement.getAttribute('data-theme');
  if (isValidTheme(current)) return current;
  return readStoredTheme() || getSystemTheme();
}

export function setTheme(theme, { persist = true } = {}) {
  const next = isValidTheme(theme) ? theme : 'light';
  applyThemeToDOM(next);
  if (persist) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Storage unavailable (e.g. strict privacy mode)
    }
  }
  window.dispatchEvent(new CustomEvent('binb:themechange', { detail: { theme: next } }));
  return next;
}

export function toggleTheme() {
  return setTheme(getTheme() === 'dark' ? 'light' : 'dark');
}

export function initTheme() {
  const initial = readStoredTheme() || getSystemTheme();
  applyThemeToDOM(initial);
  return initial;
}

function isEditableTarget(target) {
  if (!target || !(target instanceof Element)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

let listenersBound = false;

export function bindThemeControls() {
  syncToggleButtons(getTheme());
  if (listenersBound) return;
  listenersBound = true;

  document.addEventListener('click', (event) => {
    const trigger = event.target instanceof Element
      ? event.target.closest('[data-theme-toggle]')
      : null;
    if (trigger) {
      event.preventDefault();
      toggleTheme();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (isEditableTarget(event.target)) return;
    const key = event.key.toLowerCase();
    const isCtrlOrCmdShiftL = (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && key === 'l';
    const isCmdR = event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && key === 'r';

    if (isCtrlOrCmdShiftL || isCmdR) {
      event.preventDefault();
      toggleTheme();
    }
  });

  window.addEventListener('storage', (event) => {
    if (event.key === THEME_STORAGE_KEY && isValidTheme(event.newValue)) {
      applyThemeToDOM(event.newValue);
    }
  });
}

// Run immediately on module evaluation (safe & idempotent)
initTheme();
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bindThemeControls, { once: true });
} else {
  bindThemeControls();
}
