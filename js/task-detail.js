/**
 * BinB Task Detail Controller (task-detail.html)
 * - Reads ?projectId=...&taskId=... from URL
 * - Real-time `onSnapshot` on `projects/{projectId}/tasks/{taskId}`
 * - Checklist (`[{ id, text, completed }]`): live progress %, toggle/add/delete via `updateDoc`
 * - Comments (`projects/{projectId}/tasks/{taskId}/comments` ordered by `createdAt`):
 *   real-time `onSnapshot`, user avatars from `users`, add via `addDoc`
 * - Quick status `<select>` (`todo` | `inprogress` | `done`) via `updateDoc`
 * - Edit link (`task-form.html?projectId=...&taskId=...`) & Delete confirmation (`deleteDoc`)
 */

import {
  DEMO_MODE,
  db,
  firebaseFirestoreModule,
} from './firebase-config.js';
import { initAppShell, showToast } from './shell.js';

const DEMO_PROJECTS_KEY = 'binb-demo-projects';
const DEMO_TASKS_KEY = 'binb-demo-tasks';
const DEMO_COMMENTS_KEY = 'binb-demo-comments';
const DEMO_USERS_KEY = 'binb-demo-users';

const params = new URLSearchParams(window.location.search);
const projectId = params.get('projectId')?.trim() || '';
const taskId = params.get('taskId')?.trim() || '';

const errorSection = document.getElementById('detail-error');
const errorTitleEl = document.getElementById('detail-error-title');
const errorSubEl = document.getElementById('detail-error-sub');
const errorBackLink = document.getElementById('detail-error-back');

const detailWrap = document.getElementById('detail-wrap');
const backLink = document.getElementById('detail-back-link');
const titleEl = document.getElementById('detail-title');
const descEl = document.getElementById('detail-desc');

const checklistMetaEl = document.getElementById('checklist-meta');
const checklistBarEl = document.getElementById('checklist-progress-bar');
const checklistItemsEl = document.getElementById('checklist-items');
const checklistForm = document.getElementById('checklist-add-form');
const checklistInput = document.getElementById('checklist-input');
const checklistAddBtn = document.getElementById('checklist-add-btn');

const commentsCountEl = document.getElementById('comments-count');
const commentsListEl = document.getElementById('comments-list');
const commentForm = document.getElementById('comment-form');
const commentInput = document.getElementById('comment-input');
const commentSubmitBtn = document.getElementById('comment-submit-btn');

const statusSelect = document.getElementById('detail-status');
const priorityEl = document.getElementById('detail-priority');
const assigneeEl = document.getElementById('detail-assignee');
const dueEl = document.getElementById('detail-due');
const editBtn = document.getElementById('detail-edit-btn');
const deleteBtn = document.getElementById('detail-delete-btn');

const deleteModal = document.getElementById('delete-task-modal');
const deleteTaskNameEl = document.getElementById('delete-task-name');
const confirmDeleteBtn = document.getElementById('confirm-delete-task-btn');

let shellApi = null;
let currentTask = null;
let currentComments = [];
let userProfilesByKey = new Map();
let isSendingComment = false;
let isDeletingTask = false;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeStatus(raw) {
  if (raw === 'in_progress' || raw === 'inprogress') return 'inprogress';
  if (raw === 'done') return 'done';
  return 'todo';
}

function normalizePriority(raw) {
  const val = String(raw || 'medium').toLowerCase();
  if (val === 'high' || val === 'cao') return 'high';
  if (val === 'low' || val === 'thấp') return 'low';
  return 'medium';
}

function normalizeChecklist(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, idx) => ({
    id: item?.id || `ck-${idx}-${Date.now()}`,
    text: String(item?.text || '').trim(),
    completed: Boolean(item?.completed ?? item?.done),
  })).filter((item) => item.text.length > 0);
}

function getInitials(nameOrEmail) {
  const clean = String(nameOrEmail || '?').trim();
  if (!clean) return '?';
  const base = clean.includes('@') ? clean.split('@')[0] : clean;
  const parts = base.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return base.slice(0, 2).toUpperCase();
}

function getTimestampMillis(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  const parsed = Date.parse(ts);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function formatCommentTime(ts) {
  const ms = getTimestampMillis(ts);
  if (!ms) return 'Vừa xong';

  const diffSec = Math.floor((Date.now() - ms) / 1000);
  if (diffSec < 60) return 'Vừa xong';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} phút trước`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} giờ trước`;

  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  return `${hh}:${mm} · ${dd}/${mo}`;
}

function formatDueDate(rawDueDate) {
  if (!rawDueDate) return null;
  const str = typeof rawDueDate === 'string'
    ? rawDueDate.slice(0, 10)
    : typeof rawDueDate?.toDate === 'function'
      ? rawDueDate.toDate().toISOString().slice(0, 10)
      : '';
  if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;

  const [y, m, d] = str.split('-').map(Number);
  const due = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return {
    label: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`,
    isOverdue: due < today,
  };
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

function showDetailError(title, sub) {
  if (detailWrap) detailWrap.hidden = true;
  if (errorTitleEl) errorTitleEl.textContent = title;
  if (errorSubEl) errorSubEl.textContent = sub;
  if (errorBackLink) {
    errorBackLink.href = projectId
      ? `board.html?projectId=${encodeURIComponent(projectId)}`
      : 'projects.html';
    errorBackLink.textContent = projectId ? 'Quay lại bảng' : 'Quay lại dự án';
  }
  if (errorSection) errorSection.hidden = false;
}

/* ==========================================================================
   User Profile Resolution (Real Avatar Images from `users`)
   ========================================================================== */

function indexProfile(profile) {
  if (!profile) return;
  if (profile.uid) userProfilesByKey.set(`uid:${profile.uid}`, profile);
  if (profile.email) userProfilesByKey.set(`email:${profile.email.toLowerCase()}`, profile);
}

function lookupProfile({ uid, email }) {
  if (uid && userProfilesByKey.has(`uid:${uid}`)) {
    return userProfilesByKey.get(`uid:${uid}`);
  }
  if (email && userProfilesByKey.has(`email:${email.toLowerCase()}`)) {
    return userProfilesByKey.get(`email:${email.toLowerCase()}`);
  }
  return null;
}

async function resolveUserProfiles({ uids = [], emails = [] }) {
  if (shellApi?.profile) indexProfile(shellApi.profile);

  if (DEMO_MODE) {
    readDemoStore(DEMO_USERS_KEY).forEach(indexProfile);
    return;
  }

  const { collection, doc, getDoc, getDocs, query, where } = firebaseFirestoreModule;

  const missingUids = Array.from(new Set(uids.filter(Boolean))).filter(
    (uid) => !userProfilesByKey.has(`uid:${uid}`),
  );
  const missingEmails = Array.from(
    new Set(emails.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)),
  ).filter((email) => !userProfilesByKey.has(`email:${email}`));

  await Promise.all(
    missingUids.map(async (uid) => {
      try {
        const snap = await getDoc(doc(db, 'users', uid));
        if (snap.exists()) indexProfile({ uid, ...snap.data() });
      } catch {
        // Ignore individual lookup failures
      }
    }),
  );

  for (let i = 0; i < missingEmails.length; i += 10) {
    try {
      const chunk = missingEmails.slice(i, i + 10);
      const snap = await getDocs(
        query(collection(db, 'users'), where('email', 'in', chunk)),
      );
      snap.forEach((docSnap) => indexProfile({ uid: docSnap.id, ...docSnap.data() }));
    } catch {
      // Ignore query failures
    }
  }
}

function renderAvatarHtml(profile, fallbackName, className) {
  const label = profile?.displayName || fallbackName || '?';
  if (profile?.avatarData && profile.avatarData.trim()) {
    return `<span class="${className}"><img src="${escapeHtml(profile.avatarData)}" alt="${escapeHtml(label)}"></span>`;
  }
  return `<span class="${className}">${escapeHtml(getInitials(label))}</span>`;
}

/* ==========================================================================
   Render Task Detail, Checklist & Comments
   ========================================================================== */

function renderTask() {
  if (!currentTask) return;

  const boardUrl = `board.html?projectId=${encodeURIComponent(projectId)}`;
  if (backLink) backLink.href = boardUrl;
  if (editBtn) {
    editBtn.href = `task-form.html?projectId=${encodeURIComponent(projectId)}&taskId=${encodeURIComponent(taskId)}`;
  }

  const title = currentTask.title || 'Công việc';
  document.title = `${title} — BinB`;
  shellApi?.setTopbarTitle(title);

  if (titleEl) titleEl.textContent = title;

  if (descEl) {
    const desc = String(currentTask.description || '').trim();
    descEl.textContent = desc || 'Chưa có mô tả.';
    descEl.classList.toggle('is-empty', !desc);
  }

  // Right Panel: Status
  const status = normalizeStatus(currentTask.status);
  if (statusSelect) statusSelect.value = status;

  // Right Panel: Priority
  const priority = normalizePriority(currentTask.priority);
  if (priorityEl) {
    const label = priority === 'high' ? 'Cao' : priority === 'low' ? 'Thấp' : 'Trung bình';
    const dotClass =
      priority === 'high'
        ? 'status-dot--danger'
        : priority === 'low'
          ? 'status-dot--mint'
          : 'status-dot--warn';
    priorityEl.className = `prop-value prop-prio--${priority}`;
    priorityEl.innerHTML = `<span class="status-dot ${dotClass}" aria-hidden="true"></span><span>${label}</span>`;
  }

  // Right Panel: Assignee
  const assigneeEmail = String(currentTask.assigneeEmail || '').trim().toLowerCase();
  if (assigneeEl) {
    if (!assigneeEmail) {
      assigneeEl.className = 'prop-value is-muted';
      assigneeEl.textContent = 'Chưa phân công';
    } else {
      const profile = lookupProfile({ email: assigneeEmail });
      const displayName = profile?.displayName || assigneeEmail.split('@')[0];
      assigneeEl.className = 'prop-value';
      assigneeEl.innerHTML = `
        ${renderAvatarHtml(profile, displayName, 'prop-assignee-av')}
        <span class="prop-assignee-info">
          <span class="prop-assignee-name">${escapeHtml(displayName)}</span>
          <span class="prop-assignee-email">${escapeHtml(assigneeEmail)}</span>
        </span>
      `;
    }
  }

  // Right Panel: Due Date
  if (dueEl) {
    const due = formatDueDate(currentTask.dueDate);
    if (!due) {
      dueEl.className = 'prop-value is-muted ux-tabular';
      dueEl.textContent = 'Không có';
    } else {
      const isOverdue = due.isOverdue && status !== 'done';
      dueEl.className = `prop-value ux-tabular${isOverdue ? ' is-overdue' : ''}`;
      dueEl.textContent = due.label;
    }
  }

  renderChecklist();
}

function renderChecklist() {
  const items = normalizeChecklist(currentTask?.checklist);
  const total = items.length;
  const done = items.filter((item) => item.completed).length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  if (checklistMetaEl) checklistMetaEl.textContent = `${done}/${total} · ${pct}%`;
  if (checklistBarEl) {
    checklistBarEl.style.width = `${pct}%`;
    checklistBarEl.classList.toggle('is-complete', total > 0 && done === total);
  }

  if (!checklistItemsEl) return;

  if (!total) {
    checklistItemsEl.innerHTML = '<div class="checklist-empty">Chưa có mục việc con nào.</div>';
    return;
  }

  checklistItemsEl.innerHTML = items
    .map(
      (item) => `
      <div class="checklist-row${item.completed ? ' is-done' : ''}" data-item-id="${escapeHtml(item.id)}">
        <label class="checklist-label">
          <input
            type="checkbox"
            class="checklist-cb"
            data-toggle-item="${escapeHtml(item.id)}"
            ${item.completed ? 'checked' : ''}
          >
          <span class="checklist-text">${escapeHtml(item.text)}</span>
        </label>
        <button
          type="button"
          class="checklist-del"
          data-delete-item="${escapeHtml(item.id)}"
          aria-label="Xóa mục ${escapeHtml(item.text)}"
          title="Xóa mục"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M18 6 6 18"></path>
            <path d="m6 6 12 12"></path>
          </svg>
        </button>
      </div>`,
    )
    .join('');

  checklistItemsEl.querySelectorAll('[data-toggle-item]').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      const id = checkbox.getAttribute('data-toggle-item');
      handleToggleChecklistItem(id, checkbox.checked);
    });
  });

  checklistItemsEl.querySelectorAll('[data-delete-item]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-delete-item');
      handleDeleteChecklistItem(id);
    });
  });
}

function renderComments() {
  if (commentsCountEl) commentsCountEl.textContent = String(currentComments.length);
  if (!commentsListEl) return;

  if (!currentComments.length) {
    commentsListEl.innerHTML = '<div class="comments-empty">Chưa có bình luận nào.</div>';
    return;
  }

  commentsListEl.innerHTML = currentComments
    .map((comment) => {
      const profile = lookupProfile({
        uid: comment.authorUid,
        email: comment.authorEmail,
      });
      const authorName =
        profile?.displayName || comment.authorName || comment.authorEmail || 'Thành viên';

      return `
        <article class="comment-item">
          ${renderAvatarHtml(profile, authorName, 'comment-av')}
          <div class="comment-body">
            <div class="comment-meta">
              <span class="comment-author">${escapeHtml(authorName)}</span>
              <span class="comment-time">${escapeHtml(formatCommentTime(comment.createdAt))}</span>
            </div>
            <p class="comment-text">${escapeHtml(comment.text)}</p>
          </div>
        </article>
      `;
    })
    .join('');
}

/* ==========================================================================
   Persistence Helpers (Firestore + DEMO_MODE)
   ========================================================================== */

async function updateTaskFields(patch) {
  if (!currentTask) return;
  const nowIso = new Date().toISOString();
  const prev = currentTask;
  currentTask = { ...currentTask, ...patch, updatedAt: nowIso };
  renderTask();

  try {
    if (DEMO_MODE) {
      const tasks = readDemoStore(DEMO_TASKS_KEY);
      const next = tasks.map((t) =>
        t.id === taskId ? { ...t, ...patch, updatedAt: nowIso } : t,
      );
      writeDemoStore(DEMO_TASKS_KEY, next);
      window.dispatchEvent(new CustomEvent('binb:taskschange'));
    } else {
      const { doc, serverTimestamp, updateDoc } = firebaseFirestoreModule;
      await updateDoc(doc(db, 'projects', projectId, 'tasks', taskId), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    console.error('[BinB] Lỗi cập nhật công việc:', error);
    currentTask = prev;
    renderTask();
    showToast('Không thể lưu thay đổi.', 'danger');
  }
}

async function handleToggleChecklistItem(itemId, completed) {
  const items = normalizeChecklist(currentTask?.checklist).map((item) =>
    item.id === itemId ? { ...item, completed: Boolean(completed) } : item,
  );
  await updateTaskFields({ checklist: items });
}

async function handleAddChecklistItem(event) {
  event.preventDefault();
  const text = (checklistInput?.value || '').trim();
  if (!text) return;

  const items = normalizeChecklist(currentTask?.checklist);
  items.push({
    id: `ck-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    text,
    completed: false,
  });

  if (checklistInput) checklistInput.value = '';
  if (checklistAddBtn) checklistAddBtn.disabled = true;
  await updateTaskFields({ checklist: items });
  if (checklistAddBtn) checklistAddBtn.disabled = false;
  checklistInput?.focus();
}

async function handleDeleteChecklistItem(itemId) {
  const items = normalizeChecklist(currentTask?.checklist).filter(
    (item) => item.id !== itemId,
  );
  await updateTaskFields({ checklist: items });
}

async function handleStatusChange() {
  if (!statusSelect || !currentTask) return;
  const nextStatus = normalizeStatus(statusSelect.value);
  await updateTaskFields({ status: nextStatus });
  showToast('Đã cập nhật trạng thái công việc.', 'success');
}

async function handleAddComment(event) {
  event.preventDefault();
  if (isSendingComment || !currentTask) return;

  const text = (commentInput?.value || '').trim();
  if (!text) return;

  isSendingComment = true;
  if (commentSubmitBtn) commentSubmitBtn.disabled = true;

  const authorUid = shellApi?.user?.uid || '';
  const authorName = shellApi?.profile?.displayName || 'Thành viên';
  const authorEmail = (shellApi?.profile?.email || shellApi?.user?.email || '').toLowerCase();

  try {
    if (DEMO_MODE) {
      const store = readDemoStore(DEMO_COMMENTS_KEY);
      const item = {
        id: `cmt-${Date.now()}`,
        projectId,
        taskId,
        text,
        authorUid,
        authorName,
        authorEmail,
        createdAt: new Date().toISOString(),
      };
      store.push(item);
      writeDemoStore(DEMO_COMMENTS_KEY, store);
      currentComments = store.filter((c) => c.projectId === projectId && c.taskId === taskId);
      renderComments();
    } else {
      const { addDoc, collection, serverTimestamp } = firebaseFirestoreModule;
      await addDoc(collection(db, 'projects', projectId, 'tasks', taskId, 'comments'), {
        text,
        authorUid,
        authorName,
        authorEmail,
        createdAt: serverTimestamp(),
      });
    }

    if (commentInput) commentInput.value = '';
  } catch (error) {
    console.error('[BinB] Lỗi gửi bình luận:', error);
    showToast('Không thể gửi bình luận.', 'danger');
  } finally {
    isSendingComment = false;
    if (commentSubmitBtn) commentSubmitBtn.disabled = false;
    commentInput?.focus();
  }
}

/* ==========================================================================
   Delete Task Modal & Action
   ========================================================================== */

function openDeleteModal() {
  if (!currentTask) return;
  if (deleteTaskNameEl) deleteTaskNameEl.textContent = currentTask.title || 'công việc này';
  deleteModal?.classList.add('is-open');
  deleteModal?.setAttribute('aria-hidden', 'false');
}

function closeDeleteModal() {
  deleteModal?.classList.remove('is-open');
  deleteModal?.setAttribute('aria-hidden', 'true');
}

async function handleDeleteTask() {
  if (isDeletingTask || !currentTask) return;
  isDeletingTask = true;
  if (confirmDeleteBtn) {
    confirmDeleteBtn.disabled = true;
    confirmDeleteBtn.textContent = 'Đang xóa...';
  }

  try {
    if (DEMO_MODE) {
      const nextTasks = readDemoStore(DEMO_TASKS_KEY).filter((t) => t.id !== taskId);
      const nextComments = readDemoStore(DEMO_COMMENTS_KEY).filter(
        (c) => !(c.projectId === projectId && c.taskId === taskId),
      );
      writeDemoStore(DEMO_TASKS_KEY, nextTasks);
      writeDemoStore(DEMO_COMMENTS_KEY, nextComments);
    } else {
      const { collection, deleteDoc, doc, getDocs, writeBatch } = firebaseFirestoreModule;
      const commentsSnap = await getDocs(
        collection(db, 'projects', projectId, 'tasks', taskId, 'comments'),
      );
      if (!commentsSnap.empty) {
        const batch = writeBatch(db);
        commentsSnap.forEach((docSnap) => batch.delete(docSnap.ref));
        await batch.commit();
      }
      await deleteDoc(doc(db, 'projects', projectId, 'tasks', taskId));
    }

    window.location.replace(`board.html?projectId=${encodeURIComponent(projectId)}`);
  } catch (error) {
    console.error('[BinB] Lỗi xóa công việc:', error);
    showToast('Không thể xóa công việc.', 'danger');
    isDeletingTask = false;
    if (confirmDeleteBtn) {
      confirmDeleteBtn.disabled = false;
      confirmDeleteBtn.textContent = 'Xóa công việc';
    }
  }
}

/* ==========================================================================
   Real-Time Subscriptions
   ========================================================================== */

function startDetailSync() {
  if (DEMO_MODE) {
    const syncDemo = async () => {
      const projects = readDemoStore(DEMO_PROJECTS_KEY);
      const tasks = readDemoStore(DEMO_TASKS_KEY);
      const foundProject = projects.find((p) => p.id === projectId);
      const foundTask = tasks.find((t) => t.id === taskId && t.projectId === projectId);

      if (!foundProject || !foundTask) {
        showDetailError('Không tìm thấy công việc', 'Công việc không tồn tại hoặc đã bị xóa.');
        return;
      }

      currentTask = foundTask;
      currentComments = readDemoStore(DEMO_COMMENTS_KEY)
        .filter((c) => c.projectId === projectId && c.taskId === taskId)
        .sort((a, b) => getTimestampMillis(a.createdAt) - getTimestampMillis(b.createdAt));

      await resolveUserProfiles({
        uids: currentComments.map((c) => c.authorUid),
        emails: [currentTask.assigneeEmail, ...currentComments.map((c) => c.authorEmail)],
      });

      if (errorSection) errorSection.hidden = true;
      if (detailWrap) detailWrap.hidden = false;
      renderTask();
      renderComments();
    };

    syncDemo();
    window.addEventListener('storage', (event) => {
      if (
        event.key === DEMO_TASKS_KEY ||
        event.key === DEMO_COMMENTS_KEY ||
        event.key === DEMO_USERS_KEY
      ) {
        syncDemo();
      }
    });
    return;
  }

  const { collection, doc, onSnapshot, orderBy, query } = firebaseFirestoreModule;

  onSnapshot(
    doc(db, 'projects', projectId, 'tasks', taskId),
    async (taskSnap) => {
      if (!taskSnap.exists()) {
        showDetailError('Không tìm thấy công việc', 'Công việc không tồn tại hoặc đã bị xóa.');
        return;
      }

      currentTask = { id: taskSnap.id, ...taskSnap.data() };
      await resolveUserProfiles({
        emails: [currentTask.assigneeEmail],
      });

      if (errorSection) errorSection.hidden = true;
      if (detailWrap) detailWrap.hidden = false;
      renderTask();
    },
    (error) => {
      console.error('[BinB] Lỗi tải chi tiết công việc:', error);
      showDetailError('Không thể tải công việc', 'Kiểm tra kết nối hoặc quyền truy cập Firestore.');
    },
  );

  const commentsQuery = query(
    collection(db, 'projects', projectId, 'tasks', taskId, 'comments'),
    orderBy('createdAt', 'asc'),
  );

  onSnapshot(
    commentsQuery,
    async (commentsSnap) => {
      const list = [];
      commentsSnap.forEach((docSnap) => {
        list.push({ id: docSnap.id, ...docSnap.data() });
      });
      currentComments = list;

      await resolveUserProfiles({
        uids: list.map((c) => c.authorUid),
        emails: list.map((c) => c.authorEmail),
      });

      renderComments();
    },
    (error) => {
      console.error('[BinB] Lỗi đồng bộ bình luận:', error);
    },
  );
}

/* ==========================================================================
   Bootstrap Page
   ========================================================================== */

shellApi = await initAppShell({
  activeNav: 'projects',
  title: 'Chi tiết công việc',
});

checklistForm?.addEventListener('submit', handleAddChecklistItem);
commentForm?.addEventListener('submit', handleAddComment);
commentInput?.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault();
    commentForm?.requestSubmit();
  }
});

statusSelect?.addEventListener('change', handleStatusChange);
deleteBtn?.addEventListener('click', openDeleteModal);
confirmDeleteBtn?.addEventListener('click', handleDeleteTask);

document.querySelectorAll('[data-close-modal="delete-task-modal"]').forEach((btn) => {
  btn.addEventListener('click', closeDeleteModal);
});

deleteModal?.addEventListener('click', (event) => {
  if (event.target === deleteModal) closeDeleteModal();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && deleteModal?.classList.contains('is-open')) {
    closeDeleteModal();
  }
});

if (!projectId || !taskId) {
  showDetailError('Thiếu thông tin công việc', 'Liên kết không chứa đủ mã dự án hoặc mã công việc.');
} else {
  startDetailSync();
}
