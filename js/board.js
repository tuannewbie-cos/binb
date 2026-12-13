/**
 * BinB Kanban Board Controller (board.html)
 * - Reads `?projectId=...` from URL, handles missing/not-found cleanly
 * - Loads member profiles (including real `avatarData`) from Firestore `users`
 * - Real-time `onSnapshot` on `projects/{projectId}` & `projects/{projectId}/tasks`
 * - Pure HTML5 Drag & Drop API (dragstart, dragover, dragleave, drop) updating
 *   `status` ("todo" | "inprogress" | "done") and `updatedAt`
 * - Quick search by title, priority filter, invite member via `arrayUnion`
 */

import {
  DEMO_MODE,
  db,
  firebaseFirestoreModule,
} from './firebase-config.js';
import { initAppShell, showToast } from './shell.js';

const DEMO_PROJECTS_KEY = 'binb-demo-projects';
const DEMO_TASKS_KEY = 'binb-demo-tasks';
const DEMO_USERS_KEY = 'binb-demo-users';
const STATUSES = ['todo', 'inprogress', 'done'];

const errorSection = document.getElementById('board-error');
const errorTitle = document.getElementById('board-error-title');
const errorSub = document.getElementById('board-error-sub');
const boardWrap = document.getElementById('board-wrap');

const projectNameEl = document.getElementById('board-project-name');
const membersEl = document.getElementById('board-members');
const searchInput = document.getElementById('board-search-input');
const priorityFilter = document.getElementById('board-priority-filter');
const inviteOpenBtn = document.getElementById('invite-open-btn');
const addTaskMainBtn = document.getElementById('add-task-main-btn');

const inviteModal = document.getElementById('invite-modal');
const inviteForm = document.getElementById('invite-form');
const inviteEmailInput = document.getElementById('invite-email-input');
const inviteCurrentList = document.getElementById('invite-current-list');
const inviteErrorEl = document.getElementById('invite-modal-error');
const inviteSubmitBtn = document.getElementById('invite-submit-btn');

let shellApi = null;
let currentProject = null;
let allTasks = [];
let userProfilesByEmail = new Map();
let searchQuery = '';
let selectedPriority = 'all';
let draggedTaskId = null;
let suppressClickUntil = 0;
let isInviting = false;

const projectId = new URLSearchParams(window.location.search).get('projectId')?.trim() || '';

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

function getPriorityLabel(priority) {
  if (priority === 'high') return 'Cao';
  if (priority === 'low') return 'Thấp';
  return 'Trung bình';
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

function formatDueDate(rawDueDate) {
  if (!rawDueDate) return null;
  const dateStr = typeof rawDueDate === 'string'
    ? rawDueDate.slice(0, 10)
    : typeof rawDueDate?.toDate === 'function'
      ? rawDueDate.toDate().toISOString().slice(0, 10)
      : '';
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;

  const [y, m, d] = dateStr.split('-').map(Number);
  const due = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return {
    label: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`,
    isOverdue: due < today,
  };
}

function getTimestampMillis(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  const parsed = Date.parse(ts);
  return Number.isNaN(parsed) ? 0 : parsed;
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

function showBoardError(title, sub) {
  if (boardWrap) boardWrap.hidden = true;
  if (errorTitle) errorTitle.textContent = title;
  if (errorSub) errorSub.textContent = sub;
  if (errorSection) errorSection.hidden = false;
  shellApi?.setTopbarTitle('Bảng công việc');
}

/* ==========================================================================
   User Profile Resolution (Real Avatar Images from `users` collection)
   ========================================================================== */

async function loadProfilesForEmails(emails) {
  const normalized = Array.from(
    new Set(
      (emails || [])
        .map((e) => String(e || '').trim().toLowerCase())
        .filter(Boolean),
    ),
  );
  if (!normalized.length) return;

  // Always seed current user profile first
  if (shellApi?.profile?.email) {
    userProfilesByEmail.set(shellApi.profile.email.toLowerCase(), shellApi.profile);
  }

  if (DEMO_MODE) {
    const demoUsers = readDemoStore(DEMO_USERS_KEY);
    demoUsers.forEach((u) => {
      if (u.email) userProfilesByEmail.set(u.email.toLowerCase(), u);
    });
    return;
  }

  const missing = normalized.filter((email) => !userProfilesByEmail.has(email));
  if (!missing.length) return;

  try {
    const { collection, getDocs, query, where } = firebaseFirestoreModule;
    // Firestore `in` supports up to 10 values per query
    for (let i = 0; i < missing.length; i += 10) {
      const chunk = missing.slice(i, i + 10);
      const snap = await getDocs(
        query(collection(db, 'users'), where('email', 'in', chunk)),
      );
      snap.forEach((docSnap) => {
        const data = docSnap.data();
        if (data?.email) {
          userProfilesByEmail.set(data.email.toLowerCase(), data);
        }
      });
    }
  } catch (error) {
    console.warn('[BinB] Không thể tải danh sách hồ sơ thành viên:', error);
  }
}

function renderAvatarHtml(email, className) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const profile = userProfilesByEmail.get(cleanEmail);
  const displayName = profile?.displayName || cleanEmail;
  const tooltip = profile?.displayName
    ? `${profile.displayName} (${cleanEmail})`
    : cleanEmail;

  if (profile?.avatarData && profile.avatarData.trim()) {
    return `<span class="${className}" title="${escapeHtml(tooltip)}"><img src="${escapeHtml(profile.avatarData)}" alt="${escapeHtml(displayName)}"></span>`;
  }
  return `<span class="${className}" title="${escapeHtml(tooltip)}">${escapeHtml(getInitials(displayName))}</span>`;
}

/* ==========================================================================
   Render Board Header & Columns
   ========================================================================== */

function renderBoardHeader() {
  if (!currentProject) return;

  const name = currentProject.name || 'Dự án';
  document.title = `${name} — BinB`;
  shellApi?.setTopbarTitle(name);
  if (projectNameEl) projectNameEl.textContent = name;

  if (addTaskMainBtn) {
    addTaskMainBtn.href = `task-form.html?projectId=${encodeURIComponent(projectId)}`;
  }

  document.querySelectorAll('[data-col-add]').forEach((link) => {
    const status = link.getAttribute('data-col-add');
    link.href = `task-form.html?projectId=${encodeURIComponent(projectId)}&status=${encodeURIComponent(status)}`;
  });

  const memberEmails = Array.isArray(currentProject.memberEmails)
    ? currentProject.memberEmails
    : [];

  if (membersEl) {
    const visible = memberEmails.slice(0, 5);
    const extra = memberEmails.length - visible.length;
    membersEl.innerHTML =
      visible.map((email) => renderAvatarHtml(email, 'board-member-av')).join('') +
      (extra > 0
        ? `<span class="board-member-av board-member-more" title="+${extra} thành viên">+${extra}</span>`
        : '');
  }

  if (inviteCurrentList) {
    inviteCurrentList.innerHTML = memberEmails.length
      ? memberEmails
          .map((email) => `<span class="invite-member-pill">${escapeHtml(email)}</span>`)
          .join('')
      : '<span class="ux-subtle">Chưa có thành viên</span>';
  }
}

function getChecklistStats(checklist) {
  if (!Array.isArray(checklist) || checklist.length === 0) return null;
  const total = checklist.length;
  const done = checklist.filter((item) => Boolean(item?.completed ?? item?.done)).length;
  return { done, total, complete: done === total };
}

function renderTaskCardHtml(task) {
  const priority = normalizePriority(task.priority);
  const prioLabel = getPriorityLabel(priority);
  const checklistStats = getChecklistStats(task.checklist);
  const due = formatDueDate(task.dueDate);
  const isOverdue = Boolean(due?.isOverdue && normalizeStatus(task.status) !== 'done');
  const assigneeEmail = (task.assigneeEmail || '').trim().toLowerCase();

  const checklistHtml = checklistStats
    ? `<span class="task-meta-chip${checklistStats.complete ? ' is-complete' : ''}" title="Tiến độ checklist">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="9 11 12 14 22 4"></polyline>
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>
        </svg>
        <span>${checklistStats.done}/${checklistStats.total}</span>
      </span>`
    : '';

  const dueHtml = due
    ? `<span class="task-meta-chip${isOverdue ? ' is-overdue' : ''}" title="Hạn chót">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="18" rx="2"></rect>
          <line x1="16" y1="2" x2="16" y2="6"></line>
          <line x1="8" y1="2" x2="8" y2="6"></line>
          <line x1="3" y1="10" x2="21" y2="10"></line>
        </svg>
        <span>${escapeHtml(due.label)}</span>
      </span>`
    : '';

  const assigneeHtml = assigneeEmail ? renderAvatarHtml(assigneeEmail, 'task-assignee') : '';

  return `
    <article
      class="task-card"
      draggable="true"
      tabindex="0"
      role="button"
      data-task-id="${escapeHtml(task.id)}"
      data-task-status="${escapeHtml(normalizeStatus(task.status))}"
    >
      <div class="task-card-title">${escapeHtml(task.title)}</div>
      <div class="task-card-foot">
        <div class="task-card-meta">
          <span class="task-prio task-prio--${priority}">
            <span class="task-prio-dot" aria-hidden="true"></span>
            <span>${prioLabel}</span>
          </span>
          ${checklistHtml}
          ${dueHtml}
        </div>
        ${assigneeHtml}
      </div>
    </article>
  `;
}

function getFilteredTasks() {
  const q = searchQuery.trim().toLowerCase();
  return allTasks.filter((task) => {
    const matchesSearch = !q || String(task.title || '').toLowerCase().includes(q);
    const matchesPriority =
      selectedPriority === 'all' || normalizePriority(task.priority) === selectedPriority;
    return matchesSearch && matchesPriority;
  });
}

function renderColumns() {
  const filtered = getFilteredTasks();

  STATUSES.forEach((status) => {
    const listEl = document.querySelector(`[data-col-list="${status}"]`);
    const countEl = document.querySelector(`[data-col-count="${status}"]`);
    const colTasks = filtered
      .filter((t) => normalizeStatus(t.status) === status)
      .sort((a, b) => {
        const orderA = typeof a.order === 'number' ? a.order : 9999;
        const orderB = typeof b.order === 'number' ? b.order : 9999;
        if (orderA !== orderB) return orderA - orderB;
        return getTimestampMillis(b.updatedAt || b.createdAt) - getTimestampMillis(a.updatedAt || a.createdAt);
      });

    if (countEl) countEl.textContent = String(colTasks.length);
    if (!listEl) return;

    if (!colTasks.length) {
      listEl.innerHTML = '<div class="kanban-empty">Trống</div>';
      return;
    }

    listEl.innerHTML = colTasks.map(renderTaskCardHtml).join('');
  });

  bindCardEvents();
}

/* ==========================================================================
   Pure HTML5 Drag & Drop API + Card Navigation
   ========================================================================== */

function openTaskDetail(taskId) {
  window.location.href = `task-detail.html?projectId=${encodeURIComponent(projectId)}&taskId=${encodeURIComponent(taskId)}`;
}

function bindCardEvents() {
  document.querySelectorAll('.task-card').forEach((card) => {
    const taskId = card.getAttribute('data-task-id');

    card.addEventListener('dragstart', (event) => {
      draggedTaskId = taskId;
      card.classList.add('is-dragging');
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', taskId);
      }
    });

    card.addEventListener('dragend', () => {
      card.classList.remove('is-dragging');
      draggedTaskId = null;
      suppressClickUntil = Date.now() + 180;
      document.querySelectorAll('.kanban-col.is-drop-target').forEach((col) => {
        col.classList.remove('is-drop-target');
      });
    });

    card.addEventListener('click', () => {
      if (Date.now() < suppressClickUntil) return;
      if (taskId) openTaskDetail(taskId);
    });

    card.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (taskId) openTaskDetail(taskId);
      }
    });
  });
}

function bindColumnDropZones() {
  document.querySelectorAll('.kanban-col').forEach((col) => {
    const targetStatus = col.getAttribute('data-status');

    col.addEventListener('dragover', (event) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      col.classList.add('is-drop-target');
    });

    col.addEventListener('dragleave', (event) => {
      if (!col.contains(event.relatedTarget)) {
        col.classList.remove('is-drop-target');
      }
    });

    col.addEventListener('drop', async (event) => {
      event.preventDefault();
      col.classList.remove('is-drop-target');
      const taskId = draggedTaskId || event.dataTransfer?.getData('text/plain');
      draggedTaskId = null;
      suppressClickUntil = Date.now() + 180;

      if (!taskId || !targetStatus) return;
      await moveTaskToStatus(taskId, targetStatus);
    });
  });
}

async function moveTaskToStatus(taskId, nextStatus) {
  const existing = allTasks.find((t) => t.id === taskId);
  if (!existing) return;

  const prevStatus = normalizeStatus(existing.status);
  if (prevStatus === nextStatus) return;

  // Optimistic update for snappy UI
  const nowIso = new Date().toISOString();
  allTasks = allTasks.map((t) =>
    t.id === taskId ? { ...t, status: nextStatus, updatedAt: nowIso } : t,
  );
  renderColumns();

  try {
    if (DEMO_MODE) {
      const storeTasks = readDemoStore(DEMO_TASKS_KEY);
      const updated = storeTasks.map((t) =>
        t.id === taskId ? { ...t, status: nextStatus, updatedAt: nowIso } : t,
      );
      writeDemoStore(DEMO_TASKS_KEY, updated);
      window.dispatchEvent(new CustomEvent('binb:taskschange'));
    } else {
      const { doc, serverTimestamp, updateDoc } = firebaseFirestoreModule;
      await updateDoc(doc(db, 'projects', projectId, 'tasks', taskId), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    console.error('[BinB] Lỗi cập nhật trạng thái thẻ:', error);
    // Revert on failure
    allTasks = allTasks.map((t) =>
      t.id === taskId ? { ...t, status: prevStatus } : t,
    );
    renderColumns();
    showToast('Không thể chuyển cột thẻ công việc.', 'danger');
  }
}

/* ==========================================================================
   Invite Member Modal (arrayUnion)
   ========================================================================== */

function openInviteModal() {
  if (inviteForm) inviteForm.reset();
  if (inviteErrorEl) {
    inviteErrorEl.textContent = '';
    inviteErrorEl.hidden = true;
  }
  inviteEmailInput?.classList.remove('is-error');
  inviteModal?.classList.add('is-open');
  inviteModal?.setAttribute('aria-hidden', 'false');
  window.setTimeout(() => inviteEmailInput?.focus(), 100);
}

function closeInviteModal() {
  inviteModal?.classList.remove('is-open');
  inviteModal?.setAttribute('aria-hidden', 'true');
}

async function handleInviteSubmit(event) {
  event.preventDefault();
  if (isInviting || !currentProject) return;

  if (inviteErrorEl) {
    inviteErrorEl.textContent = '';
    inviteErrorEl.hidden = true;
  }
  inviteEmailInput?.classList.remove('is-error');

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const emails = String(inviteEmailInput?.value || '')
    .split(/[,;\n]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  if (!emails.length) {
    inviteEmailInput?.classList.add('is-error');
    inviteEmailInput?.focus();
    if (inviteErrorEl) {
      inviteErrorEl.textContent = 'Vui lòng nhập ít nhất 1 email thành viên.';
      inviteErrorEl.hidden = false;
    }
    return;
  }

  const invalid = emails.find((e) => !emailRegex.test(e));
  if (invalid) {
    inviteEmailInput?.classList.add('is-error');
    inviteEmailInput?.focus();
    if (inviteErrorEl) {
      inviteErrorEl.textContent = `Email không hợp lệ: ${invalid}`;
      inviteErrorEl.hidden = false;
    }
    return;
  }

  isInviting = true;
  if (inviteSubmitBtn) {
    inviteSubmitBtn.disabled = true;
    inviteSubmitBtn.textContent = 'Đang thêm...';
  }

  try {
    if (DEMO_MODE) {
      const projects = readDemoStore(DEMO_PROJECTS_KEY);
      const nextProjects = projects.map((p) => {
        if (p.id !== projectId) return p;
        const merged = Array.from(new Set([...(p.memberEmails || []), ...emails]));
        return { ...p, memberEmails: merged };
      });
      writeDemoStore(DEMO_PROJECTS_KEY, nextProjects);
      currentProject = nextProjects.find((p) => p.id === projectId) || currentProject;
      await loadProfilesForEmails(currentProject.memberEmails);
      renderBoardHeader();
    } else {
      const { arrayUnion, doc, updateDoc } = firebaseFirestoreModule;
      await updateDoc(doc(db, 'projects', projectId), {
        memberEmails: arrayUnion(...emails),
      });
    }

    closeInviteModal();
    showToast(`Đã mời ${emails.length} thành viên vào dự án.`, 'success');
  } catch (error) {
    console.error('[BinB] Lỗi mời thành viên:', error);
    if (inviteErrorEl) {
      inviteErrorEl.textContent = 'Không thể thêm thành viên. Vui lòng thử lại.';
      inviteErrorEl.hidden = false;
    }
  } finally {
    isInviting = false;
    if (inviteSubmitBtn) {
      inviteSubmitBtn.disabled = false;
      inviteSubmitBtn.textContent = 'Thêm thành viên';
    }
  }
}

/* ==========================================================================
   Real-Time Project & Tasks Subscriptions
   ========================================================================== */

function startBoardSync() {
  if (DEMO_MODE) {
    const syncDemo = async () => {
      const projects = readDemoStore(DEMO_PROJECTS_KEY);
      const found = projects.find((p) => p.id === projectId);
      if (!found) {
        showBoardError('Không tìm thấy dự án', 'Dự án không tồn tại hoặc đã bị xóa.');
        return;
      }

      currentProject = found;
      allTasks = readDemoStore(DEMO_TASKS_KEY).filter((t) => t.projectId === projectId);

      const allEmails = [
        ...(currentProject.memberEmails || []),
        ...allTasks.map((t) => t.assigneeEmail),
      ];
      await loadProfilesForEmails(allEmails);

      if (errorSection) errorSection.hidden = true;
      if (boardWrap) boardWrap.hidden = false;
      renderBoardHeader();
      renderColumns();
    };

    syncDemo();
    window.addEventListener('binb:taskschange', syncDemo);
    window.addEventListener('storage', (event) => {
      if (
        event.key === DEMO_PROJECTS_KEY ||
        event.key === DEMO_TASKS_KEY ||
        event.key === DEMO_USERS_KEY
      ) {
        syncDemo();
      }
    });
    return;
  }

  const { collection, doc, onSnapshot } = firebaseFirestoreModule;
  let tasksUnsubscribe = null;

  onSnapshot(
    doc(db, 'projects', projectId),
    async (projectSnap) => {
      if (!projectSnap.exists()) {
        if (typeof tasksUnsubscribe === 'function') {
          tasksUnsubscribe();
          tasksUnsubscribe = null;
        }
        showBoardError('Không tìm thấy dự án', 'Dự án không tồn tại hoặc đã bị xóa.');
        return;
      }

      currentProject = { id: projectSnap.id, ...projectSnap.data() };
      await loadProfilesForEmails(currentProject.memberEmails || []);

      if (errorSection) errorSection.hidden = true;
      if (boardWrap) boardWrap.hidden = false;
      renderBoardHeader();

      if (!tasksUnsubscribe) {
        tasksUnsubscribe = onSnapshot(
          collection(db, 'projects', projectId, 'tasks'),
          async (tasksSnap) => {
            const list = [];
            tasksSnap.forEach((docSnap) => {
              list.push({ id: docSnap.id, ...docSnap.data() });
            });
            allTasks = list;
            await loadProfilesForEmails(allTasks.map((t) => t.assigneeEmail));
            renderColumns();
          },
          (error) => {
            console.error('[BinB] Lỗi đồng bộ công việc:', error);
            showToast('Không thể đồng bộ danh sách công việc.', 'danger');
          },
        );
      }
    },
    (error) => {
      console.error('[BinB] Lỗi tải dự án:', error);
      showBoardError('Không thể truy cập dự án', 'Kiểm tra kết nối hoặc quyền truy cập Firestore.');
    },
  );
}

/* ==========================================================================
   Bootstrap Page
   ========================================================================== */

shellApi = await initAppShell({
  activeNav: 'projects',
  title: 'Bảng công việc',
});

bindColumnDropZones();

searchInput?.addEventListener('input', () => {
  searchQuery = searchInput.value;
  renderColumns();
});

priorityFilter?.addEventListener('change', () => {
  selectedPriority = priorityFilter.value;
  renderColumns();
});

inviteOpenBtn?.addEventListener('click', openInviteModal);
inviteForm?.addEventListener('submit', handleInviteSubmit);

document.querySelectorAll('[data-close-modal="invite-modal"]').forEach((btn) => {
  btn.addEventListener('click', closeInviteModal);
});

inviteModal?.addEventListener('click', (event) => {
  if (event.target === inviteModal) closeInviteModal();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && inviteModal?.classList.contains('is-open')) {
    closeInviteModal();
  }
});

if (!projectId) {
  showBoardError('Thiếu mã dự án', 'Vui lòng chọn một dự án từ danh sách để mở bảng Kanban.');
} else {
  startBoardSync();
}
