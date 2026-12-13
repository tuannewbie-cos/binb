/**
 * BinB Unified Gemini-Style Workspace Shell (Phases 4–9)
 * - Renders collapsible left sidebar (--ux-surface-2) + hairline topbar
 * - Renders exact Lucian UX/UI Prompt #408 Avatar Dropdown (.u408)
 * - Handles keyboard navigation (ArrowUp/Down/Home/End/Escape), outside click, theme toggle, signOut
 * - Exports initAppShell(), showToast()
 */

import { getTheme, toggleTheme } from './theme.js';
import { logoutUser, requireAuth } from './auth-guard.js';

const SIDEBAR_STORAGE_KEY = 'binb-sidebar-collapsed';

const NAV_ITEMS = [
  {
    id: 'projects',
    label: 'Dự án',
    href: 'projects.html',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="3" width="7" height="7" rx="1.5"></rect><rect x="3" y="14" width="7" height="7" rx="1.5"></rect><rect x="14" y="14" width="7" height="7" rx="1.5"></rect></svg>`,
  },
  {
    id: 'my-tasks',
    label: 'Việc của tôi',
    href: 'my-tasks.html',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11l3 3L22 4"></path><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path></svg>`,
  },
  {
    id: 'profile',
    label: 'Hồ sơ',
    href: 'profile.html',
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"></circle><path d="M20 21a8 8 0 0 0-16 0"></path></svg>`,
  },
];

const DEFAULT_AVATAR_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8.5" r="3.75"></circle><path d="M4.5 20a7.5 7.5 0 0 1 15 0"></path></svg>`;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function readCollapsedState() {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeCollapsedState(collapsed) {
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

function renderAvatarContent(profile) {
  const avatarData = profile?.avatarData;
  if (avatarData && typeof avatarData === 'string' && avatarData.trim()) {
    return `<img src="${escapeHtml(avatarData)}" alt="${escapeHtml(profile.displayName || 'Avatar')}" style="width:100%;height:100%;object-fit:cover">`;
  }
  return DEFAULT_AVATAR_SVG;
}

function getThemeLabel() {
  return getTheme() === 'dark' ? 'Tối' : 'Sáng';
}

function ensureToastRegion() {
  let region = document.getElementById('ux-toast-region');
  if (!region) {
    region = document.createElement('div');
    region.id = 'ux-toast-region';
    region.className = 'toast-region';
    region.setAttribute('aria-live', 'polite');
    document.body.appendChild(region);
  }
  return region;
}

export function showToast(message, type = 'info', duration = 3000) {
  const region = ensureToastRegion();
  const toast = document.createElement('div');
  const variantClass =
    type === 'success'
      ? ' toast-success'
      : type === 'warn'
        ? ' toast-warn'
        : type === 'danger'
          ? ' toast-danger'
          : '';
  toast.className = `toast${variantClass}`;
  toast.textContent = message;
  region.appendChild(toast);

  window.setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(6px)';
    toast.style.transition = 'opacity 160ms var(--ux-ease), transform 160ms var(--ux-ease)';
    window.setTimeout(() => toast.remove(), 180);
  }, duration);
}

function bindAvatarDropdown(rootEl) {
  const trigger = rootEl.querySelector('.u408-tr');
  const menu = rootEl.querySelector('.u408-m');
  const themeBtn = rootEl.querySelector('[data-u408-theme]');
  const themeMeta = rootEl.querySelector('[data-u408-theme-meta]');
  const signOutBtn = rootEl.querySelector('[data-u408-signout]');

  const getItems = () => Array.from(menu.querySelectorAll('.u408-it'));

  function setOpen(open, { focusFirst = false, restoreFocus = false } = {}) {
    rootEl.classList.toggle('is-open', open);
    trigger.setAttribute('aria-expanded', String(open));
    if (open && focusFirst) {
      const items = getItems();
      if (items[0]) items[0].focus();
    } else if (!open && restoreFocus) {
      trigger.focus();
    }
  }

  function isOpen() {
    return rootEl.classList.contains('is-open');
  }

  trigger.addEventListener('click', (event) => {
    event.stopPropagation();
    setOpen(!isOpen());
  });

  trigger.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setOpen(true, { focusFirst: true });
    }
  });

  menu.addEventListener('keydown', (event) => {
    const items = getItems();
    const index = items.indexOf(document.activeElement);

    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false, { restoreFocus: true });
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = items[(index + 1) % items.length];
      next?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prev = items[(index - 1 + items.length) % items.length];
      prev?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  });

  document.addEventListener('click', (event) => {
    if (isOpen() && !rootEl.contains(event.target)) {
      setOpen(false);
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isOpen()) {
      setOpen(false, { restoreFocus: true });
    }
  });

  themeBtn?.addEventListener('click', () => {
    toggleTheme();
    if (themeMeta) themeMeta.textContent = getThemeLabel();
  });

  window.addEventListener('binb:themechange', () => {
    if (themeMeta) themeMeta.textContent = getThemeLabel();
  });

  signOutBtn?.addEventListener('click', async () => {
    signOutBtn.disabled = true;
    await logoutUser({ redirectTo: 'login.html' });
  });
}

export async function initAppShell({
  activeNav = 'projects',
  title = 'Dự án',
  topbarActionsHtml = '',
  onNewProject = null,
} = {}) {
  const { user, profile } = await requireAuth({ redirectTo: 'login.html' });

  const shell = document.getElementById('app-shell');
  const sidebarMount = document.getElementById('app-sidebar');
  const topbarMount = document.getElementById('app-topbar');

  if (!shell || !sidebarMount || !topbarMount) {
    throw new Error('[BinB] Thiếu khung #app-shell, #app-sidebar hoặc #app-topbar.');
  }

  if (readCollapsedState()) {
    shell.classList.add('is-collapsed');
  }

  // Render Sidebar
  sidebarMount.innerHTML = `
    <div class="app-sidebar-top">
      <a class="brand" href="projects.html" aria-label="BinB">
        <span class="brand-mark" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <rect x="2" y="2.5" width="3.5" height="11" rx="1" fill="currentColor"></rect>
            <rect x="6.5" y="2.5" width="3.5" height="7.5" rx="1" fill="currentColor"></rect>
            <rect x="11" y="2.5" width="3" height="9.5" rx="1" fill="currentColor" opacity="0.65"></rect>
          </svg>
        </span>
        <span class="app-sidebar-brand-text">BinB</span>
      </a>

      <button
        type="button"
        id="sidebar-collapse-btn"
        class="btn btn-icon"
        aria-label="Thu gọn thanh bên"
        title="Thu gọn / mở thanh bên"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="2"></rect>
          <path d="M9 3v18"></path>
        </svg>
      </button>
    </div>

    <button type="button" id="sidebar-new-project" class="btn btn-primary app-sidebar-cta" title="Dự án mới">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M12 5v14"></path>
        <path d="M5 12h14"></path>
      </svg>
      <span class="app-cta-label">Dự án mới</span>
    </button>

    <nav class="app-sidebar-nav" aria-label="Điều hướng không gian làm việc">
      ${NAV_ITEMS.map(
        (item) => `
        <a
          class="app-nav-item${item.id === activeNav ? ' is-active' : ''}"
          href="${item.href}"
          title="${escapeHtml(item.label)}"
          ${item.id === activeNav ? 'aria-current="page"' : ''}
        >
          ${item.icon}
          <span class="app-nav-label">${escapeHtml(item.label)}</span>
        </a>`,
      ).join('')}
    </nav>
  `;

  // Mobile Sidebar Backdrop
  let backdrop = document.getElementById('app-sidebar-backdrop');
  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = 'app-sidebar-backdrop';
    backdrop.className = 'app-sidebar-backdrop';
    shell.appendChild(backdrop);
  }

  // Render Topbar with exact Prompt #408 Avatar Dropdown
  topbarMount.innerHTML = `
    <div class="app-topbar-left">
      <button
        type="button"
        id="mobile-menu-btn"
        class="btn btn-icon app-mobile-menu"
        aria-label="Mở menu điều hướng"
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 6h18"></path>
          <path d="M3 12h18"></path>
          <path d="M3 18h18"></path>
        </svg>
      </button>
      <h1 id="app-topbar-title" class="app-topbar-title">${escapeHtml(title)}</h1>
    </div>

    <div class="app-topbar-right">
      ${topbarActionsHtml}
      <div class="u408" id="u408-avatar-menu">
        <button
          type="button"
          class="u408-tr"
          aria-haspopup="menu"
          aria-expanded="false"
          aria-label="Menu tài khoản"
        >
          <span class="u408-av" id="u408-av">${renderAvatarContent(profile)}</span>
          <span class="u408-dot" aria-hidden="true"></span>
        </button>

        <div class="u408-m" role="menu" aria-label="Tài khoản">
          <div class="u408-hd">
            <div class="u408-nm" id="u408-name">${escapeHtml(profile.displayName)}</div>
            <div class="u408-em" id="u408-email">${escapeHtml(profile.email)}</div>
          </div>

          <a class="u408-it" role="menuitem" style="--i:0" href="profile.html">
            <span class="u408-it-l">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"></circle><path d="M20 21a8 8 0 0 0-16 0"></path></svg>
              <span>Hồ sơ</span>
            </span>
          </a>

          <a class="u408-it" role="menuitem" style="--i:1" href="my-tasks.html">
            <span class="u408-it-l">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11l3 3L22 4"></path><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path></svg>
              <span>Việc của tôi</span>
            </span>
          </a>

          <button type="button" class="u408-it" role="menuitem" style="--i:2" data-u408-theme>
            <span class="u408-it-l">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path></svg>
              <span>Giao diện Sáng / Tối</span>
            </span>
            <span class="u408-it-meta" data-u408-theme-meta>${getThemeLabel()}</span>
          </button>

          <hr class="u408-hr">

          <button type="button" class="u408-it is-out" role="menuitem" style="--i:3" data-u408-signout>
            <span class="u408-it-l">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
              <span>Đăng xuất</span>
            </span>
          </button>
        </div>
      </div>
    </div>
  `;

  // Bind Sidebar Collapse & Mobile Drawer
  const collapseBtn = document.getElementById('sidebar-collapse-btn');
  const mobileMenuBtn = document.getElementById('mobile-menu-btn');
  const newProjectBtn = document.getElementById('sidebar-new-project');

  function setMobileOpen(open) {
    sidebarMount.classList.toggle('is-open', open);
    backdrop.classList.toggle('is-open', open);
  }

  collapseBtn?.addEventListener('click', () => {
    if (window.matchMedia('(max-width: 860px)').matches) {
      setMobileOpen(false);
      return;
    }
    const next = !shell.classList.contains('is-collapsed');
    shell.classList.toggle('is-collapsed', next);
    writeCollapsedState(next);
  });

  mobileMenuBtn?.addEventListener('click', () => setMobileOpen(true));
  backdrop.addEventListener('click', () => setMobileOpen(false));

  newProjectBtn?.addEventListener('click', () => {
    setMobileOpen(false);
    if (typeof onNewProject === 'function') {
      onNewProject();
    } else {
      window.location.href = 'projects.html?new=1';
    }
  });

  // Bind Prompt #408 Avatar Menu
  const avatarMenuRoot = document.getElementById('u408-avatar-menu');
  if (avatarMenuRoot) {
    bindAvatarDropdown(avatarMenuRoot);
  }

  // Live profile sync helper (for profile.html avatar/name edits)
  function updateShellProfile(nextProfile) {
    const merged = { ...profile, ...nextProfile };
    const avEl = document.getElementById('u408-av');
    const nameEl = document.getElementById('u408-name');
    const emailEl = document.getElementById('u408-email');
    if (avEl) avEl.innerHTML = renderAvatarContent(merged);
    if (nameEl) nameEl.textContent = merged.displayName || '';
    if (emailEl) emailEl.textContent = merged.email || '';
  }

  window.addEventListener('binb:profilechange', (event) => {
    if (event.detail) updateShellProfile(event.detail);
  });

  function setTopbarTitle(nextTitle) {
    const titleEl = document.getElementById('app-topbar-title');
    if (titleEl) titleEl.textContent = nextTitle;
  }

  // Reveal shell cleanly after auth resolves
  shell.hidden = false;

  return {
    user,
    profile,
    updateShellProfile,
    setTopbarTitle,
    showToast,
  };
}
