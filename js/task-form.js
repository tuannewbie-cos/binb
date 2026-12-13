/**
 * BinB Task Create & Edit Controller (task-form.html)
 * - Dual mode driven by URL params:
 *   - Create mode: ?projectId=... (&status=todo|inprogress|done)
 *   - Edit mode:   ?projectId=...&taskId=...
 * - Loads member list from `projects/{projectId}.memberEmails` + display names from `users`
 * - Always stores `projectId` and `projectName` on task docs for fast `my-tasks.html` queries
 * - Saves to `projects/{projectId}/tasks/{taskId}` (with DEMO_MODE parity)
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

const params = new URLSearchParams(window.location.search);
const projectId = params.get('projectId')?.trim() || '';
const taskId = params.get('taskId')?.trim() || '';
const initialStatusParam = params.get('status')?.trim().toLowerCase() || '';
const isEditMode = Boolean(projectId && taskId);

const errorStateEl = document.getElementById('form-error-state');
const errorTitleEl = document.getElementById('form-error-title');
const errorSubEl = document.getElementById('form-error-sub');
const errorBackEl = document.getElementById('form-error-back');

const wrapEl = document.getElementById('task-form-wrap');
const backLink = document.getElementById('task-form-back');
const backLabel = document.getElementById('task-form-back-label');
const projectPill = document.getElementById('task-form-project-pill');
const headingEl = document.getElementById('task-form-heading');

const formEl = document.getElementById('task-form');
const titleInput = document.getElementById('task-title');
const descInput = document.getElementById('task-desc');
const statusSelect = document.getElementById('task-status');
const prioritySelect = document.getElementById('task-priority');
const assigneeSelect = document.getElementById('task-assignee');
const dueInput = document.getElementById('task-due');
const alertEl = document.getElementById('task-form-alert');
const cancelBtn = document.getElementById('task-cancel-btn');
const submitBtn = document.getElementById('task-submit-btn');

let shellApi = null;
let currentProject = null;
let existingTask = null;
let isSaving = false;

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

function normalizeDateInput(raw) {
  if (!raw) return '';
  if (typeof raw === 'string') return raw.slice(0, 10);
  if (typeof raw?.toDate === 'function') return raw.toDate().toISOString().slice(0, 10);
  return '';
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

function getReturnUrl() {
  if (isEditMode) {
    return `task-detail.html?projectId=${encodeURIComponent(projectId)}&taskId=${encodeURIComponent(taskId)}`;
  }
  if (projectId) {
    return `board.html?projectId=${encodeURIComponent(projectId)}`;
  }
  return 'projects.html';
}

function showFatalError(title, sub) {
  if (wrapEl) wrapEl.hidden = true;
  if (errorTitleEl) errorTitleEl.textContent = title;
  if (errorSubEl) errorSubEl.textContent = sub;
  if (errorBackEl) {
    errorBackEl.href = projectId
      ? `board.html?projectId=${encodeURIComponent(projectId)}`
      : 'projects.html';
    errorBackEl.textContent = projectId ? 'Quay lại bảng' : 'Quay lại dự án';
  }
  if (errorStateEl) errorStateEl.hidden = false;
}

function showFormError(message) {
  if (!alertEl) return;
  alertEl.textContent = message;
  alertEl.hidden = false;
}

function clearFormError() {
  if (!alertEl) return;
  alertEl.textContent = '';
  alertEl.hidden = true;
  titleInput?.classList.remove('is-error');
}

/* ==========================================================================
   Load Project, Member Names & Existing Task
   ========================================================================== */

async function loadProfilesMap(emails) {
  const map = new Map();
  if (shellApi?.profile?.email) {
    map.set(shellApi.profile.email.toLowerCase(), shellApi.profile);
  }

  const cleanEmails = Array.from(
    new Set((emails || []).map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)),
  );
  if (!cleanEmails.length) return map;

  if (DEMO_MODE) {
    readDemoStore(DEMO_USERS_KEY).forEach((u) => {
      if (u?.email) map.set(u.email.toLowerCase(), u);
    });
    return map;
  }

  try {
    const { collection, getDocs, query, where } = firebaseFirestoreModule;
    for (let i = 0; i < cleanEmails.length; i += 10) {
      const chunk = cleanEmails.slice(i, i + 10);
      const snap = await getDocs(
        query(collection(db, 'users'), where('email', 'in', chunk)),
      );
      snap.forEach((docSnap) => {
        const data = docSnap.data();
        if (data?.email) map.set(data.email.toLowerCase(), data);
      });
    }
  } catch (error) {
    console.warn('[BinB] Không thể tải tên thành viên:', error);
  }

  return map;
}

function populateAssigneeSelect(memberEmails, profilesMap, selectedEmail = '') {
  if (!assigneeSelect) return;

  const normalizedSelected = String(selectedEmail || '').trim().toLowerCase();
  const emails = Array.from(
    new Set([
      ...(memberEmails || []).map((e) => String(e || '').trim().toLowerCase()),
      ...(normalizedSelected ? [normalizedSelected] : []),
    ].filter(Boolean)),
  );

  assigneeSelect.innerHTML = '';

  const emptyOpt = document.createElement('option');
  emptyOpt.value = '';
  emptyOpt.textContent = 'Chưa phân công';
  assigneeSelect.appendChild(emptyOpt);

  emails.forEach((email) => {
    const profile = profilesMap.get(email);
    const opt = document.createElement('option');
    opt.value = email;
    opt.textContent = profile?.displayName
      ? `${profile.displayName} (${email})`
      : email;
    assigneeSelect.appendChild(opt);
  });

  assigneeSelect.value = normalizedSelected;
}

async function loadInitialData() {
  if (!projectId) {
    showFatalError('Thiếu mã dự án', 'Vui lòng mở trang từ bảng Kanban của một dự án.');
    return;
  }

  try {
    if (DEMO_MODE) {
      currentProject = readDemoStore(DEMO_PROJECTS_KEY).find((p) => p.id === projectId) || null;
      if (!currentProject) {
        showFatalError('Không tìm thấy dự án', 'Dự án không tồn tại hoặc đã bị xóa.');
        return;
      }

      if (isEditMode) {
        existingTask =
          readDemoStore(DEMO_TASKS_KEY).find(
            (t) => t.id === taskId && t.projectId === projectId,
          ) || null;
        if (!existingTask) {
          showFatalError('Không tìm thấy công việc', 'Công việc không tồn tại hoặc đã bị xóa.');
          return;
        }
      }
    } else {
      const { doc, getDoc } = firebaseFirestoreModule;
      const projectSnap = await getDoc(doc(db, 'projects', projectId));
      if (!projectSnap.exists()) {
        showFatalError('Không tìm thấy dự án', 'Dự án không tồn tại hoặc đã bị xóa.');
        return;
      }
      currentProject = { id: projectSnap.id, ...projectSnap.data() };

      if (isEditMode) {
        const taskSnap = await getDoc(doc(db, 'projects', projectId, 'tasks', taskId));
        if (!taskSnap.exists()) {
          showFatalError('Không tìm thấy công việc', 'Công việc không tồn tại hoặc đã bị xóa.');
          return;
        }
        existingTask = { id: taskSnap.id, ...taskSnap.data() };
      }
    }

    const memberEmails = Array.isArray(currentProject.memberEmails)
      ? currentProject.memberEmails
      : [];
    const profilesMap = await loadProfilesMap([
      ...memberEmails,
      existingTask?.assigneeEmail || '',
    ]);

    const returnUrl = getReturnUrl();
    if (backLink) backLink.href = returnUrl;
    if (cancelBtn) cancelBtn.href = returnUrl;
    if (backLabel) backLabel.textContent = isEditMode ? 'Quay lại chi tiết' : 'Quay lại bảng';
    if (projectPill) projectPill.textContent = currentProject.name || 'Dự án';

    const pageTitle = isEditMode ? 'Chỉnh sửa công việc' : 'Tạo công việc mới';
    document.title = `${pageTitle} — BinB`;
    shellApi?.setTopbarTitle(pageTitle);
    if (headingEl) headingEl.textContent = pageTitle;
    if (submitBtn) submitBtn.textContent = isEditMode ? 'Lưu thay đổi' : 'Tạo công việc';

    if (isEditMode && existingTask) {
      if (titleInput) titleInput.value = existingTask.title || '';
      if (descInput) descInput.value = existingTask.description || '';
      if (statusSelect) statusSelect.value = normalizeStatus(existingTask.status);
      if (prioritySelect) prioritySelect.value = normalizePriority(existingTask.priority);
      if (dueInput) dueInput.value = normalizeDateInput(existingTask.dueDate);
      populateAssigneeSelect(memberEmails, profilesMap, existingTask.assigneeEmail || '');
    } else {
      if (statusSelect) {
        statusSelect.value = initialStatusParam ? normalizeStatus(initialStatusParam) : 'todo';
      }
      if (prioritySelect) prioritySelect.value = 'medium';
      populateAssigneeSelect(memberEmails, profilesMap, '');
    }

    if (errorStateEl) errorStateEl.hidden = true;
    if (wrapEl) wrapEl.hidden = false;
    titleInput?.focus();
  } catch (error) {
    console.error('[BinB] Lỗi tải biểu mẫu công việc:', error);
    showFatalError('Không thể tải dữ liệu', 'Kiểm tra kết nối hoặc quyền truy cập Firestore.');
  }
}

/* ==========================================================================
   Submit Handler (Create / Update)
   ========================================================================== */

async function handleSubmit(event) {
  event.preventDefault();
  if (isSaving || !currentProject) return;

  clearFormError();

  const title = (titleInput?.value || '').trim();
  const description = (descInput?.value || '').trim();
  const status = normalizeStatus(statusSelect?.value);
  const priority = normalizePriority(prioritySelect?.value);
  const assigneeEmail = (assigneeSelect?.value || '').trim().toLowerCase();
  const dueDate = (dueInput?.value || '').trim();
  const projectName = currentProject.name || 'Dự án';

  if (title.length < 2) {
    titleInput?.classList.add('is-error');
    titleInput?.focus();
    showFormError('Vui lòng nhập tiêu đề công việc (ít nhất 2 ký tự).');
    return;
  }

  isSaving = true;
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = isEditMode ? 'Đang lưu...' : 'Đang tạo...';
  }

  try {
    const nowIso = new Date().toISOString();

    if (DEMO_MODE) {
      const tasks = readDemoStore(DEMO_TASKS_KEY);
      if (isEditMode) {
        const updated = tasks.map((t) =>
          t.id === taskId && t.projectId === projectId
            ? {
                ...t,
                title,
                description,
                status,
                priority,
                assigneeEmail,
                dueDate,
                projectId,
                projectName,
                updatedAt: nowIso,
              }
            : t,
        );
        writeDemoStore(DEMO_TASKS_KEY, updated);
      } else {
        tasks.unshift({
          id: `task-${Date.now()}`,
          projectId,
          projectName,
          title,
          description,
          status,
          priority,
          assigneeEmail,
          dueDate,
          checklist: [],
          createdBy: shellApi?.user?.uid || '',
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        writeDemoStore(DEMO_TASKS_KEY, tasks);
      }
      window.dispatchEvent(new CustomEvent('binb:taskschange'));
    } else {
      const { addDoc, collection, doc, serverTimestamp, updateDoc } = firebaseFirestoreModule;

      if (isEditMode) {
        await updateDoc(doc(db, 'projects', projectId, 'tasks', taskId), {
          title,
          description,
          status,
          priority,
          assigneeEmail,
          dueDate,
          projectId,
          projectName,
          updatedAt: serverTimestamp(),
        });
      } else {
        await addDoc(collection(db, 'projects', projectId, 'tasks'), {
          projectId,
          projectName,
          title,
          description,
          status,
          priority,
          assigneeEmail,
          dueDate,
          checklist: [],
          createdBy: shellApi?.user?.uid || '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    showToast(isEditMode ? 'Đã lưu thay đổi.' : 'Đã tạo công việc mới.', 'success');
    window.setTimeout(() => {
      window.location.href = getReturnUrl();
    }, 260);
  } catch (error) {
    console.error('[BinB] Lỗi lưu công việc:', error);
    showFormError('Không thể lưu công việc. Vui lòng kiểm tra quyền Firestore và thử lại.');
    isSaving = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = isEditMode ? 'Lưu thay đổi' : 'Tạo công việc';
    }
  }
}

/* ==========================================================================
   Bootstrap Page
   ========================================================================== */

shellApi = await initAppShell({
  activeNav: 'projects',
  title: isEditMode ? 'Chỉnh sửa công việc' : 'Tạo công việc mới',
});

formEl?.addEventListener('submit', handleSubmit);
await loadInitialData();
