/**
 * BinB My Tasks Controller (my-tasks.html)
 * - Zero-Composite-Index Firestore strategy:
 *   1) Subscribe to `projects` where `memberEmails` array-contains currentUser.email
 *   2) For each project, subscribe to `projects/{projectId}/tasks` where `assigneeEmail == currentUser.email`
 *   3) Merge into one live unified list with inline status updates (`updateDoc`)
 * - Full DEMO_MODE parity via localStorage
 */

import {
  DEMO_MODE,
  db,
  firebaseFirestoreModule,
} from './firebase-config.js';
import { initAppShell, showToast } from './shell.js';

const DEMO_PROJECTS_KEY = 'binb-demo-projects';
const DEMO_TASKS_KEY = 'binb-demo-tasks';

const statTodoEl = document.getElementById('stat-todo');
const statInProgressEl = document.getElementById('stat-inprogress');
const statDoneEl = document.getElementById('stat-done');

const searchInput = document.getElementById('mytasks-search-input');
const statusFilter = document.getElementById('mytasks-status-filter');
const priorityFilter = document.getElementById('mytasks-priority-filter');

const loadingEl = document.getElementById('mytasks-loading');
const panelEl = document.getElementById('mytasks-panel');
const listEl = document.getElementById('mytasks-list');
const emptyEl = document.getElementById('mytasks-empty');

let shellApi = null;
let currentEmail = '';
let projectsById = new Map();
let tasksByProject = new Map();
let taskUnsubsByProject = new Map();
let searchQuery = '';
let selectedStatus = 'all';
let selectedPriority = 'all';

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

function getPriorityMeta(priority) {
  if (priority === 'high') return { label: 'Cao', dotClass: 'status-dot--danger' };
  if (priority === 'low') return { label: 'Thấp', dotClass: 'status-dot--mint' };
  return { label: 'Trung bình', dotClass: 'status-dot--warn' };
}

function parseDueDate(rawDueDate) {
  if (!rawDueDate) return null;
  const str = typeof rawDueDate === 'string'
    ? rawDueDate.slice(0, 10)
    : typeof rawDueDate?.toDate === 'function'
      ? rawDueDate.toDate().toISOString().slice(0, 10)
      : '';
  if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;

  const [y, m, d] = str.split('-').map(Number);
  const dateObj = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return {
    time: dateObj.getTime(),
    label: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`,
    isOverdue: dateObj < today,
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

function getAllMyTasks() {
  const merged = [];
  tasksByProject.forEach((tasks, projId) => {
    const project = projectsById.get(projId);
    tasks.forEach((task) => {
      merged.push({
        ...task,
        projectId: task.projectId || projId,
        projectName: task.projectName || project?.name || 'Dự án',
      });
    });
  });

  // Sort: incomplete first, earliest dueDate first, then newest updatedAt
  return merged.sort((a, b) => {
    const doneA = normalizeStatus(a.status) === 'done' ? 1 : 0;
    const doneB = normalizeStatus(b.status) === 'done' ? 1 : 0;
    if (doneA !== doneB) return doneA - doneB;

    const dueA = parseDueDate(a.dueDate)?.time ?? Number.MAX_SAFE_INTEGER;
    const dueB = parseDueDate(b.dueDate)?.time ?? Number.MAX_SAFE_INTEGER;
    if (dueA !== dueB) return dueA - dueB;

    return (
      getTimestampMillis(b.updatedAt || b.createdAt) -
      getTimestampMillis(a.updatedAt || a.createdAt)
    );
  });
}

/* ==========================================================================
   Render Stats & Task Rows
   ========================================================================== */

function renderView() {
  if (loadingEl) loadingEl.hidden = true;

  const allTasks = getAllMyTasks();

  let todoCount = 0;
  let inProgressCount = 0;
  let doneCount = 0;

  allTasks.forEach((task) => {
    const st = normalizeStatus(task.status);
    if (st === 'done') doneCount += 1;
    else if (st === 'inprogress') inProgressCount += 1;
    else todoCount += 1;
  });

  if (statTodoEl) statTodoEl.textContent = String(todoCount);
  if (statInProgressEl) statInProgressEl.textContent = String(inProgressCount);
  if (statDoneEl) statDoneEl.textContent = String(doneCount);

  if (allTasks.length === 0) {
    if (panelEl) panelEl.hidden = true;
    if (emptyEl) emptyEl.hidden = false;
    return;
  }

  if (emptyEl) emptyEl.hidden = true;
  if (panelEl) panelEl.hidden = false;

  const q = searchQuery.trim().toLowerCase();
  const filtered = allTasks.filter((task) => {
    const st = normalizeStatus(task.status);
    const pr = normalizePriority(task.priority);
    const matchesSearch =
      !q ||
      String(task.title || '').toLowerCase().includes(q) ||
      String(task.projectName || '').toLowerCase().includes(q);
    const matchesStatus = selectedStatus === 'all' || st === selectedStatus;
    const matchesPriority = selectedPriority === 'all' || pr === selectedPriority;
    return matchesSearch && matchesStatus && matchesPriority;
  });

  if (!listEl) return;

  if (filtered.length === 0) {
    listEl.innerHTML = '<div class="mytasks-filter-empty">Không có công việc phù hợp bộ lọc.</div>';
    return;
  }

  listEl.innerHTML = filtered
    .map((task) => {
      const status = normalizeStatus(task.status);
      const priority = normalizePriority(task.priority);
      const prioMeta = getPriorityMeta(priority);
      const due = parseDueDate(task.dueDate);
      const isOverdue = Boolean(due?.isOverdue && status !== 'done');
      const detailUrl = `task-detail.html?projectId=${encodeURIComponent(task.projectId)}&taskId=${encodeURIComponent(task.id)}`;
      const boardUrl = `board.html?projectId=${encodeURIComponent(task.projectId)}`;

      return `
        <div class="mytasks-row${status === 'done' ? ' is-done' : ''}" data-task-id="${escapeHtml(task.id)}" data-project-id="${escapeHtml(task.projectId)}">
          <div class="mytasks-title-cell">
            <a class="mytasks-title-link" href="${detailUrl}">${escapeHtml(task.title)}</a>
          </div>

          <div>
            <a class="mytasks-proj-link" href="${boardUrl}" title="${escapeHtml(task.projectName)}">${escapeHtml(task.projectName)}</a>
          </div>

          <div>
            <span class="mytasks-prio mytasks-prio--${priority}">
              <span class="status-dot ${prioMeta.dotClass}" aria-hidden="true"></span>
              <span>${prioMeta.label}</span>
            </span>
          </div>

          <div>
            <span class="mytasks-due${!due ? ' is-empty' : isOverdue ? ' is-overdue' : ''}">
              ${due ? escapeHtml(due.label) : '—'}
            </span>
          </div>

          <div class="mytasks-status-cell">
            <select
              class="select mytasks-status-select"
              data-inline-status
              data-project-id="${escapeHtml(task.projectId)}"
              data-task-id="${escapeHtml(task.id)}"
              aria-label="Đổi trạng thái ${escapeHtml(task.title)}"
            >
              <option value="todo"${status === 'todo' ? ' selected' : ''}>To Do</option>
              <option value="inprogress"${status === 'inprogress' ? ' selected' : ''}>In Progress</option>
              <option value="done"${status === 'done' ? ' selected' : ''}>Done</option>
            </select>
          </div>
        </div>
      `;
    })
    .join('');

  listEl.querySelectorAll('[data-inline-status]').forEach((selectEl) => {
    selectEl.addEventListener('change', () => {
      const projId = selectEl.getAttribute('data-project-id');
      const taskId = selectEl.getAttribute('data-task-id');
      handleInlineStatusChange(projId, taskId, selectEl.value, selectEl);
    });
  });
}

/* ==========================================================================
   Inline Status Update
   ========================================================================== */

async function handleInlineStatusChange(projectId, taskId, nextStatusRaw, selectEl) {
  const nextStatus = normalizeStatus(nextStatusRaw);
  const projTasks = tasksByProject.get(projectId) || [];
  const target = projTasks.find((t) => t.id === taskId);
  if (!target) return;

  const prevStatus = normalizeStatus(target.status);
  if (prevStatus === nextStatus) return;

  // Optimistic update
  const nowIso = new Date().toISOString();
  tasksByProject.set(
    projectId,
    projTasks.map((t) =>
      t.id === taskId ? { ...t, status: nextStatus, updatedAt: nowIso } : t,
    ),
  );
  renderView();

  try {
    if (DEMO_MODE) {
      const allDemoTasks = readDemoStore(DEMO_TASKS_KEY);
      const updated = allDemoTasks.map((t) =>
        t.id === taskId && t.projectId === projectId
          ? { ...t, status: nextStatus, updatedAt: nowIso }
          : t,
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
    showToast('Đã cập nhật trạng thái.', 'success');
  } catch (error) {
    console.error('[BinB] Lỗi đổi trạng thái nhanh:', error);
    tasksByProject.set(
      projectId,
      projTasks.map((t) => (t.id === taskId ? { ...t, status: prevStatus } : t)),
    );
    if (selectEl) selectEl.value = prevStatus;
    renderView();
    showToast('Không thể cập nhật trạng thái.', 'danger');
  }
}

/* ==========================================================================
   Index-Free Real-Time Subscription (Projects -> Per-Project Tasks)
   ========================================================================== */

function syncTaskListenersForProjects() {
  const { collection, onSnapshot, query, where } = firebaseFirestoreModule;

  // Detach listeners for projects no longer present
  for (const [projId, unsub] of taskUnsubsByProject.entries()) {
    if (!projectsById.has(projId)) {
      if (typeof unsub === 'function') unsub();
      taskUnsubsByProject.delete(projId);
      tasksByProject.delete(projId);
    }
  }

  if (projectsById.size === 0) {
    renderView();
    return;
  }

  // Attach single-field query listener for each new project
  projectsById.forEach((_, projId) => {
    if (taskUnsubsByProject.has(projId)) return;

    const tasksQuery = query(
      collection(db, 'projects', projId, 'tasks'),
      where('assigneeEmail', '==', currentEmail),
    );

    const unsub = onSnapshot(
      tasksQuery,
      (snap) => {
        const list = [];
        snap.forEach((docSnap) => {
          list.push({ id: docSnap.id, ...docSnap.data() });
        });
        tasksByProject.set(projId, list);
        renderView();
      },
      (error) => {
        console.error(`[BinB] Lỗi tải công việc dự án ${projId}:`, error);
      },
    );

    taskUnsubsByProject.set(projId, unsub);
  });
}

function startMyTasksSync() {
  if (!currentEmail) {
    renderView();
    return;
  }

  if (DEMO_MODE) {
    const syncDemo = () => {
      const uid = shellApi?.user?.uid || '';
      const projects = readDemoStore(DEMO_PROJECTS_KEY).filter((p) => {
        const members = Array.isArray(p.memberEmails)
          ? p.memberEmails.map((m) => String(m).toLowerCase())
          : [];
        return p.ownerId === uid || members.includes(currentEmail);
      });

      projectsById.clear();
      tasksByProject.clear();

      const allDemoTasks = readDemoStore(DEMO_TASKS_KEY);
      projects.forEach((project) => {
        projectsById.set(project.id, project);
        const assigned = allDemoTasks.filter(
          (t) =>
            t.projectId === project.id &&
            String(t.assigneeEmail || '').trim().toLowerCase() === currentEmail,
        );
        tasksByProject.set(project.id, assigned);
      });

      renderView();
    };

    syncDemo();
    window.addEventListener('binb:taskschange', syncDemo);
    window.addEventListener('binb:projectschange', syncDemo);
    window.addEventListener('storage', (event) => {
      if (event.key === DEMO_PROJECTS_KEY || event.key === DEMO_TASKS_KEY) {
        syncDemo();
      }
    });
    return;
  }

  const { collection, onSnapshot, query, where } = firebaseFirestoreModule;
  const projectsQuery = query(
    collection(db, 'projects'),
    where('memberEmails', 'array-contains', currentEmail),
  );

  onSnapshot(
    projectsQuery,
    (snapshot) => {
      projectsById.clear();
      snapshot.forEach((docSnap) => {
        projectsById.set(docSnap.id, { id: docSnap.id, ...docSnap.data() });
      });
      syncTaskListenersForProjects();
    },
    (error) => {
      console.error('[BinB] Lỗi tải dự án của tôi:', error);
      showToast('Không thể tải danh sách việc của tôi.', 'danger');
      renderView();
    },
  );
}

/* ==========================================================================
   Bootstrap Page
   ========================================================================== */

shellApi = await initAppShell({
  activeNav: 'my-tasks',
  title: 'Việc của tôi',
});

currentEmail = (shellApi?.profile?.email || shellApi?.user?.email || '').trim().toLowerCase();

searchInput?.addEventListener('input', () => {
  searchQuery = searchInput.value;
  renderView();
});

statusFilter?.addEventListener('change', () => {
  selectedStatus = statusFilter.value;
  renderView();
});

priorityFilter?.addEventListener('change', () => {
  selectedPriority = priorityFilter.value;
  renderView();
});

startMyTasksSync();
