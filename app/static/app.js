// Alumni Tracking System Frontend Logic (Auth, Roles & Classmates Onboarding)
let allUsers = [];
let allJobs = [];
let allApplications = [];
let allDepartments = [];
let currentUser = null; // { id, name, email, department, role } or null (guest)
let currentView = 'table'; // 'table' or 'grid'
let currentMainTab = 'jobs'; // default public tab: 'jobs'
let guestBrowsingPortal = false;

function getAuthToken() {
  return localStorage.getItem('alumni_jwt') || '';
}

function setAuthToken(token) {
  if (token) localStorage.setItem('alumni_jwt', token);
  else localStorage.removeItem('alumni_jwt');
}

async function authFetch(url, options = {}) {
  const token = getAuthToken();
  const headers = Object.assign({}, options.headers || {});
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return fetch(url, Object.assign({}, options, { headers }));
}

document.addEventListener('DOMContentLoaded', () => {
  initApp();
});

async function initApp() {
  checkApiHealth();
  setupEventListeners();
  await syncAuthState();

  // Periodic health check every 20 seconds
  setInterval(checkApiHealth, 20000);
}

async function syncAuthState() {
  try {
    const res = await authFetch('/api/me');
    if (res.ok) {
      currentUser = await res.json();
      logApiEvent('GET', '/api/me', '200 OK', `${currentUser.name} (${currentUser.role})`);
    } else {
      currentUser = null;
      if (res.status === 401) setAuthToken('');
    }
  } catch (err) {
    currentUser = null;
  }

  applyRoleNavigation();
  await loadPublicStats();
  await loadJobs();
  if (currentUser) {
    await loadUsers();
    await loadApplications();
  } else {
    allUsers = [];
    allApplications = [];
    switchMainTab('jobs');
  }
}

async function loadPublicStats() {
  try {
    const res = await fetch('/api/stats');
    if (res.ok) {
      const data = await res.json();
      if (data.counts) {
        const usersEl = document.getElementById('statTotalUsers');
        const jobsEl = document.getElementById('statTotalJobs');
        const appsEl = document.getElementById('statTotalApps');
        if (usersEl) usersEl.textContent = data.counts.alumni;
        if (jobsEl) jobsEl.textContent = data.counts.job_postings;
        if (appsEl) appsEl.textContent = data.counts.applications;

        const summaryEl = document.getElementById('welcomeLiveSummary');
        if (summaryEl) {
          summaryEl.textContent = `${data.counts.alumni} mezun ve öğrenci · ${data.counts.job_postings} aktif dayanışma ve kariyer fırsatı`;
        }
      }
      if (Array.isArray(data.departments)) {
        allDepartments = data.departments;
        renderWelcomeDepartments();
      }
    }
  } catch (_) {}
}

// ----------------------------------------
// Classmates-Style Onboarding Wizard
// ----------------------------------------
function updateWelcomeGateVisibility() {
  const gate = document.getElementById('welcomeGate');
  const workspace = document.getElementById('portalWorkspace');
  if (!gate || !workspace) return;

  if (currentUser) {
    gate.style.display = 'none';
    workspace.style.display = 'flex';
  } else if (guestBrowsingPortal) {
    gate.style.display = 'none';
    workspace.style.display = 'flex';
  } else {
    gate.style.display = 'block';
    workspace.style.display = 'none';
  }
}

function dismissWelcomeGate() {
  guestBrowsingPortal = true;
  updateWelcomeGateVisibility();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function openWelcomeWithStep(step) {
  guestBrowsingPortal = false;
  updateWelcomeGateVisibility();
  showWelcomeStep(step);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function showWelcomeStep(step) {
  const steps = {
    role: document.getElementById('welcomeStepRole'),
    dept: document.getElementById('welcomeStepDept'),
    register: document.getElementById('welcomeStepRegister'),
    login: document.getElementById('welcomeStepLogin'),
  };
  Object.entries(steps).forEach(([key, el]) => {
    if (el) el.classList.toggle('active', key === step);
  });

  const titleEl = document.getElementById('welcomeMainTitle');
  const subEl = document.getElementById('welcomeMainSubtitle');
  if (titleEl && subEl) {
    if (step === 'dept') {
      titleEl.textContent = 'İstanbul Üniversitesi Mezun ve Öğrenci Dayanışma Platformuna Hoş Geldin — Lütfen bölümünü seçer misin?';
      subEl.textContent = 'Mezun olduğun veya okuduğun bölümü seç; aynı bölümden arkadaşlarınla buluşmak için kaydını hemen oluşturalım.';
      renderWelcomeDepartments();
      const searchEl = document.getElementById('welcomeDeptSearch');
      if (searchEl) {
        searchEl.value = '';
        setTimeout(() => searchEl.focus(), 80);
      }
    } else if (step === 'register') {
      titleEl.textContent = 'Aramıza Katılmaya Bir Adım Kaldı';
      subEl.textContent = 'Kısa bilgilerini doldur; bölümündeki mezun ve öğrencilerle hemen tanışmaya başla.';
    } else if (step === 'login') {
      titleEl.textContent = 'Tekrar Hoş Geldin';
      subEl.textContent = 'Öğrenci veya mezun hesabınla giriş yaparak topluluk portalına devam et.';
      const emailEl = document.getElementById('wLoginEmail');
      if (emailEl) setTimeout(() => emailEl.focus(), 80);
    } else {
      titleEl.textContent = 'İstanbul Üniversitesi Mezun ve Öğrenci Dayanışma Platformuna Hoş Geldin';
      subEl.textContent = 'Aynı sıralardan geçmiş mezunlar ve öğrenciler için samimi bir tanışma, mentorluk ve kariyer yardımlaşma ağı.';
    }
  }
}

function renderWelcomeDepartments(filterText = '') {
  const grid = document.getElementById('welcomeDeptGrid');
  if (!grid) return;

  const fallbackDepts = [
    { name: 'Yönetim Bilişim Sistemleri', count: 0 },
    { name: 'Bilgisayar Mühendisliği', count: 0 },
    { name: 'Endüstri Mühendisliği', count: 0 },
    { name: 'İşletme', count: 0 },
    { name: 'İktisat', count: 0 },
    { name: 'Hukuk', count: 0 },
    { name: 'Siyaset Bilimi ve Uluslararası İlişkiler', count: 0 },
    { name: 'İletişim ve Gazetecilik', count: 0 },
    { name: 'Psikoloji', count: 0 },
    { name: 'Veri Bilimi', count: 0 },
    { name: 'Eczacılık', count: 0 },
    { name: 'Mimarlık', count: 0 },
  ];
  const source = allDepartments.length > 0 ? allDepartments : fallbackDepts;
  const q = filterText.trim().toLowerCase();
  const filtered = q
    ? source.filter(d => d.name.toLowerCase().includes(q))
    : source;

  grid.innerHTML = '';

  filtered.forEach(dept => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dept-choice-card';
    const metaText = dept.count > 0
      ? `${dept.count} mezun ve öğrenci aramızda`
      : 'Bu bölümden ilk katılan ol';
    btn.innerHTML = `
      <span class="dept-choice-name">${escapeHtml(dept.name)}</span>
      <span class="dept-choice-meta">${escapeHtml(metaText)}</span>
    `;
    btn.addEventListener('click', () => selectWelcomeDepartment(dept.name, dept.count));
    grid.appendChild(btn);
  });

  if (q && !filtered.some(d => d.name.toLowerCase() === q)) {
    const customBtn = document.createElement('button');
    customBtn.type = 'button';
    customBtn.className = 'dept-choice-card';
    customBtn.style.borderColor = 'rgba(212, 177, 106, 0.5)';
    const cleanName = filterText.trim();
    customBtn.innerHTML = `
      <span class="dept-choice-name">"${escapeHtml(cleanName)}" ile devam et →</span>
      <span class="dept-choice-meta">Kendi bölümünü ekleyerek kayıt ol</span>
    `;
    customBtn.addEventListener('click', () => selectWelcomeDepartment(cleanName, 0));
    grid.appendChild(customBtn);
  }
}

function selectWelcomeDepartment(deptName, deptCount) {
  const nameEl = document.getElementById('welcomeChosenDeptName');
  const countEl = document.getElementById('welcomeChosenDeptCount');
  const inputEl = document.getElementById('wRegDepartment');

  if (nameEl) nameEl.textContent = deptName;
  if (countEl) {
    countEl.textContent = deptCount > 0
      ? `Bu bölümden ${deptCount} mezun ve öğrenci şu an aramızda.`
      : 'Bu bölümden topluluğa katılan ilk üyelerimizden biri olacaksın.';
  }
  if (inputEl) inputEl.value = deptName;

  showWelcomeStep('register');
  const regName = document.getElementById('wRegName');
  if (regName) setTimeout(() => regName.focus(), 80);
}

async function handleWelcomeRegister(e) {
  e.preventDefault();
  const name = document.getElementById('wRegName').value.trim();
  const email = document.getElementById('wRegEmail').value.trim();
  const department = document.getElementById('wRegDepartment').value.trim();
  const password = document.getElementById('wRegPassword').value;
  const btn = document.getElementById('welcomeRegisterSubmitBtn');
  btn.disabled = true;

  try {
    const res = await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, department, password })
    });
    const data = await res.json();
    if (res.status === 201) {
      setAuthToken(data.token);
      showToast(`Aramıza hoş geldin, ${data.user.name}.`, 'success');
      document.getElementById('welcomeRegisterForm').reset();
      await syncAuthState();
    } else {
      showToast(data.detail || data.reason || 'Kayıt tamamlanamadı.', 'error');
    }
  } catch (err) {
    showToast('Sunucu ile bağlantı kurulamadı.', 'error');
  } finally {
    btn.disabled = false;
  }
}

async function handleWelcomeLogin(e) {
  e.preventDefault();
  const email = document.getElementById('wLoginEmail').value.trim();
  const password = document.getElementById('wLoginPassword').value;
  const btn = document.getElementById('welcomeLoginSubmitBtn');
  btn.disabled = true;

  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (res.ok) {
      setAuthToken(data.token);
      showToast(`Hoş geldin, ${data.user.name}.`, 'success');
      document.getElementById('welcomeLoginForm').reset();
      await syncAuthState();
    } else {
      showToast(data.error || data.detail || 'E-posta veya parola hatalı.', 'error');
    }
  } catch (err) {
    showToast('Sunucu ile bağlantı kurulamadı.', 'error');
  } finally {
    btn.disabled = false;
  }
}

function applyRoleNavigation() {
  const isGuest = !currentUser;
  const isAdmin = currentUser && currentUser.role === 'admin';
  const isGraduate = currentUser && currentUser.role === 'graduate';

  document.querySelectorAll('.role-guest-only').forEach(el => {
    el.style.display = isGuest ? '' : 'none';
  });
  document.querySelectorAll('.role-auth-only').forEach(el => {
    el.style.display = !isGuest ? '' : 'none';
  });
  document.querySelectorAll('.role-admin-only').forEach(el => {
    el.style.display = isAdmin ? '' : 'none';
  });
  document.querySelectorAll('.role-graduate-only').forEach(el => {
    el.style.display = isGraduate ? '' : 'none';
  });

  const badge = document.getElementById('navUserBadge');
  if (badge && currentUser) {
    const roleLabel = currentUser.role === 'admin' ? 'Yönetici' : 'Mezun';
    badge.textContent = `${currentUser.name} · ${roleLabel}`;
  }

  if (isGuest && currentMainTab !== 'jobs') {
    switchMainTab('jobs');
  } else {
    switchMainTab(currentMainTab);
  }

  updateWelcomeGateVisibility();
}

async function handleLogin(e) {
  e.preventDefault();
  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  const btn = document.getElementById('loginSubmitBtn');
  btn.disabled = true;

  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (res.ok) {
      setAuthToken(data.token);
      showToast(`Hoş geldiniz, ${data.user.name}.`, 'success');
      logApiEvent('POST', '/api/login', '200 OK', `Token alındı (${data.user.role})`);
      closeModal('loginModal');
      document.getElementById('loginForm').reset();
      await syncAuthState();
    } else {
      showToast(data.error || data.detail || 'Giriş başarısız.', 'error');
      logApiEvent('POST', '/api/login', `${res.status}`, data.error || data.detail);
    }
  } catch (err) {
    showToast('Sunucu hatası!', 'error');
  } finally {
    btn.disabled = false;
  }
}

async function handleRegister(e) {
  e.preventDefault();
  const name = document.getElementById('regName').value.trim();
  const email = document.getElementById('regEmail').value.trim();
  const department = document.getElementById('regDepartment').value.trim();
  const password = document.getElementById('regPassword').value;
  const btn = document.getElementById('registerSubmitBtn');
  btn.disabled = true;

  try {
    const res = await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, department, password })
    });
    const data = await res.json();
    if (res.status === 201) {
      setAuthToken(data.token);
      showToast(`Kayıt başarılı! Hoş geldiniz, ${data.user.name}.`, 'success');
      logApiEvent('POST', '/api/register', '201 Created', `${data.user.email} (graduate)`);
      closeModal('registerModal');
      document.getElementById('registerForm').reset();
      await syncAuthState();
    } else {
      showToast(data.detail || data.reason || 'Kayıt başarısız.', 'error');
      logApiEvent('POST', '/api/register', `${res.status}`, data.detail || data.reason);
    }
  } catch (err) {
    showToast('Sunucu hatası!', 'error');
  } finally {
    btn.disabled = false;
  }
}

async function handleLogout() {
  try {
    await authFetch('/api/logout', { method: 'POST' });
  } catch (_) {}
  setAuthToken('');
  currentUser = null;
  guestBrowsingPortal = false;
  showToast('Oturum kapatıldı.', 'info');
  logApiEvent('POST', '/api/logout', '200 OK', 'Çıkış yapıldı');
  await syncAuthState();
  showWelcomeStep('role');
}

// ----------------------------------------
// Event Listeners & UI Toggles
// ----------------------------------------
function setupEventListeners() {
  // Department search inside Classmates-style onboarding
  const welcomeDeptSearch = document.getElementById('welcomeDeptSearch');
  if (welcomeDeptSearch) {
    welcomeDeptSearch.addEventListener('input', (e) => {
      renderWelcomeDepartments(e.target.value);
    });
  }

  // Search input for alumni
  const searchInput = document.getElementById('searchInput');
  const clearSearchBtn = document.getElementById('clearSearchBtn');

  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      const val = e.target.value.trim();
      clearSearchBtn.style.display = val ? 'block' : 'none';
      filterAndRender();
    });

    clearSearchBtn.addEventListener('click', () => {
      searchInput.value = '';
      clearSearchBtn.style.display = 'none';
      filterAndRender();
    });
  }

  // Department filter
  const deptFilter = document.getElementById('deptFilter');
  if (deptFilter) {
    deptFilter.addEventListener('change', () => {
      filterAndRender();
    });
  }

  // Search input for jobs
  const jobSearchInput = document.getElementById('jobSearchInput');
  if (jobSearchInput) {
    jobSearchInput.addEventListener('input', (e) => {
      const val = e.target.value.toLowerCase().trim();
      const filtered = allJobs.filter(j => 
        j.title.toLowerCase().includes(val) || 
        j.company.toLowerCase().includes(val) ||
        String(j.id) === val
      );
      renderJobsTable(filtered);
    });
  }

  // View switches
  const viewTableBtn = document.getElementById('viewTableBtn');
  const viewGridBtn = document.getElementById('viewGridBtn');
  if (viewTableBtn) viewTableBtn.addEventListener('click', () => setView('table'));
  if (viewGridBtn) viewGridBtn.addEventListener('click', () => setView('grid'));

  // Refresh button
  const refreshBtn = document.getElementById('refreshBtn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => {
      loadUsers();
      loadJobs();
      loadApplications();
    });
  }

  // Open Add User Modal
  const openAddModalBtn = document.getElementById('openAddModalBtn');
  if (openAddModalBtn) {
    openAddModalBtn.addEventListener('click', () => openAddModal());
  }

  // Seed Data Button (Week 5 & 6: Factory & Seeder)
  const seedBtn = document.getElementById('seedDataBtn');
  if (seedBtn) {
    seedBtn.addEventListener('click', async () => {
      seedBtn.disabled = true;
      const originalText = seedBtn.innerHTML;
      seedBtn.innerHTML = 'Ekleniyor...';
      try {
        const res = await authFetch('/api/seed?count=50', { method: 'POST' });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || data.detail || 'Yetki hatası (Admin gerekli)!', 'error');
          logApiEvent('POST', '/api/seed', `${res.status}`, data.error || data.detail);
        } else {
          showToast(data.message || 'Veritabanı başarıyla tohumlandı!', 'success');
          logApiEvent('POST', '/api/seed', '200 OK', 'Seed complete');
          await loadUsers();
          await loadJobs();
          await loadApplications();
        }
      } catch (err) {
        showToast('Tohum verisi eklenirken hata oluştu!', 'error');
        logApiEvent('POST', '/api/seed', 'ERR', err.message);
      } finally {
        seedBtn.disabled = false;
        seedBtn.innerHTML = originalText;
      }
    });
  }

  // Toggle API Console
  const toggleConsoleBtn = document.getElementById('toggleConsoleBtn');
  if (toggleConsoleBtn) {
    toggleConsoleBtn.addEventListener('click', () => {
      const body = document.getElementById('consoleBody');
      const icon = document.querySelector('.console-toggle-icon');
      if (body.style.display === 'none') {
        body.style.display = 'block';
        icon.textContent = '▾';
      } else {
        body.style.display = 'none';
        icon.textContent = '▸';
      }
    });
  }

  // Close modals when clicking backdrop
  document.querySelectorAll('.modal-backdrop').forEach(modal => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        modal.classList.remove('active');
      }
    });
  });
}

function setView(view) {
  currentView = view;
  const tableBtn = document.getElementById('viewTableBtn');
  const gridBtn = document.getElementById('viewGridBtn');
  const tableView = document.getElementById('tableView');
  const gridView = document.getElementById('gridView');

  if (view === 'table') {
    tableBtn.classList.add('active');
    gridBtn.classList.remove('active');
    tableView.style.display = 'block';
    gridView.style.display = 'none';
  } else {
    tableBtn.classList.remove('active');
    gridBtn.classList.add('active');
    tableView.style.display = 'none';
    gridView.style.display = 'grid';
  }
}

// ----------------------------------------
// Main Tab Switching (Week 6 Multi-Entity)
// ----------------------------------------
function switchMainTab(tab) {
  currentMainTab = tab;

  const btnAlumni = document.getElementById('tabBtnAlumni');
  const btnJobs = document.getElementById('tabBtnJobs');
  const btnApps = document.getElementById('tabBtnApps');

  const contentAlumni = document.getElementById('alumniTabContent');
  const contentJobs = document.getElementById('jobsTabContent');
  const contentApps = document.getElementById('applicationsTabContent');

  btnAlumni.classList.toggle('active', tab === 'alumni');
  btnJobs.classList.toggle('active', tab === 'jobs');
  btnApps.classList.toggle('active', tab === 'applications');

  contentAlumni.style.display = tab === 'alumni' ? 'block' : 'none';
  contentJobs.style.display = tab === 'jobs' ? 'block' : 'none';
  contentApps.style.display = tab === 'applications' ? 'block' : 'none';

  if (tab === 'jobs') loadJobs();
  if (tab === 'applications') loadApplications();
}

// ----------------------------------------
// API Health & Database Status
// ----------------------------------------
async function checkApiHealth() {
  const indicator = document.getElementById('healthIndicator');
  const statusText = document.getElementById('healthStatusText');

  try {
    const res = await fetch('/api/health');
    const data = await res.json();
    if (res.ok && data.status === 'ok') {
      indicator.className = 'health-indicator online';
      statusText.textContent = 'Topluluk Çevrimiçi';
    } else {
      indicator.className = 'health-indicator degraded';
      statusText.textContent = 'Bağlantı Bekleniyor';
    }
  } catch (err) {
    indicator.className = 'health-indicator offline';
    statusText.textContent = 'Bağlantı Hatası';
  }
}

// ----------------------------------------
// TAB 1: USERS (MEZUNLAR)
// ----------------------------------------
async function loadUsers() {
  const spinner = document.getElementById('loadingSpinner');
  const emptyState = document.getElementById('emptyState');
  const tableView = document.getElementById('tableView');
  const gridView = document.getElementById('gridView');

  spinner.style.display = 'flex';
  emptyState.style.display = 'none';
  tableView.style.display = 'none';
  gridView.style.display = 'none';

  try {
    const res = await authFetch('/api/users');
    const data = await res.json();

    if (res.ok) {
      allUsers = data;
      logApiEvent('GET', '/api/users', '200 OK', `${allUsers.length} mezun yüklendi`);
      populateDepartmentFilter(allUsers);
      updateUserStats(allUsers);
      filterAndRender();
    } else {
      logApiEvent('GET', '/api/users', `${res.status}`, data.error || 'Yetki gerekli');
    }
  } catch (err) {
    showToast('Sunucu ile bağlantı kurulamadı.', 'error');
    logApiEvent('GET', '/api/users', 'ERR', err.message);
  } finally {
    spinner.style.display = 'none';
  }
}

function filterAndRender() {
  const searchInput = document.getElementById('searchInput');
  const deptFilter = document.getElementById('deptFilter');

  const searchTerm = searchInput ? searchInput.value.toLowerCase().trim() : '';
  const selectedDept = deptFilter ? deptFilter.value : '';

  const filtered = allUsers.filter(u => {
    const matchesSearch = !searchTerm ||
      u.name.toLowerCase().includes(searchTerm) ||
      u.email.toLowerCase().includes(searchTerm) ||
      u.department.toLowerCase().includes(searchTerm) ||
      u.id.toString() === searchTerm;

    const matchesDept = !selectedDept || u.department.toLowerCase() === selectedDept.toLowerCase();
    return matchesSearch && matchesDept;
  });

  const emptyState = document.getElementById('emptyState');
  const tableView = document.getElementById('tableView');
  const gridView = document.getElementById('gridView');

  if (filtered.length === 0) {
    emptyState.style.display = 'block';
    tableView.style.display = 'none';
    gridView.style.display = 'none';
  } else {
    emptyState.style.display = 'none';
    if (currentView === 'table') {
      tableView.style.display = 'block';
      gridView.style.display = 'none';
    } else {
      tableView.style.display = 'none';
      gridView.style.display = 'grid';
    }

    renderTable(filtered);
    renderGrid(filtered);
  }
}

function renderTable(users) {
  const tbody = document.getElementById('alumniTableBody');
  tbody.innerHTML = '';

  users.forEach(user => {
    const isAdmin = currentUser && currentUser.role === 'admin';
    const isSelf = currentUser && currentUser.id === user.id;
    const canEdit = isAdmin || isSelf;
    const canPostFor = isAdmin || isSelf;
    const canDelete = isAdmin;

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><span class="id-badge">#${user.id}</span></td>
      <td>
        <div class="user-cell">
          <div class="user-avatar">${getInitials(user.name)}</div>
          <span class="user-name-title">${escapeHtml(user.name)}</span>
          <span class="badge" style="margin-left:0.35rem; font-size:0.7rem;">${user.role === 'admin' ? 'Yönetici' : 'Mezun'}</span>
        </div>
      </td>
      <td><a href="mailto:${escapeHtml(user.email)}" class="email-link">${escapeHtml(user.email)}</a></td>
      <td><span class="dept-badge">${escapeHtml(user.department)}</span></td>
      <td style="text-align: right;">
        <div class="actions-group">
          <button class="action-btn" onclick="inspectUser(${user.id})" title="Profili ve paylaştığı fırsatları görüntüle">
            Profili Gör
          </button>
          ${canPostFor ? `<button class="action-btn primary-action" onclick="openAddJobForUser(${user.id})" title="Bu üye adına ilan paylaş">+ İlan</button>` : ''}
          ${canEdit ? `<button class="action-btn edit-btn" onclick="openEditModal(${user.id})" title="Bilgileri düzenle">Düzenle</button>` : ''}
          ${canDelete ? `<button class="action-btn del-btn" onclick="openDeleteModal(${user.id}, '${escapeHtml(user.name)}')" title="Kaydı kaldır">Kaldır</button>` : ''}
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function renderGrid(users) {
  const grid = document.getElementById('gridView');
  grid.innerHTML = '';

  users.forEach(user => {
    const card = document.createElement('div');
    card.className = 'alumni-card';
    card.innerHTML = `
      <div class="card-top">
        <div class="card-profile">
          <div class="card-avatar">${getInitials(user.name)}</div>
          <div class="card-info">
            <h3>${escapeHtml(user.name)}</h3>
            <span class="dept-badge">${escapeHtml(user.department)}</span>
          </div>
        </div>
        <span class="id-badge">#${user.id}</span>
      </div>
      <div class="card-details">
        <div class="detail-row">
          <a href="mailto:${escapeHtml(user.email)}" class="email-link">${escapeHtml(user.email)}</a>
        </div>
      </div>
      <div class="card-actions">
        <button class="btn btn-secondary btn-sm" onclick="inspectUser(${user.id})">Profili Gör</button>
        <button class="btn btn-secondary btn-sm" onclick="openAddJobForUser(${user.id})">+ İlan</button>
        <button class="btn btn-secondary btn-sm" onclick="openEditModal(${user.id})">Düzenle</button>
        <button class="btn btn-danger btn-sm" onclick="openDeleteModal(${user.id}, '${escapeHtml(user.name)}')">Kaldır</button>
      </div>
    `;
    grid.appendChild(card);
  });
}

function populateDepartmentFilter(users) {
  const deptSelect = document.getElementById('deptFilter');
  if (!deptSelect) return;
  const currentVal = deptSelect.value;
  const departments = [...new Set(users.map(u => u.department))].sort();

  deptSelect.innerHTML = '<option value="">Tüm Bölümler</option>';
  departments.forEach(dept => {
    const opt = document.createElement('option');
    opt.value = dept;
    opt.textContent = dept;
    if (dept === currentVal) opt.selected = true;
    deptSelect.appendChild(opt);
  });
}

function updateUserStats(users) {
  document.getElementById('statTotalUsers').textContent = users.length;
  document.getElementById('tabCounterAlumni').textContent = users.length;
}

// ----------------------------------------
// User CRUD Operations
// ----------------------------------------
async function handleCreateUser(e) {
  e.preventDefault();
  const idVal = document.getElementById('addUserId').value.trim();
  const name = document.getElementById('addUserName').value.trim();
  const email = document.getElementById('addUserEmail').value.trim();
  const department = document.getElementById('addUserDepartment').value.trim();

  const payload = { name, email, department };
  if (idVal) payload.id = parseInt(idVal, 10);

  const saveBtn = document.getElementById('saveAddBtn');
  saveBtn.disabled = true;

  try {
    const res = await authFetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();

    if (res.status === 201) {
      showToast(`Yeni mezun kaydı eklendi: ${data.name}.`, 'success');
      logApiEvent('POST', '/api/users', '201 Created', `ID: ${data.id} - ${data.name}`);
      closeModal('addModal');
      document.getElementById('addUserForm').reset();
      loadUsers();
    } else {
      showToast(data.detail || 'Kullanıcı eklenemedi.', 'error');
      logApiEvent('POST', '/api/users', `${res.status}`, data.detail);
    }
  } catch (err) {
    showToast('Sunucu hatası oluştu!', 'error');
    logApiEvent('POST', '/api/users', 'ERR', err.message);
  } finally {
    saveBtn.disabled = false;
  }
}

async function handleUpdateUser(e) {
  e.preventDefault();
  const userId = document.getElementById('editUserId').value;
  const method = document.querySelector('input[name="updateMethod"]:checked').value;

  const name = document.getElementById('editUserName').value.trim();
  const email = document.getElementById('editUserEmail').value.trim();
  const department = document.getElementById('editUserDepartment').value.trim();

  let payload = {};
  if (method === 'PUT') {
    payload = { name, email, department };
  } else {
    if (name) payload.name = name;
    if (email) payload.email = email;
    if (department) payload.department = department;
  }

  const saveBtn = document.getElementById('saveEditBtn');
  saveBtn.disabled = true;

  try {
    const res = await authFetch(`/api/users/${userId}`, {
      method: method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();

    if (res.ok) {
      showToast('Mezun bilgileri güncellendi.', 'success');
      logApiEvent(method, `/api/users/${userId}`, `${res.status} OK`, `${data.name}`);
      closeModal('editModal');
      loadUsers();
    } else {
      showToast(data.detail || 'Güncelleme başarısız.', 'error');
      logApiEvent(method, `/api/users/${userId}`, `${res.status}`, data.detail);
    }
  } catch (err) {
    showToast('Sunucu hatası!', 'error');
    logApiEvent(method, `/api/users/${userId}`, 'ERR', err.message);
  } finally {
    saveBtn.disabled = false;
  }
}

async function confirmDeleteUser() {
  const userId = document.getElementById('deleteUserId').value;

  try {
    const res = await authFetch(`/api/users/${userId}`, { method: 'DELETE' });

    if (res.status === 204) {
      showToast('Mezun kaydı kaldırıldı.', 'info');
      logApiEvent('DELETE', `/api/users/${userId}`, '204 No Content', `ID: ${userId} silindi`);
      closeModal('deleteModal');
      loadUsers();
    } else if (res.status === 409) {
      const data = await res.json();
      showToast('Bu mezunun aktif iş ilanları bulunduğu için kaydı silinemiyor.', 'warning');
      logApiEvent('DELETE', `/api/users/${userId}`, '409 Conflict', data.detail);
      closeModal('deleteModal');
    } else {
      const data = await res.json();
      showToast(data.detail || 'Silme işlemi başarısız.', 'error');
      logApiEvent('DELETE', `/api/users/${userId}`, `${res.status}`, data.detail);
    }
  } catch (err) {
    showToast('Silme işlemi sırasında hata oluştu.', 'error');
    logApiEvent('DELETE', `/api/users/${userId}`, 'ERR', err.message);
  }
}

// Inspect with Include: GET /api/users/:id?include=jobs
async function inspectUser(userId) {
  try {
    const res = await authFetch(`/api/users/${userId}?include=jobs`);
    const user = await res.json();

    if (res.ok) {
      logApiEvent('GET', `/api/users/${userId}?include=jobs`, `${res.status} OK`, `${user.name} (Include Jobs)`);

      const body = document.getElementById('detailModalBody');
      const jobsList = user.jobs && user.jobs.length > 0 ? user.jobs.map(j => `
        <div style="background: rgba(31, 122, 83, 0.14); border: 1px solid rgba(88, 185, 140, 0.28); border-radius: 8px; padding: 0.65rem 0.9rem; display: flex; justify-content: space-between; align-items: center;">
          <div>
            <strong style="color: #f4f1e8; font-size: 0.95rem;">${escapeHtml(j.title)}</strong>
            <span style="color: #e5c98a; font-size: 0.85rem; margin-left: 0.4rem;">· ${escapeHtml(j.company)}</span>
          </div>
          <span class="id-badge">#${j.id}</span>
        </div>
      `).join('') : '<p style="color: var(--text-muted); font-size: 0.86rem; margin: 0;">Bu mezun henüz iş veya staj fırsatı paylaşmamış.</p>';

      body.innerHTML = `
        <div style="display:flex; align-items:center; gap: 1rem; margin-bottom: 1.15rem;">
          <div class="user-avatar" style="width: 58px; height: 58px; font-size: 1.25rem;">
            ${getInitials(user.name)}
          </div>
          <div>
            <h3 style="font-size: 1.25rem; font-weight: 700; color:#f4f1e8;">${escapeHtml(user.name)}</h3>
            <span class="dept-badge">${escapeHtml(user.department)}</span>
          </div>
        </div>

        <div style="background: rgba(7, 21, 16, 0.45); border: 1px solid var(--border-subtle); border-radius: 10px; padding: 1rem; font-size: 0.88rem; display: flex; flex-direction: column; gap: 0.5rem; margin-bottom: 1.15rem;">
          <div><strong style="color: var(--text-muted);">Üye No:</strong> <span style="color:#e5c98a;">#${user.id}</span></div>
          <div><strong style="color: var(--text-muted);">E-posta:</strong> <span style="color:#f4f1e8;">${escapeHtml(user.email)}</span></div>
          <div><strong style="color: var(--text-muted);">Bölüm:</strong> <span style="color:#a8e6c5;">${escapeHtml(user.department)}</span></div>
        </div>

        <div style="border-top: 1px solid var(--border-subtle); padding-top: 1rem;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem;">
            <h4 style="margin: 0; color: #f4f1e8; font-size: 0.96rem;">Paylaştığı Fırsatlar</h4>
            <span class="badge">${user.jobs ? user.jobs.length : 0} İlan</span>
          </div>
          <div style="display: flex; flex-direction: column; gap: 0.5rem;">
            ${jobsList}
          </div>
        </div>
      `;
      openModal('detailModal');
    } else {
      showToast(user.detail || 'Kullanıcı bulunamadı.', 'error');
    }
  } catch (err) {
    showToast('Kullanıcı detayı alınamadı.', 'error');
  }
}

// ----------------------------------------
// TAB 2: JOB POSTINGS (WEEK 6)
// ----------------------------------------
async function loadJobs() {
  const spinner = document.getElementById('jobsLoadingSpinner');
  const emptyState = document.getElementById('jobsEmptyState');
  const tableWrapper = document.getElementById('jobsTableWrapper');

  if (spinner) spinner.style.display = 'flex';
  if (emptyState) emptyState.style.display = 'none';

  try {
    const res = await fetch('/api/jobs');
    const jobs = await res.json();

    if (res.ok) {
      allJobs = jobs;
      logApiEvent('GET', '/api/jobs', '200 OK', `${jobs.length} iş ilanı yüklendi`);
      document.getElementById('statTotalJobs').textContent = jobs.length;
      document.getElementById('tabCounterJobs').textContent = jobs.length;

      if (jobs.length === 0) {
        if (emptyState) emptyState.style.display = 'block';
        if (tableWrapper) tableWrapper.style.display = 'none';
      } else {
        if (emptyState) emptyState.style.display = 'none';
        if (tableWrapper) tableWrapper.style.display = 'block';
        renderJobsTable(jobs);
      }
    }
  } catch (err) {
    logApiEvent('GET', '/api/jobs', 'ERR', err.message);
  } finally {
    if (spinner) spinner.style.display = 'none';
  }
}

function renderJobsTable(jobs) {
  const tbody = document.getElementById('jobsTableBody');
  if (!tbody) return;
  tbody.innerHTML = '';

  jobs.forEach(job => {
    const owner = allUsers.find(u => u.id === job.user_id);
    const ownerName = owner ? owner.name : `Mezun #${job.user_id}`;
    const isAdmin = currentUser && currentUser.role === 'admin';
    const isGraduate = currentUser && currentUser.role === 'graduate';
    const canDelete = isAdmin || (currentUser && currentUser.id === job.user_id);

    const tr = document.createElement('tr');
    const descHtml = job.description
      ? `<div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 0.2rem; max-width: 380px;">${escapeHtml(job.description)}</div>`
      : '';
    const cityHtml = job.city
      ? `<div style="font-size: 0.76rem; color: var(--text-dim); margin-top: 0.15rem;">${escapeHtml(job.city)}</div>`
      : '';
    tr.innerHTML = `
      <td><span class="id-badge">#${job.id}</span></td>
      <td>
        <strong style="color: var(--text-main); font-size: 0.95rem;">${escapeHtml(job.title)}</strong>
        ${descHtml}
      </td>
      <td>
        <span style="color: #e5c98a; font-weight: 600;">${escapeHtml(job.company)}</span>
        ${cityHtml}
      </td>
      <td>
        <span class="user-cell" style="cursor: pointer;" onclick="${currentUser ? `inspectUser(${job.user_id})` : `openWelcomeWithStep('login')`}">
          <span style="color: #a8e6c5;">${escapeHtml(ownerName)}</span>
        </span>
      </td>
      <td>
        ${currentUser ? `<button class="action-btn gold-action" onclick="openViewApplicantsModal(${job.id}, '${escapeHtml(job.title)}')">Başvuranları Gör</button>` : '<span style="color: var(--text-dim); font-size:0.82rem;">Üyelere özel</span>'}
      </td>
      <td style="text-align: right;">
        <div class="actions-group">
          ${isGraduate ? `<button class="action-btn primary-action" onclick="applyDirectly(${job.id}, '${escapeHtml(job.title)}')" title="Bu ilana başvur">Başvur</button>` : ''}
          ${canDelete ? `<button class="action-btn del-btn" onclick="deleteJob(${job.id})" title="İlanı kaldır">Kaldır</button>` : ''}
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function openAddJobModal() {
  if (!currentUser) {
    openWelcomeWithStep('login');
    return;
  }
  populateUserDropdown('jobOwnerSelect');
  const select = document.getElementById('jobOwnerSelect');
  if (select && currentUser.role !== 'admin') {
    select.value = currentUser.id;
  }
  openModal('addJobModal');
}

function openAddJobForUser(userId) {
  openAddJobModal();
  const select = document.getElementById('jobOwnerSelect');
  if (select) select.value = userId;
}

function populateUserDropdown(selectId) {
  const select = document.getElementById(selectId);
  if (!select) return;
  select.innerHTML = '<option value="">Mezun Seçin...</option>';
  allUsers.forEach(u => {
    const opt = document.createElement('option');
    opt.value = u.id;
    opt.textContent = `#${u.id} - ${u.name} (${u.department})`;
    select.appendChild(opt);
  });
}

// Nested Route: POST /api/users/:id/jobs
async function handleCreateJob(e) {
  e.preventDefault();
  const userId = document.getElementById('jobOwnerSelect').value;
  const title = document.getElementById('jobTitle').value.trim();
  const company = document.getElementById('jobCompany').value.trim();

  if (!userId) {
    showToast('Lütfen ilanı açacak mezunu seçin.', 'warning');
    return;
  }

  try {
    const res = await authFetch(`/api/users/${userId}/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, company })
    });
    const data = await res.json();

    if (res.status === 201) {
      showToast('İlanınız toplulukla paylaşıldı.', 'success');
      logApiEvent('POST', `/api/users/${userId}/jobs`, '201 Created', `${data.title} @ ${data.company}`);
      closeModal('addJobModal');
      document.getElementById('addJobForm').reset();
      loadJobs();
    } else {
      showToast(data.detail || 'İlan oluşturulamadı.', 'error');
      logApiEvent('POST', `/api/users/${userId}/jobs`, `${res.status}`, data.detail);
    }
  } catch (err) {
    showToast('Sunucu hatası!', 'error');
  }
}

async function deleteJob(jobId) {
  if (!confirm(`İlan #${jobId} silinsin mi? Bağlı başvurular da temizlenecektir.`)) return;

  try {
    const res = await authFetch(`/api/jobs/${jobId}`, { method: 'DELETE' });
    if (res.status === 204) {
      showToast(`İlan #${jobId} silindi.`, 'info');
      logApiEvent('DELETE', `/api/jobs/${jobId}`, '204 No Content', `İlan silindi`);
      loadJobs();
      loadApplications();
    } else {
      showToast('İlan silinemedi.', 'error');
    }
  } catch (err) {
    showToast('Hata oluştu.', 'error');
  }
}

// ----------------------------------------
// TAB 3: APPLICATIONS (WEEK 6)
// ----------------------------------------
async function loadApplications() {
  const spinner = document.getElementById('appsLoadingSpinner');
  const emptyState = document.getElementById('appsEmptyState');
  const tableWrapper = document.getElementById('appsTableWrapper');

  if (spinner) spinner.style.display = 'flex';
  if (emptyState) emptyState.style.display = 'none';

  try {
    const res = await authFetch('/api/applications');
    const apps = await res.json();

    if (res.ok) {
      allApplications = apps;
      logApiEvent('GET', '/api/applications', '200 OK', `${apps.length} başvuru yüklendi`);
      document.getElementById('statTotalApps').textContent = apps.length;
      document.getElementById('tabCounterApps').textContent = apps.length;

      if (apps.length === 0) {
        if (emptyState) emptyState.style.display = 'block';
        if (tableWrapper) tableWrapper.style.display = 'none';
      } else {
        if (emptyState) emptyState.style.display = 'none';
        if (tableWrapper) tableWrapper.style.display = 'block';
        renderApplicationsTable(apps);
      }
    }
  } catch (err) {
    logApiEvent('GET', '/api/applications', 'ERR', err.message);
  } finally {
    if (spinner) spinner.style.display = 'none';
  }
}

function renderApplicationsTable(apps) {
  const tbody = document.getElementById('appsTableBody');
  if (!tbody) return;
  tbody.innerHTML = '';

  apps.forEach(app => {
    const applicant = allUsers.find(u => u.id === app.user_id);
    const applicantName = applicant ? applicant.name : `Mezun #${app.user_id}`;

    const job = allJobs.find(j => j.id === app.job_posting_id);
    const jobTitle = job ? `${job.title} (@ ${job.company})` : `İlan #${app.job_posting_id}`;

    const tr = document.createElement('tr');
    const statusLabels = { applied: 'Başvuruldu', interview: 'Görüşmede', accepted: 'Kabul Edildi', rejected: 'Sonuçlandı' };
    tr.innerHTML = `
      <td><span class="id-badge">#${app.id}</span></td>
      <td>
        <strong style="color: #a8e6c5; cursor: pointer;" onclick="inspectUser(${app.user_id})">${escapeHtml(applicantName)}</strong>
      </td>
      <td>
        <strong style="color: var(--text-main);">${escapeHtml(jobTitle)}</strong>
      </td>
      <td>
        <span class="status-pill status-${app.status}">${statusLabels[app.status] || app.status}</span>
      </td>
      <td style="text-align: right;">
        <div class="actions-group">
          <select class="custom-select" style="padding: 0.28rem 0.55rem; font-size: 0.8rem;" onchange="updateApplicationStatus(${app.id}, this.value)">
            <option value="applied" ${app.status === 'applied' ? 'selected' : ''}>Başvuruldu</option>
            <option value="interview" ${app.status === 'interview' ? 'selected' : ''}>Görüşmede</option>
            <option value="accepted" ${app.status === 'accepted' ? 'selected' : ''}>Kabul Edildi</option>
            <option value="rejected" ${app.status === 'rejected' ? 'selected' : ''}>Sonuçlandı</option>
          </select>
          <button class="action-btn del-btn" onclick="deleteApplication(${app.id})" title="Başvuruyu geri çek">
            Geri Çek
          </button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function openApplyJobModal(jobId, jobTitle, jobCompany) {
  document.getElementById('applyJobId').value = jobId;
  document.getElementById('applyJobTitle').textContent = jobTitle;
  document.getElementById('applyJobCompany').textContent = jobCompany;
  populateUserDropdown('applicantUserSelect');
  openModal('applyJobModal');
}

// Direct graduate self-application: applicant is derived from JWT on the server
async function applyDirectly(jobId, jobTitle) {
  if (!currentUser) {
    openModal('loginModal');
    return;
  }
  try {
    const res = await authFetch(`/api/jobs/${jobId}/applications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    const data = await res.json();
    if (res.status === 201) {
      showToast(`'${jobTitle}' ilanına başvurunuz alındı.`, 'success');
      logApiEvent('POST', `/api/jobs/${jobId}/applications`, '201 Created', `Self-applied (${currentUser.name})`);
      loadApplications();
      loadJobs();
    } else if (res.status === 409) {
      showToast('Bu ilana zaten başvurdunuz.', 'warning');
      logApiEvent('POST', `/api/jobs/${jobId}/applications`, '409 Conflict', data.detail || data.error);
    } else {
      showToast(data.error || data.detail || 'Başvuru yapılamadı.', 'error');
      logApiEvent('POST', `/api/jobs/${jobId}/applications`, `${res.status}`, data.error || data.detail);
    }
  } catch (err) {
    showToast('Sunucu hatası!', 'error');
  }
}

// Applications Route: POST /api/jobs/:id/applications (Enforces UNIQUE & 409 Conflict)
async function handleApplyToJob(e) {
  e.preventDefault();
  const jobId = document.getElementById('applyJobId').value;
  const userId = document.getElementById('applicantUserSelect').value;

  try {
    const res = await authFetch(`/api/jobs/${jobId}/applications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(userId ? { userId: parseInt(userId, 10) } : {})
    });
    const data = await res.json();

    if (res.status === 201) {
      showToast('Başvurunuz başarıyla iletildi.', 'success');
      logApiEvent('POST', `/api/jobs/${jobId}/applications`, '201 Created', `User #${userId} applied`);
      closeModal('applyJobModal');
      loadApplications();
      loadJobs();
    } else if (res.status === 409) {
      showToast('Bu mezun bu ilana daha önce başvurmuş.', 'warning');
      logApiEvent('POST', `/api/jobs/${jobId}/applications`, '409 Conflict', data.detail);
    } else {
      showToast(data.detail || 'Başvuru yapılamadı.', 'error');
      logApiEvent('POST', `/api/jobs/${jobId}/applications`, `${res.status}`, data.detail);
    }
  } catch (err) {
    showToast('Sunucu hatası!', 'error');
  }
}

// Two Lists: GET /api/jobs/:id/applicants (List of User objects)
async function openViewApplicantsModal(jobId, jobTitle) {
  document.getElementById('applicantsModalTitle').textContent = `İlana Başvuranlar: ${jobTitle}`;
  const modalBody = document.getElementById('applicantsModalBody');
  modalBody.innerHTML = '<p style="color: #94a3b8;">Yükleniyor...</p>';
  openModal('applicantsModal');

  try {
    const res = await authFetch(`/api/jobs/${jobId}/applicants`);
    const applicants = await res.json();

    if (res.ok) {
      logApiEvent('GET', `/api/jobs/${jobId}/applicants`, '200 OK', `${applicants.length} başvuran`);
      if (applicants.length === 0) {
        modalBody.innerHTML = '<p style="color: #94a3b8;">Henüz bu ilana başvuran bir mezun yok.</p>';
      } else {
        modalBody.innerHTML = applicants.map(u => `
          <div style="background: rgba(7, 21, 16, 0.45); border: 1px solid var(--border-subtle); border-radius: 10px; padding: 0.75rem 1rem; margin-bottom: 0.5rem; display: flex; justify-content: space-between; align-items: center;">
            <div style="display: flex; align-items: center; gap: 0.75rem;">
              <div class="user-avatar" style="width: 36px; height: 36px; font-size: 0.85rem;">${getInitials(u.name)}</div>
              <div>
                <strong style="color: var(--text-main); font-size: 0.95rem;">${escapeHtml(u.name)}</strong>
                <div style="font-size: 0.8rem; color: var(--text-muted);">${escapeHtml(u.email)} · <span style="color: #e5c98a;">${escapeHtml(u.department)}</span></div>
              </div>
            </div>
            <span class="id-badge">#${u.id}</span>
          </div>
        `).join('');
      }
    }
  } catch (err) {
    modalBody.innerHTML = '<p style="color: #ef4444;">Başvuranlar alınamadı.</p>';
  }
}

// Direct Application PATCH: update status
async function updateApplicationStatus(appId, newStatus) {
  try {
    const res = await authFetch(`/api/applications/${appId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: newStatus })
    });
    if (res.ok) {
      showToast(`Başvuru #${appId} durumu '${newStatus}' olarak güncellendi!`, 'success');
      logApiEvent('PATCH', `/api/applications/${appId}`, '200 OK', `Status: ${newStatus}`);
      loadApplications();
    } else {
      showToast('Durum güncellenemedi.', 'error');
    }
  } catch (err) {
    showToast('Hata oluştu.', 'error');
  }
}

// Direct Application DELETE: withdraw
async function deleteApplication(appId) {
  if (!confirm(`Başvuru #${appId} geri çekilsin mi?`)) return;

  try {
    const res = await authFetch(`/api/applications/${appId}`, { method: 'DELETE' });
    if (res.status === 204) {
      showToast('Başvurunuz geri çekildi.', 'info');
      logApiEvent('DELETE', `/api/applications/${appId}`, '204 No Content', `Başvuru silindi`);
      loadApplications();
    }
  } catch (err) {
    showToast('Hata oluştu.', 'error');
  }
}

// ----------------------------------------
// Modals Handling
// ----------------------------------------
function openModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) modal.classList.add('active');
}

function closeModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) modal.classList.remove('active');
}

function openAddModal() {
  document.getElementById('addUserForm').reset();
  openModal('addModal');
  document.getElementById('addUserName').focus();
}

function openEditModal(userId) {
  const user = allUsers.find(u => u.id === userId);
  if (!user) return;

  document.getElementById('editUserId').value = user.id;
  document.getElementById('displayEditId').value = `#${user.id}`;
  document.getElementById('editUserName').value = user.name;
  document.getElementById('editUserEmail').value = user.email;
  document.getElementById('editUserDepartment').value = user.department;

  document.querySelector('input[name="updateMethod"][value="PUT"]').checked = true;
  handleMethodToggle('PUT');
  openModal('editModal');
}

function handleMethodToggle(method) {
  const badge = document.getElementById('editMethodBadge');
  const title = document.getElementById('editModalTitle');
  if (method === 'PUT') {
    badge.className = 'badge tag-put';
    badge.textContent = 'Tam Güncelleme';
    title.textContent = 'Profil Bilgilerini Güncelle';
  } else {
    badge.className = 'badge tag-patch';
    badge.textContent = 'Kısmi Güncelleme';
    title.textContent = 'Seçili Alanları Güncelle';
  }
}

function openDeleteModal(userId, userName) {
  document.getElementById('deleteUserId').value = userId;
  document.getElementById('deleteUserName').textContent = userName;
  openModal('deleteModal');
}

// ----------------------------------------
// Live API Console & Toasts
// ----------------------------------------
function logApiEvent(method, path, statusText, msg = '') {
  const logContainer = document.getElementById('consoleLog');
  if (!logContainer) return;

  const entry = document.createElement('div');
  entry.className = 'log-entry';

  const timeStr = new Date().toTimeString().split(' ')[0];
  const methodClass = `method-${method.toLowerCase()}`;

  let statusClass = 'text-green';
  if (statusText.includes('ERR') || statusText.startsWith('4') || statusText.startsWith('5')) {
    statusClass = 'text-red';
  } else if (statusText.startsWith('3')) {
    statusClass = 'text-amber';
  }

  entry.innerHTML = `
    <span class="log-time">${timeStr}</span>
    <span class="log-method ${methodClass}">${method}</span>
    <span class="log-path">${escapeHtml(path)}</span>
    <span class="log-res ${statusClass}">${escapeHtml(statusText)}</span>
    <span class="log-msg">${escapeHtml(msg)}</span>
  `;

  logContainer.appendChild(entry);
  while (logContainer.children.length > 30) {
    logContainer.removeChild(logContainer.firstChild);
  }

  const badge = document.getElementById('consoleBadge');
  if (badge) badge.textContent = `${method} ${path} (${statusText})`;
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `<span>${escapeHtml(message)}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(100%)';
    toast.style.transition = 'all 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

// ----------------------------------------
// Utilities
// ----------------------------------------
function getInitials(name) {
  if (!name) return 'U';
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(p => p[0].toUpperCase())
    .join('');
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
