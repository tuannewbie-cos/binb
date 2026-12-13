/**
 * BinB Projects Dashboard Controller (projects.html)
 * - Real-time Firestore `onSnapshot` for projects where user is ownerId or in memberEmails
 * - Create Project Modal saving `{ name, description, ownerId, memberEmails, createdAt }`
 * - Owner-only delete with confirmation modal (cleans up project tasks as well)
 * - "Tạo dự án mẫu" seeding 1 project + 5 tasks across To Do / In Progress / Done
 * - Full DEMO_MODE localStorage parity when Firebase API keys are not yet configured
 */

import {
  DEMO_MODE,
  db,
  firebaseFirestoreModule,
} from './firebase-config.js';
import { initAppShell, showToast } from './shell.js';

const DEMO_PROJECTS_KEY = 'binb-demo-projects';
const DEMO_TASKS_KEY = 'binb-demo-tasks';

const gridEl = document.getElementById('projects-grid');
const loadingEl = document.getElementById('projects-loading');
const emptyEl = document.getElementById('projects-empty');
const countEl = document.getElementById('projects-count');

const openCreateBtn = document.getElementById('open-create-btn');
const emptyCreateBtn = document.getElementById('empty-create-btn');
const seedBtn = document.getElementById('seed-project-btn');
const emptySeedBtn = document.getElementById('empty-seed-btn');

const createModal = document.getElementById('create-modal');
const createForm = document.getElementById('create-project-form');
const nameInput = document.getElementById('project-name');
const descInput = document.getElementById('project-desc');
const membersInput = document.getElementById('project-members');
const createErrorEl = document.getElementById('create-modal-error');
const createSubmitBtn = document.getElementById('create-submit-btn');

const deleteModal = document.getElementById('delete-modal');
const deleteNameEl = document.getElementById('delete-project-name');
const confirmDeleteBtn = document.getElementById('confirm-delete-btn');

let currentUser = null;
let currentProfile = null;
let pendingDeleteProject = null;
let isCreating = false;
let isSeeding = false;
let isDeleting = false;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getTimestampMillis(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  const parsed = Date.parse(ts);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function parseMemberEmails(raw, ownerEmail) {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const items = String(raw || '')
    .split(/[,;\n]+/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

  const invalid = items.filter((email) => !emailRegex.test(email));
  if (invalid.length > 0) {
    return { error: `Email thành viên không hợp lệ: ${invalid[0]}` };
  }

  const normalizedOwner = (ownerEmail || '').trim().toLowerCase();
  const unique = new Set(items);
  if (normalizedOwner) unique.add(normalizedOwner);

  return { emails: Array.from(unique) };
}

/* ==========================================================================
   Modal Helpers
   ========================================================================== */

function openModal(modalEl) {
  if (!modalEl) return;
  modalEl.classList.add('is-open');
  modalEl.setAttribute('aria-hidden', 'false');
}

function closeModal(modalEl) {
  if (!modalEl) return;
  modalEl.classList.remove('is-open');
  modalEl.setAttribute('aria-hidden', 'true');
}

function openCreateModal() {
  if (createForm) createForm.reset();
  if (createErrorEl) {
    createErrorEl.textContent = '';
    createErrorEl.hidden = true;
  }
  nameInput?.classList.remove('is-error');
  membersInput?.classList.remove('is-error');
  openModal(createModal);
  window.setTimeout(() => nameInput?.focus(), 100);
}

function openDeleteModal(project) {
  pendingDeleteProject = project;
  if (deleteNameEl) deleteNameEl.textContent = project.name || 'Dự án';
  openModal(deleteModal);
}

document.querySelectorAll('[data-close-modal]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const id = btn.getAttribute('data-close-modal');
    closeModal(document.getElementById(id));
  });
});

[createModal, deleteModal].forEach((modalEl) => {
  modalEl?.addEventListener('click', (event) => {
    if (event.target === modalEl) closeModal(modalEl);
  });
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (createModal?.classList.contains('is-open')) closeModal(createModal);
    if (deleteModal?.classList.contains('is-open')) closeModal(deleteModal);
  }
});

/* ==========================================================================
   DEMO_MODE Storage Helpers
   ========================================================================== */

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
  window.dispatchEvent(new CustomEvent('binb:projectschange'));
}

function getVisibleDemoProjects() {
  const email = (currentProfile?.email || currentUser?.email || '').toLowerCase();
  const uid = currentUser?.uid || '';
  return readDemoStore(DEMO_PROJECTS_KEY)
    .filter((project) => {
      const members = Array.isArray(project.memberEmails)
        ? project.memberEmails.map((m) => String(m).toLowerCase())
        : [];
      return project.ownerId === uid || (email && members.includes(email));
    })
    .sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
}

/* ==========================================================================
   Render Projects Grid
   ========================================================================== */

function renderProjects(projects) {
  if (loadingEl) loadingEl.hidden = true;
  if (countEl) countEl.textContent = String(projects.length);

  if (!projects.length) {
    if (gridEl) {
      gridEl.innerHTML = '';
      gridEl.hidden = true;
    }
    if (emptyEl) emptyEl.hidden = false;
    return;
  }

  if (emptyEl) emptyEl.hidden = true;
  if (!gridEl) return;

  gridEl.hidden = false;
  gridEl.innerHTML = projects
    .map((project) => {
      const isOwner = project.ownerId === currentUser?.uid;
      const memberCount = Array.isArray(project.memberEmails)
        ? project.memberEmails.length
        : 1;
      const descHtml = project.description
        ? `<p class="project-card-desc">${escapeHtml(project.description)}</p>`
        : '';

      return `
        <article class="project-card" data-project-id="${escapeHtml(project.id)}">
          <div class="project-card-body">
            <div class="project-card-head">
              <h3 class="project-card-name">${escapeHtml(project.name)}</h3>
              ${isOwner ? '<span class="project-owner-tag">Chủ dự án</span>' : ''}
            </div>
            ${descHtml}
          </div>

          <div class="project-card-foot">
            <span class="project-members">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>
                <circle cx="9" cy="7" r="4"></circle>
                <path d="M22 21v-2a4 4 0 0 0-3-3.87"></path>
                <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
              </svg>
              <span>${memberCount} thành viên</span>
            </span>

            <div class="project-card-actions">
              ${
                isOwner
                  ? `<button
                      type="button"
                      class="project-delete-btn"
                      data-delete-project="${escapeHtml(project.id)}"
                      aria-label="Xóa dự án ${escapeHtml(project.name)}"
                      title="Xóa dự án"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M3 6h18"></path>
                        <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"></path>
                        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>
                      </svg>
                    </button>`
                  : ''
              }
              <a class="btn btn-secondary btn-sm" href="board.html?projectId=${encodeURIComponent(project.id)}">
                Mở bảng
              </a>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  gridEl.querySelectorAll('[data-delete-project]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-delete-project');
      const target = projects.find((item) => item.id === id);
      if (target) openDeleteModal(target);
    });
  });
}

/* ==========================================================================
   Real-Time Subscription
   ========================================================================== */

function subscribeProjects() {
  if (DEMO_MODE) {
    const refresh = () => renderProjects(getVisibleDemoProjects());
    refresh();
    window.addEventListener('binb:projectschange', refresh);
    window.addEventListener('storage', (event) => {
      if (event.key === DEMO_PROJECTS_KEY) refresh();
    });
    return;
  }

  const { collection, onSnapshot, query, where } = firebaseFirestoreModule;
  const userEmail = (currentProfile?.email || currentUser?.email || '').trim().toLowerCase();

  const ownedMap = new Map();
  const memberMap = new Map();

  function emitMerged() {
    const merged = new Map([...ownedMap, ...memberMap]);
    const list = Array.from(merged.values()).sort(
      (a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt),
    );
    renderProjects(list);
  }

  const ownedQuery = query(
    collection(db, 'projects'),
    where('ownerId', '==', currentUser.uid),
  );

  onSnapshot(
    ownedQuery,
    (snapshot) => {
      ownedMap.clear();
      snapshot.forEach((docSnap) => {
        ownedMap.set(docSnap.id, { id: docSnap.id, ...docSnap.data() });
      });
      emitMerged();
    },
    (error) => {
      console.error('[BinB] Lỗi đọc dự án sở hữu:', error);
      showToast('Không thể tải danh sách dự án.', 'danger');
      if (loadingEl) loadingEl.hidden = true;
    },
  );

  if (userEmail) {
    const memberQuery = query(
      collection(db, 'projects'),
      where('memberEmails', 'array-contains', userEmail),
    );

    onSnapshot(
      memberQuery,
      (snapshot) => {
        memberMap.clear();
        snapshot.forEach((docSnap) => {
          memberMap.set(docSnap.id, { id: docSnap.id, ...docSnap.data() });
        });
        emitMerged();
      },
      (error) => {
        console.error('[BinB] Lỗi đọc dự án tham gia:', error);
      },
    );
  }
}

/* ==========================================================================
   CRUD Actions: Create, Delete, Seed Sample Project + 5 Tasks
   ========================================================================== */

async function handleCreateProject(event) {
  event.preventDefault();
  if (isCreating) return;

  if (createErrorEl) {
    createErrorEl.textContent = '';
    createErrorEl.hidden = true;
  }
  nameInput?.classList.remove('is-error');
  membersInput?.classList.remove('is-error');

  const name = (nameInput?.value || '').trim();
  const description = (descInput?.value || '').trim();
  const ownerEmail = currentProfile?.email || currentUser?.email || '';

  if (name.length < 2) {
    nameInput?.classList.add('is-error');
    nameInput?.focus();
    if (createErrorEl) {
      createErrorEl.textContent = 'Vui lòng nhập tên dự án (ít nhất 2 ký tự).';
      createErrorEl.hidden = false;
    }
    return;
  }

  const parsedMembers = parseMemberEmails(membersInput?.value || '', ownerEmail);
  if (parsedMembers.error) {
    membersInput?.classList.add('is-error');
    membersInput?.focus();
    if (createErrorEl) {
      createErrorEl.textContent = parsedMembers.error;
      createErrorEl.hidden = false;
    }
    return;
  }

  isCreating = true;
  if (createSubmitBtn) {
    createSubmitBtn.disabled = true;
    createSubmitBtn.textContent = 'Đang tạo...';
  }

  try {
    if (DEMO_MODE) {
      const projects = readDemoStore(DEMO_PROJECTS_KEY);
      projects.unshift({
        id: `proj-${Date.now()}`,
        name,
        description,
        ownerId: currentUser.uid,
        memberEmails: parsedMembers.emails,
        createdAt: new Date().toISOString(),
      });
      writeDemoStore(DEMO_PROJECTS_KEY, projects);
    } else {
      const { addDoc, collection, serverTimestamp } = firebaseFirestoreModule;
      await addDoc(collection(db, 'projects'), {
        name,
        description,
        ownerId: currentUser.uid,
        memberEmails: parsedMembers.emails,
        createdAt: serverTimestamp(),
      });
    }

    closeModal(createModal);
    showToast(`Đã tạo dự án "${name}".`, 'success');
  } catch (error) {
    console.error('[BinB] Lỗi tạo dự án:', error);
    if (createErrorEl) {
      createErrorEl.textContent = 'Không thể tạo dự án. Vui lòng kiểm tra quyền Firestore.';
      createErrorEl.hidden = false;
    }
  } finally {
    isCreating = false;
    if (createSubmitBtn) {
      createSubmitBtn.disabled = false;
      createSubmitBtn.textContent = 'Tạo dự án';
    }
  }
}

async function handleDeleteProject() {
  if (!pendingDeleteProject || isDeleting) return;
  const target = pendingDeleteProject;

  if (target.ownerId !== currentUser?.uid) {
    showToast('Chỉ chủ dự án mới có quyền xóa.', 'warn');
    closeModal(deleteModal);
    return;
  }

  isDeleting = true;
  if (confirmDeleteBtn) {
    confirmDeleteBtn.disabled = true;
    confirmDeleteBtn.textContent = 'Đang xóa...';
  }

  try {
    if (DEMO_MODE) {
      const nextProjects = readDemoStore(DEMO_PROJECTS_KEY).filter((p) => p.id !== target.id);
      const nextTasks = readDemoStore(DEMO_TASKS_KEY).filter((t) => t.projectId !== target.id);
      writeDemoStore(DEMO_TASKS_KEY, nextTasks);
      writeDemoStore(DEMO_PROJECTS_KEY, nextProjects);
    } else {
      const { collection, deleteDoc, doc, getDocs, writeBatch } =
        firebaseFirestoreModule;
      const tasksSnap = await getDocs(collection(db, 'projects', target.id, 'tasks'));
      if (!tasksSnap.empty) {
        const batch = writeBatch(db);
        tasksSnap.forEach((taskDoc) => batch.delete(taskDoc.ref));
        await batch.commit();
      }
      await deleteDoc(doc(db, 'projects', target.id));
    }

    closeModal(deleteModal);
    pendingDeleteProject = null;
    showToast(`Đã xóa dự án "${target.name}".`, 'success');
  } catch (error) {
    console.error('[BinB] Lỗi xóa dự án:', error);
    showToast('Không thể xóa dự án.', 'danger');
  } finally {
    isDeleting = false;
    if (confirmDeleteBtn) {
      confirmDeleteBtn.disabled = false;
      confirmDeleteBtn.textContent = 'Xóa dự án';
    }
  }
}

function formatISODateOffset(daysOffset) {
  const date = new Date(Date.now() + daysOffset * 86400000);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildSampleTasks(projectId, projectName, userEmail) {
  const now = Date.now();
  return [
    {
      projectId,
      projectName,
      title: 'Chuẩn hóa bộ token sáng tối',
      description: 'Kiểm tra độ tương phản Light/Dark trên các trang nội bộ.',
      status: 'todo',
      priority: 'medium',
      assigneeEmail: userEmail,
      dueDate: formatISODateOffset(3),
      checklist: [
        { id: 'ck-1', text: 'Rà soát màu nền Light mode', completed: true },
        { id: 'ck-2', text: 'Rà soát màu nền Dark mode', completed: false },
      ],
      order: 0,
      createdBy: currentUser.uid,
      createdAt: new Date(now - 5000).toISOString(),
      updatedAt: new Date(now - 5000).toISOString(),
    },
    {
      projectId,
      projectName,
      title: 'Thiết kế bộ lọc việc theo thành viên',
      description: 'Cho phép lọc nhanh theo người phụ trách và mức độ ưu tiên.',
      status: 'todo',
      priority: 'low',
      assigneeEmail: 'lan@e.tlu.edu.vn',
      dueDate: formatISODateOffset(5),
      checklist: [],
      order: 1,
      createdBy: currentUser.uid,
      createdAt: new Date(now - 4000).toISOString(),
      updatedAt: new Date(now - 4000).toISOString(),
    },
    {
      projectId,
      projectName,
      title: 'Kéo thả thẻ Kanban giữa 3 cột',
      description: 'Cập nhật trạng thái To Do, In Progress, Done tức thì.',
      status: 'inprogress',
      priority: 'high',
      assigneeEmail: userEmail,
      dueDate: formatISODateOffset(1),
      checklist: [
        { id: 'ck-3', text: 'Bắt sự kiện dragstart & dragover', completed: true },
        { id: 'ck-4', text: 'Highlight viền nét đứt cột đích', completed: true },
        { id: 'ck-5', text: 'Ghi trạng thái mới lên Firestore', completed: false },
        { id: 'ck-6', text: 'Kiểm thử đồng bộ 2 tab', completed: false },
      ],
      order: 0,
      createdBy: currentUser.uid,
      createdAt: new Date(now - 3000).toISOString(),
      updatedAt: new Date(now - 3000).toISOString(),
    },
    {
      projectId,
      projectName,
      title: 'Đồng bộ bình luận công việc real-time',
      description: 'Hiển thị trao đổi ngay khi thành viên cập nhật tiến độ.',
      status: 'inprogress',
      priority: 'medium',
      assigneeEmail: 'nam@e.tlu.edu.vn',
      dueDate: formatISODateOffset(2),
      checklist: [
        { id: 'ck-7', text: 'Tạo subcollection comments', completed: true },
        { id: 'ck-8', text: 'Render danh sách theo thời gian', completed: false },
      ],
      order: 1,
      createdBy: currentUser.uid,
      createdAt: new Date(now - 2000).toISOString(),
      updatedAt: new Date(now - 2000).toISOString(),
    },
    {
      projectId,
      projectName,
      title: 'Hoàn thiện xác thực tài khoản & hồ sơ',
      description: 'Đăng nhập Email, Facebook, Mail Thủy Lợi và menu avatar.',
      status: 'done',
      priority: 'medium',
      assigneeEmail: userEmail,
      dueDate: formatISODateOffset(-1),
      checklist: [
        { id: 'ck-9', text: 'Hoàn thiện login.html Prompt #402', completed: true },
        { id: 'ck-10', text: 'Hoàn thiện register.html', completed: true },
        { id: 'ck-11', text: 'Hoàn thiện menu avatar #408', completed: true },
      ],
      order: 0,
      createdBy: currentUser.uid,
      createdAt: new Date(now - 1000).toISOString(),
      updatedAt: new Date(now - 1000).toISOString(),
    },
  ];
}

async function handleSeedSampleProject() {
  if (isSeeding) return;
  isSeeding = true;

  const buttonsToDisable = [seedBtn, emptySeedBtn].filter(Boolean);
  buttonsToDisable.forEach((btn) => {
    btn.disabled = true;
    btn.textContent = 'Đang tạo...';
  });

  const userEmail = (currentProfile?.email || currentUser?.email || 'demo@e.tlu.edu.vn').toLowerCase();
  const memberEmails = Array.from(new Set([userEmail, 'lan@e.tlu.edu.vn', 'nam@e.tlu.edu.vn']));

  try {
    if (DEMO_MODE) {
      const projectId = `proj-sample-${Date.now()}`;
      const projects = readDemoStore(DEMO_PROJECTS_KEY);
      projects.unshift({
        id: projectId,
        name: 'BinB Product Sprint',
        description: 'Dự án mẫu gồm 5 công việc phân bổ ở 3 cột Kanban.',
        ownerId: currentUser.uid,
        memberEmails,
        createdAt: new Date().toISOString(),
      });

      const tasks = readDemoStore(DEMO_TASKS_KEY);
      const sampleTasks = buildSampleTasks(projectId, 'BinB Product Sprint', userEmail).map((task, idx) => ({
        id: `task-sample-${Date.now()}-${idx}`,
        ...task,
      }));

      writeDemoStore(DEMO_TASKS_KEY, [...sampleTasks, ...tasks]);
      writeDemoStore(DEMO_PROJECTS_KEY, projects);
    } else {
      const { addDoc, collection, doc, serverTimestamp, writeBatch } = firebaseFirestoreModule;
      const projectRef = await addDoc(collection(db, 'projects'), {
        name: 'BinB Product Sprint',
        description: 'Dự án mẫu gồm 5 công việc phân bổ ở 3 cột Kanban.',
        ownerId: currentUser.uid,
        memberEmails,
        createdAt: serverTimestamp(),
      });

      const batch = writeBatch(db);
      const sampleTasks = buildSampleTasks(projectRef.id, 'BinB Product Sprint', userEmail);
      sampleTasks.forEach((task) => {
        const taskRef = doc(collection(db, 'projects', projectRef.id, 'tasks'));
        batch.set(taskRef, {
          ...task,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }

    showToast('Đã tạo dự án mẫu kèm 5 thẻ công việc.', 'success');
  } catch (error) {
    console.error('[BinB] Lỗi tạo dự án mẫu:', error);
    showToast('Không thể tạo dự án mẫu.', 'danger');
  } finally {
    isSeeding = false;
    buttonsToDisable.forEach((btn) => {
      btn.disabled = false;
      btn.textContent = 'Tạo dự án mẫu';
    });
  }
}

/* ==========================================================================
   Bootstrap Page
   ========================================================================== */

const shell = await initAppShell({
  activeNav: 'projects',
  title: 'Dự án',
  onNewProject: openCreateModal,
});

currentUser = shell.user;
currentProfile = shell.profile;

openCreateBtn?.addEventListener('click', openCreateModal);
emptyCreateBtn?.addEventListener('click', openCreateModal);
seedBtn?.addEventListener('click', handleSeedSampleProject);
emptySeedBtn?.addEventListener('click', handleSeedSampleProject);
createForm?.addEventListener('submit', handleCreateProject);
confirmDeleteBtn?.addEventListener('click', handleDeleteProject);

subscribeProjects();

// Auto-open modal when arriving via sidebar "+ Dự án mới" from another page
if (new URLSearchParams(window.location.search).get('new') === '1') {
  openCreateModal();
  window.history.replaceState({}, '', 'projects.html');
}
