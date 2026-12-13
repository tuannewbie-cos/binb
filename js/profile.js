/**
 * BinB Profile & Spark-Free Avatar Uploader (profile.html)
 * - Center-crops uploaded image on HTML5 <canvas> -> 256x256px WebP/JPEG (quality 0.82, < 40KB Base64)
 * - Saves `avatarData` to Firestore `users/{uid}` (no Firebase Storage / Billing needed)
 * - Syncs topbar Prompt #408 Avatar Dropdown instantly without F5
 * - Updates `displayName`, `role`, `bio` to Firestore `users/{uid}` and Auth `updateProfile`
 * - Computes live personal stats (projects joined, in-progress tasks, completed tasks)
 */

import { getTheme, toggleTheme } from './theme.js';
import {
  DEMO_MODE,
  auth,
  db,
  firebaseAuthModule,
  firebaseFirestoreModule,
  setDemoUser,
} from './firebase-config.js';
import { logoutUser } from './auth-guard.js';
import { initAppShell, showToast } from './shell.js';

const DEMO_USERS_KEY = 'binb-demo-users';
const DEMO_PROJECTS_KEY = 'binb-demo-projects';
const DEMO_TASKS_KEY = 'binb-demo-tasks';
const TLU_DOMAIN_REGEX = /^[^\s@]+@(e\.)?tlu\.edu\.vn$/i;
const AVATAR_SIZE = 256;
const MAX_AVATAR_BYTES = 40 * 1024; // 40KB decoded payload budget

const DEFAULT_AVATAR_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8.5" r="3.75"></circle><path d="M4.5 20a7.5 7.5 0 0 1 15 0"></path></svg>`;

const avatarFrameEl = document.getElementById('profile-avatar-frame');
const displayNameEl = document.getElementById('profile-display-name');
const tluTagEl = document.getElementById('profile-tlu-tag');
const emailTextEl = document.getElementById('profile-email-text');
const joinedTextEl = document.getElementById('profile-joined-text');

const fileInput = document.getElementById('avatar-file-input');
const uploadBtn = document.getElementById('avatar-upload-btn');
const removeBtn = document.getElementById('avatar-remove-btn');

const statProjectsEl = document.getElementById('pstat-projects');
const statInProgressEl = document.getElementById('pstat-inprogress');
const statDoneEl = document.getElementById('pstat-done');

const formEl = document.getElementById('profile-form');
const emailInput = document.getElementById('prof-email');
const nameInput = document.getElementById('prof-name');
const roleSelect = document.getElementById('prof-role');
const bioInput = document.getElementById('prof-bio');
const errorEl = document.getElementById('prof-error');
const saveBtn = document.getElementById('prof-save-btn');

const themeBtn = document.getElementById('prof-theme-btn');
const themeStateEl = document.getElementById('prof-theme-state');
const logoutBtn = document.getElementById('prof-logout-btn');

let shellApi = null;
let currentProfile = null;
let isBusyAvatar = false;
let isSavingProfile = false;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function readDemoStore(key) {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeDemoStore(key, data) {
  try {
    window.localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // Ignore storage errors
  }
}

function formatJoinedDate(profile, user) {
  const raw = profile?.createdAt || user?.metadata?.creationTime || null;
  if (!raw) return 'Thành viên BinB';

  let dateObj = null;
  if (typeof raw?.toDate === 'function') {
    dateObj = raw.toDate();
  } else if (typeof raw?.seconds === 'number') {
    dateObj = new Date(raw.seconds * 1000);
  } else {
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) dateObj = new Date(parsed);
  }

  if (!dateObj) return 'Thành viên BinB';
  const dd = String(dateObj.getDate()).padStart(2, '0');
  const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
  const yyyy = dateObj.getFullYear();
  return `Tham gia ${dd}/${mm}/${yyyy}`;
}

function normalizeStatus(raw) {
  if (raw === 'in_progress' || raw === 'inprogress') return 'inprogress';
  if (raw === 'done') return 'done';
  return 'todo';
}

function syncThemeLabel() {
  if (themeStateEl) {
    themeStateEl.textContent = `(${getTheme() === 'dark' ? 'Tối' : 'Sáng'})`;
  }
}

/* ==========================================================================
   Render Profile State
   ========================================================================== */

function renderAvatar(avatarData, displayName) {
  if (!avatarFrameEl) return;
  const hasAvatar = Boolean(avatarData && avatarData.trim());
  if (hasAvatar) {
    avatarFrameEl.innerHTML = `<img src="${escapeHtml(avatarData)}" alt="${escapeHtml(displayName || 'Avatar')}">`;
  } else {
    avatarFrameEl.innerHTML = DEFAULT_AVATAR_SVG;
  }
  if (removeBtn) removeBtn.hidden = !hasAvatar;
}

function renderProfile() {
  if (!currentProfile) return;
  const email = currentProfile.email || '';
  const schoolTag =
    currentProfile.schoolTag || (TLU_DOMAIN_REGEX.test(email) ? 'Sinh viên TLU' : '');

  renderAvatar(currentProfile.avatarData, currentProfile.displayName);

  if (displayNameEl) displayNameEl.textContent = currentProfile.displayName || 'Người dùng';
  if (emailTextEl) emailTextEl.textContent = email;
  if (joinedTextEl) joinedTextEl.textContent = formatJoinedDate(currentProfile, shellApi?.user);
  if (tluTagEl) {
    tluTagEl.textContent = schoolTag || 'Sinh viên TLU';
    tluTagEl.hidden = !schoolTag;
  }

  if (emailInput) emailInput.value = email;
  if (nameInput) nameInput.value = currentProfile.displayName || '';
  if (roleSelect) roleSelect.value = currentProfile.role || 'Thành viên';
  if (bioInput) bioInput.value = currentProfile.bio || '';
}

function broadcastProfileUpdate(patch) {
  currentProfile = { ...currentProfile, ...patch };
  shellApi?.updateShellProfile(currentProfile);
  window.dispatchEvent(new CustomEvent('binb:profilechange', { detail: currentProfile }));
  renderProfile();
}

function saveDemoProfile(nextProfile) {
  const users = readDemoStore(DEMO_USERS_KEY);
  const idx = users.findIndex(
    (u) =>
      u.uid === nextProfile.uid ||
      (u.email && nextProfile.email && u.email.toLowerCase() === nextProfile.email.toLowerCase()),
  );
  if (idx >= 0) {
    users[idx] = { ...users[idx], ...nextProfile };
  } else {
    users.push(nextProfile);
  }
  writeDemoStore(DEMO_USERS_KEY, users);
  setDemoUser(nextProfile);
}

/* ==========================================================================
   Canvas Image Center-Crop, Resize (256x256) & Compression (< 40KB Base64)
   ========================================================================== */

function estimateDataUrlBytes(dataUrl) {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return dataUrl.length;
  const base64 = dataUrl.slice(commaIdx + 1);
  return Math.ceil((base64.length * 3) / 4);
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Không thể đọc tệp hình ảnh.'));
    };
    img.src = objectUrl;
  });
}

async function processAvatarFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Vui lòng chọn tệp ảnh hợp lệ (JPG, PNG, WebP).');
  }

  const img = await loadImageFromFile(file);
  const canvas = document.createElement('canvas');
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');

  const sw = img.naturalWidth || img.width;
  const sh = img.naturalHeight || img.height;
  const side = Math.min(sw, sh);
  const sx = Math.floor((sw - side) / 2);
  const sy = Math.floor((sh - side) / 2);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
  ctx.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);

  // Prefer WebP at quality 0.82; fallback cleanly to JPEG if WebP unsupported
  const probeWebp = canvas.toDataURL('image/webp', 0.82);
  const mime = probeWebp.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg';

  const qualitySteps = [0.82, 0.72, 0.62, 0.5];
  let result = '';

  for (const quality of qualitySteps) {
    result = canvas.toDataURL(mime, quality);
    if (estimateDataUrlBytes(result) <= MAX_AVATAR_BYTES) {
      return result;
    }
  }

  return result;
}

async function persistAvatarData(avatarData) {
  const uid = shellApi?.user?.uid || currentProfile?.uid;
  if (!uid) return;

  if (DEMO_MODE) {
    const next = { ...currentProfile, avatarData };
    saveDemoProfile(next);
    return;
  }

  const { doc, setDoc } = firebaseFirestoreModule;
  await setDoc(doc(db, 'users', uid), { avatarData }, { merge: true });
}

async function handleAvatarFileChange() {
  const file = fileInput?.files?.[0];
  if (fileInput) fileInput.value = '';
  if (!file || isBusyAvatar) return;

  isBusyAvatar = true;
  if (uploadBtn) {
    uploadBtn.disabled = true;
    uploadBtn.textContent = 'Đang xử lý...';
  }
  if (removeBtn) removeBtn.disabled = true;

  const previousAvatar = currentProfile?.avatarData || '';

  try {
    const base64Data = await processAvatarFile(file);
    // Instant local preview before/during save
    renderAvatar(base64Data, currentProfile?.displayName);
    await persistAvatarData(base64Data);
    broadcastProfileUpdate({ avatarData: base64Data });
    showToast('Đã cập nhật ảnh đại diện.', 'success');
  } catch (error) {
    console.error('[BinB] Lỗi tải ảnh đại diện:', error);
    renderAvatar(previousAvatar, currentProfile?.displayName);
    showToast(error?.message || 'Không thể lưu ảnh đại diện.', 'danger');
  } finally {
    isBusyAvatar = false;
    if (uploadBtn) {
      uploadBtn.disabled = false;
      uploadBtn.textContent = 'Tải ảnh lên';
    }
    if (removeBtn) removeBtn.disabled = false;
  }
}

async function handleRemoveAvatar() {
  if (isBusyAvatar) return;
  isBusyAvatar = true;
  if (removeBtn) removeBtn.disabled = true;

  try {
    await persistAvatarData('');
    broadcastProfileUpdate({ avatarData: '' });
    showToast('Đã xóa ảnh đại diện.', 'success');
  } catch (error) {
    console.error('[BinB] Lỗi xóa ảnh đại diện:', error);
    showToast('Không thể xóa ảnh đại diện.', 'danger');
  } finally {
    isBusyAvatar = false;
    if (removeBtn) removeBtn.disabled = false;
  }
}

/* ==========================================================================
   Save Profile Info (displayName, role, bio)
   ========================================================================== */

async function handleProfileSubmit(event) {
  event.preventDefault();
  if (isSavingProfile || !currentProfile) return;

  if (errorEl) {
    errorEl.textContent = '';
    errorEl.hidden = true;
  }
  nameInput?.classList.remove('is-error');

  const displayName = (nameInput?.value || '').trim();
  const role = roleSelect?.value || 'Thành viên';
  const bio = (bioInput?.value || '').trim();
  const email = currentProfile.email || '';
  const schoolTag =
    currentProfile.schoolTag || (TLU_DOMAIN_REGEX.test(email) ? 'Sinh viên TLU' : '');

  if (displayName.length < 2) {
    nameInput?.classList.add('is-error');
    nameInput?.focus();
    if (errorEl) {
      errorEl.textContent = 'Họ và tên phải có ít nhất 2 ký tự.';
      errorEl.hidden = false;
    }
    return;
  }

  isSavingProfile = true;
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Đang lưu...';
  }

  try {
    const patch = { displayName, role, bio, schoolTag };

    if (DEMO_MODE) {
      saveDemoProfile({ ...currentProfile, ...patch });
    } else {
      const { doc, setDoc } = firebaseFirestoreModule;
      const { updateProfile } = firebaseAuthModule;
      const uid = shellApi.user.uid;

      await Promise.all([
        setDoc(
          doc(db, 'users', uid),
          {
            uid,
            email,
            displayName,
            role,
            bio,
            schoolTag,
          },
          { merge: true },
        ),
        auth?.currentUser ? updateProfile(auth.currentUser, { displayName }) : Promise.resolve(),
      ]);
    }

    broadcastProfileUpdate(patch);
    showToast('Đã lưu thông tin hồ sơ.', 'success');
  } catch (error) {
    console.error('[BinB] Lỗi lưu hồ sơ:', error);
    if (errorEl) {
      errorEl.textContent = 'Không thể lưu thay đổi. Vui lòng thử lại.';
      errorEl.hidden = false;
    }
  } finally {
    isSavingProfile = false;
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Lưu thay đổi';
    }
  }
}

/* ==========================================================================
   Personal Stats (Projects Joined, In Progress Tasks, Completed Tasks)
   ========================================================================== */

async function loadPersonalStats() {
  const uid = shellApi?.user?.uid || '';
  const email = (currentProfile?.email || shellApi?.user?.email || '').trim().toLowerCase();

  let projectCount = 0;
  let inProgressCount = 0;
  let doneCount = 0;

  try {
    if (DEMO_MODE) {
      const projects = readDemoStore(DEMO_PROJECTS_KEY).filter((p) => {
        const members = Array.isArray(p.memberEmails)
          ? p.memberEmails.map((m) => String(m).toLowerCase())
          : [];
        return p.ownerId === uid || (email && members.includes(email));
      });
      const projectIds = new Set(projects.map((p) => p.id));
      projectCount = projectIds.size;

      const tasks = readDemoStore(DEMO_TASKS_KEY).filter(
        (t) =>
          projectIds.has(t.projectId) &&
          email &&
          String(t.assigneeEmail || '').trim().toLowerCase() === email,
      );

      tasks.forEach((t) => {
        const st = normalizeStatus(t.status);
        if (st === 'inprogress') inProgressCount += 1;
        else if (st === 'done') doneCount += 1;
      });
    } else if (email) {
      const { collection, getDocs, query, where } = firebaseFirestoreModule;
      const [ownedSnap, memberSnap] = await Promise.all([
        getDocs(query(collection(db, 'projects'), where('ownerId', '==', uid))),
        getDocs(query(collection(db, 'projects'), where('memberEmails', 'array-contains', email))),
      ]);

      const projectIds = new Set();
      ownedSnap.forEach((d) => projectIds.add(d.id));
      memberSnap.forEach((d) => projectIds.add(d.id));
      projectCount = projectIds.size;

      await Promise.all(
        Array.from(projectIds).map(async (projId) => {
          const snap = await getDocs(
            query(
              collection(db, 'projects', projId, 'tasks'),
              where('assigneeEmail', '==', email),
            ),
          );
          snap.forEach((docSnap) => {
            const st = normalizeStatus(docSnap.data()?.status);
            if (st === 'inprogress') inProgressCount += 1;
            else if (st === 'done') doneCount += 1;
          });
        }),
      );
    }
  } catch (error) {
    console.warn('[BinB] Không thể tính thống kê cá nhân:', error);
  }

  if (statProjectsEl) statProjectsEl.textContent = String(projectCount);
  if (statInProgressEl) statInProgressEl.textContent = String(inProgressCount);
  if (statDoneEl) statDoneEl.textContent = String(doneCount);
}

/* ==========================================================================
   Bootstrap Page
   ========================================================================== */

shellApi = await initAppShell({
  activeNav: 'profile',
  title: 'Hồ sơ',
});

currentProfile = { ...shellApi.profile };
renderProfile();
syncThemeLabel();

uploadBtn?.addEventListener('click', () => fileInput?.click());
fileInput?.addEventListener('change', handleAvatarFileChange);
removeBtn?.addEventListener('click', handleRemoveAvatar);
formEl?.addEventListener('submit', handleProfileSubmit);

themeBtn?.addEventListener('click', () => {
  toggleTheme();
  syncThemeLabel();
});

window.addEventListener('binb:themechange', syncThemeLabel);

logoutBtn?.addEventListener('click', async () => {
  logoutBtn.disabled = true;
  await logoutUser({ redirectTo: 'login.html' });
});

loadPersonalStats();
