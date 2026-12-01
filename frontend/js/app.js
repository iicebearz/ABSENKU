// ponytail: minimal XSS escape — covers the 5 chars that matter in HTML context
function esc(s) { const d = document.createElement('div'); d.textContent = s ?? ''; return d.innerHTML; }

let currentUser = null;
let token = localStorage.getItem('absenku_token');
let currentPage = 'dashboard';
let session1 = { running: false, seconds: 0, timer: null };
let session2 = { running: false, seconds: 0, timer: null };
let currentReviewQuestId = null;

async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = 'Bearer ' + token;
  if (opts.headers) Object.assign(headers, opts.headers);

  const fetchOpts = { ...opts, headers };
  if (opts.body && typeof opts.body === 'object' && !(opts.body instanceof FormData)) {
    fetchOpts.body = JSON.stringify(opts.body);
  } else if (opts.body instanceof FormData) {
    delete headers['Content-Type'];
    fetchOpts.body = opts.body;
  }

  const res = await fetch('/api' + path, fetchOpts);
  if (res.status === 401) { doLogout(); throw new Error('Unauthorized'); }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Error');
  return data;
}

async function apiUpload(path, formData) {
  const headers = {};
  if (token) headers['Authorization'] = 'Bearer ' + token;
  const res = await fetch('/api' + path, { method: 'POST', headers, body: formData });
  if (res.status === 401) { doLogout(); throw new Error('Unauthorized'); }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Error');
  return data;
}

function canManage() {
  return currentUser && (currentUser.role === 'supervisor' || currentUser.is_admin);
}

function getUserRoleDisplay(user) {
  if (user.role === 'supervisor') return 'SUPERVISOR';
  if (user.is_admin) return (user.role === 'office' ? 'OFFICE' : 'HOST') + ' · ADMIN';
  return user.role.toUpperCase();
}

function adminBadge(user) {
  return (user.is_admin || user.is_admin === 1) ? '<span class="tag admin-badge">ADMIN</span>' : '';
}

function showLoginError(msg) {
  const el = document.getElementById('loginError');
  el.textContent = msg;
  el.style.display = 'block';
  setTimeout(() => el.style.display = 'none', 4000);
}

async function doLogin() {
  const u = document.getElementById('loginUser').value.trim();
  const p = document.getElementById('loginPass').value;
  if (!u || !p) { showLoginError('USERNAME DAN PASSWORD WAJIB DIISI'); return; }

  const btn = document.getElementById('loginBtn');
  btn.disabled = true;
  btn.innerHTML = '<span class="material-symbols-rounded">hourglass_empty</span> MEMPROSES...';

  try {
    const data = await api('/login', { method: 'POST', body: { username: u, password: p } });
    token = data.token;
    localStorage.setItem('absenku_token', token);
    currentUser = data.user;
    showApp();
  } catch (e) {
    showLoginError(e.message || 'LOGIN GAGAL — USERNAME ATAU PASSWORD SALAH');
    document.getElementById('loginPass').value = '';
    document.getElementById('loginPass').focus();
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<span class="material-symbols-rounded">login</span> [ MASUK ]';
  }
}

async function doRegister() {
  const name = document.getElementById('regName').value.trim();
  const username = document.getElementById('regUsername').value.trim();
  const password = document.getElementById('regPassword').value;
  const role = document.getElementById('regRole').value;

  if (!name || !username || !password) { showToast('SEMUA FIELD WAJIB DIISI'); return; }
  if (password.length < 6) { showToast('PASSWORD MINIMAL 6 KARAKTER'); return; }

  try {
    await api('/register', { method: 'POST', body: { name, username, password, role } });
    closeModal('modalRegister');
    showToast('PENDAFTARAN BERHASIL — MENUNGGU Persetujuan Supervisor');
    document.getElementById('regName').value = '';
    document.getElementById('regUsername').value = '';
    document.getElementById('regPassword').value = '';
  } catch (e) {
    showToast('GAGAL: ' + e.message);
  }
}

function showApp() {
  document.getElementById('loginPage').style.display = 'none';
  document.getElementById('app').style.display = 'block';
  document.getElementById('userName').innerHTML = currentUser.name + ' ' + adminBadge(currentUser);
  document.getElementById('userRole').textContent = getUserRoleDisplay(currentUser);
  document.getElementById('userAvatar').textContent = currentUser.name.charAt(0);

  const notifBtn = document.getElementById('notifBtn');
  if (notifBtn) notifBtn.style.display = (currentUser.role === 'host' && !currentUser.is_admin) ? 'none' : 'grid';

  buildNav();
  routeFirst();
}

function doLogout() {
  currentUser = null;
  token = null;
  localStorage.removeItem('absenku_token');
  document.getElementById('app').style.display = 'none';
  document.getElementById('loginPage').style.display = 'flex';
  document.getElementById('loginUser').value = '';
  document.getElementById('loginPass').value = '';
}

async function showProfile() {
  try {
    const data = await api('/profile');
    document.getElementById('profileAvatar').textContent = data.name.charAt(0);
    document.getElementById('profileName').textContent = data.name;
    document.getElementById('profileRole').textContent = getUserRoleDisplay(data);
    document.getElementById('profilePhone').value = data.phone || '';
    document.getElementById('profileEmail').value = data.email || '';
    document.getElementById('profileBiodata').value = data.biodata || '';
    openModal('modalProfile');
  } catch (e) {
    showToast('Gagal memuat profil: ' + e.message);
  }
}

async function saveProfile() {
  try {
    await api('/profile', {
      method: 'PUT',
      body: {
        phone: document.getElementById('profilePhone').value,
        email: document.getElementById('profileEmail').value,
        biodata: document.getElementById('profileBiodata').value
      }
    });
    closeModal('modalProfile');
    showToast('Profil berhasil disimpan');
  } catch (e) {
    showToast('Gagal: ' + e.message);
  }
}

async function viewUserProfile(userId) {
  try {
    const user = await api('/users/' + userId);
    document.getElementById('viewProfileAvatar').textContent = user.name.charAt(0);
    document.getElementById('viewProfileName').textContent = user.name;
    document.getElementById('viewProfileRole').textContent = getUserRoleDisplay(user);
    document.getElementById('viewProfileFullName').textContent = user.name;
    document.getElementById('viewProfileUsername').textContent = user.username;
    document.getElementById('viewProfileRoleText').textContent = getUserRoleDisplay(user);
    document.getElementById('viewProfilePhone').textContent = user.phone || '-';
    document.getElementById('viewProfileEmail').textContent = user.email || '-';
    document.getElementById('viewProfileBiodata').textContent = user.biodata || '-';
    openModal('modalUserProfile');
  } catch (e) {
    showToast('Gagal memuat profil: ' + e.message);
  }
}

async function checkAuth() {
  if (!token) return;
  try {
    const data = await api('/me');
    currentUser = data.user;
    showApp();
  } catch {
    localStorage.removeItem('absenku_token');
    token = null;
  }
}

function buildNav() {
  const c = document.getElementById('navContainer');
  const items = buildNavFromRegistry(currentUser.role, currentUser.is_admin);
  c.innerHTML = items.map(it => {
    if (it.title) return `<div class="nav-title">${it.title}</div>`;
    return `<div class="nav-item" data-page="${it.id}" onclick="goto('${it.id}')">
      <span class="material-symbols-rounded">${it.icon}</span>${it.label}</div>`;
  }).join('');
}

function routeFirst() {
  const items = buildNavFromRegistry(currentUser.role, currentUser.is_admin);
  const first = items.find(x => x.id);
  goto(first.id);
}

function goto(id) {
  currentPage = id;
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const target = document.getElementById('page-' + id);
  if (target) target.classList.add('active');
  document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.page === id));
  if (window.innerWidth < 900) document.getElementById('sidebar').classList.remove('open');
  renderPage(id);
}

function toggleSidebar() { document.getElementById('sidebar').classList.toggle('open'); }
function toggleDrawer() { document.getElementById('drawer').classList.toggle('open'); }
async function openModal(id) {
  document.getElementById(id).classList.add('open');
  if (id === 'modalAddQuest' || id === 'modalAddSchedule') {
    try {
      const users = await api('/users');
      if (id === 'modalAddQuest') {
        const sel = document.getElementById('questTarget');
        sel.innerHTML = users.filter(u => u.role === 'office').map(u => `<option value="${u.username}">${u.username} — ${u.name}</option>`).join('');
      }
      if (id === 'modalAddSchedule') {
        const sel = document.getElementById('scheduleHost');
        sel.innerHTML = users.filter(u => u.role === 'host').map(u => `<option value="${u.username}">${u.username} — ${u.name}</option>`).join('');
      }
    } catch {}
  }
}
function closeModal(id) { document.getElementById(id).classList.remove('open'); }
function showToast(msg) {
  const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(window.__tt); window.__tt = setTimeout(() => t.classList.remove('show'), 2500);
}

function renderPage(id) {
  const renderFn = getScreenRender(id);
  if (renderFn && typeof window[renderFn] === 'function') {
    window[renderFn]();
  }
  renderNotif();
}

// ── DASHBOARD ──

async function renderDashboard() {
  try {
    const data = await api('/dashboard');
    document.getElementById('liveTable').innerHTML = data.today_live.map(x => `
      <tr><td class="mono">${esc(x.username)} ${adminBadge(x)}</td><td>${esc(x.name)}</td><td>${esc(x.role)}</td>
      <td class="mono">${esc(x.check_in) || '-'}</td><td><span class="tag ${x.status}">${x.status}</span></td>
      <td><button class="btn btn-sm btn-blue" onclick="viewUserProfile(${x.user_id})" title="Lihat Profil"><span class="material-symbols-rounded" style="font-size:16px">person</span></button></td></tr>`
    ).join('') || '<tr><td colspan="6" class="small" style="text-align:center">Belum ada data hari ini</td></tr>';

    const stats = document.querySelectorAll('#page-dashboard .stat .value');
    if (stats[0]) stats[0].textContent = data.total_users;
    if (stats[1]) stats[1].textContent = data.present_today;
    if (stats[2]) stats[2].textContent = data.late_today;
    if (stats[3]) stats[3].textContent = data.pending_leave;

    let monthAtt = data.month_attendance;
    if (selectedMonth !== new Date().getMonth() + 1 || selectedYear !== new Date().getFullYear()) {
      try { monthAtt = await api(`/attendance?month=${selectedMonth}&year=${selectedYear}`); } catch {}
    }
    renderCalendar(monthAtt, selectedMonth, selectedYear);
    renderWeeklyBars(monthAtt, selectedMonth, selectedYear);

    if (data.month_stats && data.attendance_days > 0) {
      const hadirCount = (data.month_stats.find(s => s.status === 'hadir') || { count: 0 }).count;
      const telatCount = (data.month_stats.find(s => s.status === 'telat') || { count: 0 }).count;
      const totalHadir = hadirCount + telatCount;
      const persentase = data.total_users > 0 ? Math.round((totalHadir / (data.total_users * Math.min(data.attendance_days, 22))) * 100) : 0;
      document.getElementById('monthSummary').innerHTML = `
        <div class="row" style="gap:20px;margin-bottom:8px">
          <div><span class="small">HADIR:</span> <b class="mono">${hadirCount}</b></div>
          <div><span class="small">TELAT:</span> <b class="mono">${telatCount}</b></div>
          <div><span class="small">TOTAL HARI ABSENSI:</span> <b class="mono">${data.attendance_days}</b></div>
        </div>
        <div class="small mono">RATA-RATA KEHADIRAN: <b>${persentase}%</b></div>
      `;
    }
  } catch (e) {
    showToast('Gagal memuat dashboard: ' + e.message);
  }
}

function renderCalendar(attendance, m, y) {
  const cal = document.getElementById('calendar');
  const dows = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  let html = dows.map(d => `<div class="dow">${d}</div>`).join('');

  const year = y || new Date().getFullYear();
  const month = (m || new Date().getMonth() + 1) - 1;
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  for (let i = 0; i < firstDay; i++) html += `<div class="day other"></div>`;

  const byDate = {};
  (attendance || []).forEach(a => {
    if (!byDate[a.date]) byDate[a.date] = new Set();
    byDate[a.date].add(a.status);
  });

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const statuses = byDate[dateStr] || new Set();
    const dots = [];
    if (statuses.has('hadir')) dots.push('h');
    if (statuses.has('telat')) dots.push('t');
    if (statuses.has('izin')) dots.push('i');
    if (statuses.has('sakit')) dots.push('s');
    if (statuses.has('alpha')) dots.push('a');
    html += `<div class="day"><div class="num">${d}</div><div class="dot-row">${dots.map(x => `<span class="${x}"></span>`).join('')}</div></div>`;
  }
  cal.innerHTML = html;
}

function renderWeeklyBars(attendance, m, y) {
  const days = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum'];
  const now = new Date();
  const year = y || now.getFullYear();
  const month = (m || now.getMonth() + 1) - 1;
  const dayOfWeek = now.getDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(now);
  monday.setDate(now.getDate() + mondayOffset);

  const counts = days.map((_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const dateStr = d.toISOString().split('T')[0];
    return (attendance || []).filter(a => a.date === dateStr && (a.status === 'hadir' || a.status === 'telat')).length;
  });

  const max = Math.max(...counts, 1);
  document.getElementById('weeklyBars').innerHTML = counts.map(v => `<div class="bar" data-v="${v}" style="height:${(v / max) * 100}%"></div>`).join('');
  document.getElementById('weeklyX').innerHTML = days.map(d => `<span>${d}</span>`).join('');
}

// ── HOST LIVE ──

async function renderHostLive() {
  const actionsEl = document.getElementById('hostliveActions');
  actionsEl.innerHTML = canManage()
    ? `<button class="btn btn-pink" onclick="openModal('modalAddSchedule')"><span class="material-symbols-rounded">add</span> Tambah Jadwal</button>`
    : '';

  try {
    const schedules = await api('/schedules');
    const s1 = schedules.filter(j => j.session_number == 1);
    const s2 = schedules.filter(j => j.session_number == 2);

    const renderItem = (s) => `
      <div class="user-list-item">
        <div class="avatar">${esc(s.host_name.charAt(0))}</div>
        <div class="info"><b>${esc(s.host_name)}</b><small>${esc(s.username)} · ${esc(s.time_range)} · ${esc(s.date)}</small></div>
        <span class="tag ${s.status === 'active' ? 'hadir' : 'scheduled'}">${s.status === 'active' ? 'LIVE' : 'Dijadwalkan'}</span>
        ${canManage() ? `<button class="btn btn-ghost btn-sm" onclick="editSchedule(${s.id})"><span class="material-symbols-rounded" style="font-size:16px">edit</span></button>` : ''}
      </div>`;

    document.getElementById('sesi1List').innerHTML = s1.map(renderItem).join('') || '<div class="small">Belum ada jadwal</div>';
    document.getElementById('sesi2List').innerHTML = s2.map(renderItem).join('') || '<div class="small">Belum ada jadwal</div>';
  } catch (e) {
    showToast('Gagal memuat jadwal: ' + e.message);
  }
}

function editSchedule(id) {
  if (!canManage()) { showToast('Akses ditolak'); return; }
  openModal('modalAddSchedule');
}

async function addSchedule() {
  if (!canManage()) { closeModal('modalAddSchedule'); showToast('Akses ditolak'); return; }
  try {
    const users = await api('/users');
    const hostUsername = document.getElementById('scheduleHost').value;
    const host = users.find(u => u.username === hostUsername);
    if (!host) { showToast('Host tidak ditemukan'); return; }

    const sesi = document.getElementById('scheduleSesi').value;
    const tanggal = document.getElementById('scheduleDate').value;

    await api('/schedules', { method: 'POST', body: { host_id: host.id, session_number: parseInt(sesi), date: tanggal } });
    closeModal('modalAddSchedule');
    showToast('Jadwal berhasil dibuat');
    renderHostLive();
  } catch (e) {
    showToast('Gagal: ' + e.message);
  }
}

// ── ABSENSI ──

async function renderAbsensi() {
  try {
    const data = await api(`/attendance?month=${selectedMonth}&year=${selectedYear}`);
    document.getElementById('absensiTable').innerHTML = data.map(a => `
      <tr><td class="mono">${esc(a.date)}</td><td class="mono">${esc(a.username)} ${adminBadge(a)}</td><td>${esc(a.name)}</td>
      <td class="mono">${esc(a.check_in) || '-'}</td><td class="mono">${esc(a.check_out) || '-'}</td>
      <td class="mono">${esc(a.total_hours) || '-'}</td><td class="mono">${esc(a.overtime_hours) || '-'}</td>
      <td><span class="tag ${a.status}">${a.status === 'hadir' ? 'Hadir' : a.status === 'telat' ? 'Telat' : a.status === 'izin' ? 'Izin' : 'Sakit'}</span></td></tr>`
    ).join('') || '<tr><td colspan="8" class="small" style="text-align:center">Belum ada data</td></tr>';
  } catch (e) {
    showToast('Gagal memuat absensi: ' + e.message);
  }
}

// ── PENGAJUAN ──

async function renderPengajuan(filter = 'all') {
  document.querySelectorAll('#pengajuanTabs button').forEach(b => b.classList.toggle('active', b.dataset.filter === filter));
  try {
    let data = await api('/leave');
    if (filter !== 'all') data = data.filter(p => p.status === filter);

    document.getElementById('pengajuanList').innerHTML = data.map(p => `
      <div class="card" style="margin-bottom:12px">
        <div class="row" style="justify-content:space-between;align-items:flex-start">
          <div>
            <h3 style="margin:0"><span class="material-symbols-rounded">badge</span> ${esc(p.type)}</h3>
            <div class="small" style="margin-top:4px">${esc(p.name)} · <span class="mono">${esc(p.username)}</span></div>
            <div class="mono small" style="margin-top:4px">${esc(p.start_date)} → ${esc(p.end_date)}</div>
            <div style="margin-top:8px;font-size:14px">"${esc(p.reason || '-')}"</div>
          </div>
          <div class="row">
            <span class="tag ${p.status}">${p.status}</span>
            ${p.status === 'pending' ? `
              <button class="btn btn-green btn-sm" onclick="setLeaveStatus(${p.id},'approved')"><span class="material-symbols-rounded" style="font-size:16px">check</span> Setujui</button>
              <button class="btn btn-red btn-sm" onclick="setLeaveStatus(${p.id},'rejected')"><span class="material-symbols-rounded" style="font-size:16px">close</span> Tolak</button>
            ` : `
              <button class="btn btn-ghost btn-sm" onclick="setLeaveStatus(${p.id},'pending')"><span class="material-symbols-rounded" style="font-size:16px">edit</span> Ubah</button>
            `}
          </div>
        </div>
      </div>`).join('') || '<div class="card small">Tidak ada pengajuan.</div>';
  } catch (e) {
    showToast('Gagal memuat pengajuan: ' + e.message);
  }
}

async function setLeaveStatus(id, st) {
  try {
    await api('/leave/' + id, { method: 'PATCH', body: { status: st } });
    showToast('Status diubah: ' + st);
    const active = document.querySelector('#pengajuanTabs button.active').dataset.filter;
    renderPengajuan(active);
  } catch (e) {
    showToast('Gagal: ' + e.message);
  }
}

document.addEventListener('click', e => {
  if (e.target.closest('#pengajuanTabs button')) renderPengajuan(e.target.dataset.filter);
});

// ── QUESTS ──

async function renderSupervisorQuest(filter = 'all') {
  const actionsEl = document.getElementById('questActions');
  actionsEl.innerHTML = canManage()
    ? `<button class="btn btn-pink" onclick="openModal('modalAddQuest')"><span class="material-symbols-rounded">add_task</span> Buat Quest Baru</button>`
    : '';

  document.querySelectorAll('#questFilterTabs button').forEach(b => b.classList.toggle('active', b.dataset.filter === filter));

  try {
    let data = await api('/quests');
    if (filter !== 'all') data = data.filter(q => q.status === filter);

    document.getElementById('supervisorQuestList').innerHTML = data.map(q => `
      <div class="quest-item">
        <div class="row" style="justify-content:space-between;align-items:flex-start">
          <div style="flex:1">
            <h4>${esc(q.title)}</h4>
            <div class="quest-meta">Ditugaskan ke: <b>${esc(q.assigned_name)}</b> · Deadline: ${esc(q.deadline || '-')}</div>
            <div class="row">
              <span class="tag ${q.status === 'done' ? 'done' : q.status === 'progress' ? 'progress' : 'wait'}">${q.status === 'done' ? 'DONE' : q.status === 'progress' ? 'Menunggu' : 'Belum Selesai'}</span>
              ${q.photo_count ? `<span class="small"><span class="material-symbols-rounded" style="font-size:14px">photo</span> ${q.photo_count} foto terupload</span>` : '<span class="small" style="color:var(--red)">Belum ada foto</span>'}
            </div>
            ${q.feedback ? `<div class="small" style="margin-top:8px;padding:8px;background:#f0ebdf;border:1px solid var(--ink)"><b>Feedback:</b> ${esc(q.feedback)}</div>` : ''}
          </div>
          ${canManage() ? `<button class="btn btn-blue btn-sm" onclick="openReviewQuest(${q.id})"><span class="material-symbols-rounded" style="font-size:16px">visibility</span> Review</button>` : ''}
        </div>
      </div>`).join('') || '<div class="card small">Tidak ada quest dengan filter ini.</div>';
  } catch (e) {
    showToast('Gagal memuat quest: ' + e.message);
  }
}

document.addEventListener('click', e => {
  if (e.target.closest('#questFilterTabs button')) renderSupervisorQuest(e.target.dataset.filter);
});

async function openReviewQuest(id) {
  if (!canManage()) { showToast('Akses ditolak'); return; }
  currentReviewQuestId = id;
  try {
    const quests = await api('/quests');
    const q = quests.find(x => x.id === id);
    if (!q) return;

    let photosHtml = q.photo_count > 0
      ? `<div class="photo-grid">${Array(q.photo_count).fill(0).map(() => `<div class="ph"><span class="material-symbols-rounded">image</span></div>`).join('')}</div>`
      : `<div class="small" style="padding:20px;text-align:center;background:#eee;border:2px dashed var(--ink)">Belum ada foto yang diupload karyawan.</div>`;

    document.getElementById('reviewQuestContent').innerHTML = `
      <h4 style="margin-bottom:4px">${esc(q.title)}</h4>
      <div class="quest-meta">Ditugaskan ke: <b>${esc(q.assigned_name)}</b> · Deadline: ${esc(q.deadline || '-')}</div>
      <div class="sep"></div>
      <div class="small" style="margin-bottom:8px"><b>Bukti Foto Pekerjaan:</b></div>
      ${photosHtml}`;

    document.getElementById('reviewQuestStatus').value = q.status;
    document.getElementById('reviewQuestFeedback').value = q.feedback || '';
    openModal('modalReviewQuest');
  } catch (e) {
    showToast('Gagal: ' + e.message);
  }
}

async function saveQuestReview() {
  if (!canManage()) { closeModal('modalReviewQuest'); showToast('Akses ditolak'); return; }
  try {
    await api('/quests/' + currentReviewQuestId, {
      method: 'PUT',
      body: {
        status: document.getElementById('reviewQuestStatus').value,
        feedback: document.getElementById('reviewQuestFeedback').value
      }
    });
    closeModal('modalReviewQuest');
    showToast('Status quest dan feedback berhasil disimpan');
    renderSupervisorQuest(document.querySelector('#questFilterTabs button.active').dataset.filter);
  } catch (e) {
    showToast('Gagal: ' + e.message);
  }
}

async function addQuest() {
  if (!canManage()) { closeModal('modalAddQuest'); showToast('Akses ditolak'); return; }
  try {
    const judul = document.getElementById('questJudul').value;
    const desk = document.getElementById('questDesk').value;
    const targetUsername = document.getElementById('questTarget').value;
    const deadline = document.querySelector('#modalAddQuest input[type="date"]').value;

    const users = await api('/users');
    const target = users.find(u => u.username === targetUsername);
    if (!target) { showToast('User tidak ditemukan'); return; }

    await api('/quests', {
      method: 'POST',
      body: { title: judul || 'Quest Baru', description: desk, assigned_to: target.id, deadline }
    });

    closeModal('modalAddQuest');
    showToast('Quest berhasil dibuat');
    renderSupervisorQuest('all');
  } catch (e) {
    showToast('Gagal: ' + e.message);
  }
}

// ── TELAT ──

async function renderTelat() {
  try {
    const data = await api('/telat');
    document.getElementById('telatTable').innerHTML = data.map((t, i) => `
      <tr><td>${i + 1}</td><td class="mono">${esc(t.username)}</td><td>${esc(t.name)}</td>
      <td class="mono">${esc(t.check_in)}</td><td class="mono">${t.late_minutes} menit</td>
      <td><span class="tag telat">TELAT</span></td>
      <td><button class="btn btn-pink btn-sm" onclick="sendWarning(${t.user_id}, ${t.late_minutes})"><span class="material-symbols-rounded" style="font-size:14px">send</span> PERINGATAN</button></td></tr>`
    ).join('') || '<tr><td colspan="7" class="small" style="text-align:center">Tidak ada karyawan terlambat hari ini</td></tr>';
  } catch (e) {
    showToast('Gagal memuat data: ' + e.message);
  }
}

async function sendWarning(userId, lateMin) {
  try {
    await api('/notifications/custom', {
      method: 'POST',
      body: {
        userId,
        title: 'PERINGATAN KETERLAMBATAN',
        message: `Anda terlambat ${lateMin} menit hari ini. Harap lebih tepat waktu.`
      }
    });
    showToast('Peringatan terkirim');
  } catch (e) {
    showToast('Gagal mengirim: ' + e.message);
  }
}

// ── WORK HOURS ──

async function renderWorkHours() {
  try {
    const data = await api('/work-hours');
    document.getElementById('whCheckIn').value = data.check_in;
    document.getElementById('whCheckOut').value = data.check_out;
    document.getElementById('whTolerance').value = data.late_tolerance;
    document.getElementById('whCurrentInfo').innerHTML = `JAM KERJA SAAT INI: ${data.check_in} — ${data.check_out} // TOLERANSI: ${data.late_tolerance} MENIT`;
  } catch (e) {
    showToast('Gagal memuat jam kerja: ' + e.message);
  }
}

async function saveWorkHours() {
  try {
    const checkIn = document.getElementById('whCheckIn').value;
    const checkOut = document.getElementById('whCheckOut').value;
    const tolerance = parseInt(document.getElementById('whTolerance').value) || 5;

    if (!checkIn || !checkOut) { showToast('Jam masuk dan selesai wajib diisi'); return; }

    await api('/work-hours', { method: 'PUT', body: { check_in: checkIn, check_out: checkOut, late_tolerance: tolerance } });
    showToast('Jam kerja berhasil disimpan');
    renderWorkHours();
  } catch (e) {
    showToast('Gagal: ' + e.message);
  }
}

// ── OFFICE LOCATION ──

let officeMap = null, officeMarker = null, officeCircle = null;

function updateOfficeCircle() {
  if (!officeCircle || !officeMarker) return;
  const radius = parseInt(document.getElementById('officeLocRadius').value) || 100;
  officeCircle.setRadius(radius);
  officeCircle.setLatLng(officeMarker.getLatLng());
}

function syncOfficeMapFromInputs() {
  if (!officeMap) return;
  const lat = parseFloat(document.getElementById('officeLocLat').value);
  const lng = parseFloat(document.getElementById('officeLocLng').value);
  if (isNaN(lat) || isNaN(lng)) return;
  officeMarker.setLatLng([lat, lng]);
  officeCircle.setLatLng([lat, lng]);
  officeMap.setView([lat, lng]);
}

function initOfficeMap(lat, lng) {
  if (!window.L || officeMap) return;
  officeMap = L.map('officeMap').setView([lat, lng], 16);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    subdomains: 'abcd', maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin'
  }).addTo(officeMap);
  officeMarker = L.marker([lat, lng], { draggable: true }).addTo(officeMap);
  officeCircle = L.circle([lat, lng], {
    radius: parseInt(document.getElementById('officeLocRadius').value) || 100
  }).addTo(officeMap);
  officeMap.on('click', e => {
    officeMarker.setLatLng(e.latlng);
    officeCircle.setLatLng(e.latlng);
    document.getElementById('officeLocLat').value = e.latlng.lat.toFixed(6);
    document.getElementById('officeLocLng').value = e.latlng.lng.toFixed(6);
  });
  officeMarker.on('dragend', () => {
    const p = officeMarker.getLatLng();
    officeCircle.setLatLng(p);
    document.getElementById('officeLocLat').value = p.lat.toFixed(6);
    document.getElementById('officeLocLng').value = p.lng.toFixed(6);
  });
}

async function renderOfficeLocation() {
  try {
    const data = await api('/office-location');
    document.getElementById('officeLocName').value = data.name || 'Kantor Pusat';
    const lat = parseFloat(data.latitude) || -6.2088;
    const lng = parseFloat(data.longitude) || 106.8456;
    document.getElementById('officeLocLat').value = lat.toFixed(6);
    document.getElementById('officeLocLng').value = lng.toFixed(6);
    document.getElementById('officeLocRadius').value = data.radius_meters || 100;
    initOfficeMap(lat, lng);
    syncOfficeMapFromInputs();
    setTimeout(() => officeMap?.invalidateSize(), 0);
  } catch (e) {
    showToast('Gagal memuat lokasi: ' + e.message);
  }
}

async function saveOfficeLocation() {
  try {
    const name = document.getElementById('officeLocName').value;
    const lat = parseFloat(document.getElementById('officeLocLat').value);
    const lng = parseFloat(document.getElementById('officeLocLng').value);
    const radius = parseInt(document.getElementById('officeLocRadius').value) || 100;

    if (isNaN(lat) || isNaN(lng)) { showToast('Latitude dan longitude wajib diisi'); return; }

    await api('/office-location', { method: 'PUT', body: { name, latitude: lat, longitude: lng, radius_meters: radius } });
    showToast('Lokasi kantor berhasil disimpan');
    renderOfficeLocation();
  } catch (e) {
    showToast('Gagal: ' + e.message);
  }
}

// ── USERS ──

let allUsers = [];
let bulkSelected = new Set();

async function renderUsers() {
  if (currentUser.role !== 'supervisor') {
    document.getElementById('userList').innerHTML = '<div class="card small">Akses ditolak. Hanya Supervisor.</div>';
    return;
  }
  try {
    allUsers = await api('/users');
    filterUsers();
  } catch (e) {
    showToast('Gagal memuat users: ' + e.message);
  }
}

function filterUsers() {
  const q = (document.getElementById('userSearch')?.value || '').toLowerCase();
  const filtered = allUsers.filter(u => u.username !== currentUser.username && (u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q)));

  const bulkBar = bulkSelected.size > 0
    ? `<div class="small mono" style="padding:8px 12px;background:var(--blue);color:#fff;border:3px solid var(--ink);margin-bottom:12px;display:flex;align-items:center;gap:12px">
        <span>${bulkSelected.size} USER DIPILIH</span>
        <button class="btn btn-green btn-sm" onclick="bulkSetActive(1)"><span class="material-symbols-rounded" style="font-size:14px">check</span> AKTIFKAN</button>
        <button class="btn btn-red btn-sm" onclick="bulkSetActive(0)"><span class="material-symbols-rounded" style="font-size:14px">block</span> NONAKTIFKAN</button>
        <button class="btn btn-ghost btn-sm" onclick="bulkSelected.clear();filterUsers()">BATAL</button>
      </div>`
    : '';

  document.getElementById('userList').innerHTML = bulkBar + filtered.map(u => `
    <div class="user-list-item">
      <label class="switch" style="margin-right:8px"><input type="checkbox" ${bulkSelected.has(u.id) ? 'checked' : ''} onchange="toggleBulkSelect(${u.id})"><span class="sl"></span></label>
      <div class="avatar">${esc(u.name.charAt(0))}</div>
      <div class="info">
        <b>${esc(u.name)} ${adminBadge(u)}</b>
        <small>${esc(u.username)} · ${u.role.toUpperCase()}${u.is_admin ? ' · AKSES ADMIN' : ''}</small>
      </div>
      <div class="actions">
        <span class="tag ${u.active ? 'hadir' : 'alpha'}">${u.active ? 'Aktif' : 'Nonaktif'}</span>
        <button class="btn btn-purple btn-sm" onclick="openResetPassword(${u.id})" title="Reset Password">
          <span class="material-symbols-rounded" style="font-size:14px">lock_reset</span>
        </button>
        <button class="btn ${u.is_admin ? 'btn-red' : 'btn-blue'} btn-sm" onclick="toggleAdmin(${u.id})">
          <span class="material-symbols-rounded" style="font-size:14px">${u.is_admin ? 'shield_person' : 'verified_user'}</span>
          ${u.is_admin ? 'Cabut Admin' : 'Jadikan Admin'}
        </button>
        <button class="btn btn-red btn-sm" onclick="deleteUser(${u.id})" title="Hapus"><span class="material-symbols-rounded" style="font-size:14px">delete</span></button>
        <label class="switch"><input type="checkbox" ${u.active ? 'checked' : ''} onchange="toggleUser(${u.id})"><span class="sl"></span></label>
      </div>
    </div>`).join('') || '<div class="small">Tidak ada user ditemukan.</div>';
}

function toggleBulkSelect(id) {
  if (bulkSelected.has(id)) bulkSelected.delete(id);
  else bulkSelected.add(id);
  filterUsers();
}

async function bulkSetActive(active) {
  if (bulkSelected.size === 0) return;
  if (!confirm(`${active ? 'Aktifkan' : 'Nonaktifkan'} ${bulkSelected.size} user?`)) return;
  try {
    for (const id of bulkSelected) {
      const u = allUsers.find(x => x.id === id);
      if (u && u.active !== active) await api('/users/' + id + '/active', { method: 'PATCH' });
    }
    bulkSelected.clear();
    showToast('Status user diperbarui');
    renderUsers();
  } catch (e) { showToast('Gagal: ' + e.message); }
}

let resetPassUserId = null;
function openResetPassword(id) {
  resetPassUserId = id;
  document.getElementById('resetPassUser').textContent = allUsers.find(x => x.id === id)?.username || '';
  document.getElementById('resetPassNew').value = '';
  openModal('modalResetPass');
}

async function doResetPassword() {
  if (!resetPassUserId) return;
  const newPass = document.getElementById('resetPassNew').value;
  if (!newPass || newPass.length < 6) { showToast('PASSWORD MINIMAL 6 KARAKTER'); return; }
  try {
    await api('/users/' + resetPassUserId + '/password', { method: 'PATCH', body: { new_password: newPass } });
    closeModal('modalResetPass');
    showToast('PASSWORD BERHASIL DIUBAH');
  } catch (e) {
    showToast('GAGAL: ' + e.message);
  }
}

async function toggleAdmin(id) {
  if (currentUser.role !== 'supervisor') { showToast('Hanya Supervisor'); return; }
  try {
    await api('/users/' + id + '/admin', { method: 'PATCH' });
    showToast('Status admin diubah');
    renderUsers();
  } catch (e) {
    showToast('Gagal: ' + e.message);
  }
}

async function toggleUser(id) {
  if (currentUser.role !== 'supervisor') { showToast('Akses ditolak'); return; }
  try {
    await api('/users/' + id + '/active', { method: 'PATCH' });
    showToast('Status user diubah');
    renderUsers();
  } catch (e) {
    showToast('Gagal: ' + e.message);
  }
}

async function deleteUser(id) {
  if (currentUser.role !== 'supervisor') { showToast('Akses ditolak'); return; }
  const username = allUsers.find(x => x.id === id)?.username || '';
  if (!confirm('Hapus user "' + username + '"?')) return;
  try {
    await api('/users/' + id, { method: 'DELETE' });
    showToast('User dihapus');
    renderUsers();
  } catch (e) {
    showToast('Gagal: ' + e.message);
  }
}

async function addUser() {
  if (currentUser.role !== 'supervisor') { showToast('Hanya Supervisor'); return; }
  try {
    const name = document.getElementById('addUserName').value.trim();
    const username = document.getElementById('addUserUsername').value.trim();
    const password = document.getElementById('addUserPassword').value;
    const role = document.getElementById('addUserRole').value;

    if (!name || !username || !password) { showToast('Semua field wajib diisi'); return; }

    await api('/users', { method: 'POST', body: { name, username, password, role } });
    closeModal('modalAddUser');
    showToast('User berhasil ditambahkan');
    document.getElementById('addUserName').value = '';
    document.getElementById('addUserUsername').value = '';
    document.getElementById('addUserPassword').value = '';
    renderUsers();
  } catch (e) {
    showToast('Gagal: ' + e.message);
  }
}

// ── AUDIT LOG ──

async function renderAuditLog() {
  try {
    const data = await api('/audit-log');
    document.getElementById('auditLogTable').innerHTML = data.map(l => `
      <tr><td class="mono">${esc(l.created_at)}</td><td>${esc(l.actor)}</td>
      <td><span class="tag pending">${esc(l.action)}</span></td>
      <td>${esc(l.target || '-')}</td><td class="small">${esc(l.detail || '-')}</td></tr>`
    ).join('') || '<tr><td colspan="5" class="small" style="text-align:center">Belum ada log</td></tr>';
  } catch (e) {
    showToast('Gagal memuat audit log: ' + e.message);
  }
}

// ── OFFICE CHECK-IN ──

async function renderOfficeCheckin() {
  if (currentUser) {
    document.getElementById('myNameDisplay').innerHTML = currentUser.name + ' ' + adminBadge(currentUser);
    document.getElementById('myUserDisplay').textContent = currentUser.username;
  }
  try {
    const [allAtt, wh] = await Promise.all([api('/attendance/my'), api('/work-hours')]);
    const filtered = allAtt.filter(h => {
      const d = new Date(h.date);
      return d.getMonth() + 1 === selectedMonth && d.getFullYear() === selectedYear;
    });
    document.getElementById('officeWhInfo').textContent = `JAM KERJA ${wh.check_in} – ${wh.check_out} // TOLERANSI: ${wh.late_tolerance} MENIT`;
    document.getElementById('myHistory').innerHTML = filtered.map(h => `
      <tr><td>${h.date}</td><td class="mono">${h.check_in || '-'}</td><td class="mono">${h.check_out || '-'}</td>
      <td class="mono">${h.total_hours || '-'}</td><td class="mono">${h.overtime_hours || '-'}</td>
      <td><span class="tag ${h.status}">${h.status === 'hadir' ? 'Hadir' : 'Telat'}</span></td></tr>`
    ).join('') || '<tr><td colspan="6" class="small" style="text-align:center">Belum ada riwayat</td></tr>';

    const today = allAtt.find(h => h.date === new Date().toISOString().split('T')[0]);
    if (today) {
      if (today.check_in) {
        document.getElementById('myCheckin').textContent = today.check_in;
        document.getElementById('checkinStatus').textContent = 'HADIR';
        document.getElementById('checkinStatus').className = 'tag hadir';
      }
      if (today.check_out) {
        document.getElementById('myCheckout').textContent = today.check_out;
        document.getElementById('checkinStatus').textContent = 'PULANG';
        document.getElementById('checkinStatus').className = 'tag orange';
        document.getElementById('myTotal').textContent = today.total_hours || '-';
        document.getElementById('myOvertime').textContent = today.overtime_hours || '0';
      }
    }
  } catch (e) {
    showToast('Gagal memuat data: ' + e.message);
  }
  updateClock();
}

async function doCheckin(type) {
  try {
    if (type === 'in') {
      const data = await api('/attendance/checkin', { method: 'POST', body: {} });
      document.getElementById('myCheckin').textContent = data.check_in;
      document.getElementById('checkinStatus').textContent = data.status.toUpperCase();
      document.getElementById('checkinStatus').className = 'tag ' + data.status;
      showToast('Check-in berhasil · ' + data.check_in);
    } else {
      const data = await api('/attendance/checkout', { method: 'POST', body: {} });
      document.getElementById('myCheckout').textContent = data.check_out;
      document.getElementById('checkinStatus').textContent = 'PULANG';
      document.getElementById('checkinStatus').className = 'tag orange';
      document.getElementById('myTotal').textContent = data.total_hours;
      document.getElementById('myOvertime').textContent = data.overtime_hours;
      if (data.overtime_hours !== '0') {
        document.getElementById('overtimeTag').style.display = 'inline-block';
        document.getElementById('overtimeTag').textContent = 'LEMBUR +' + data.overtime_hours;
      }
      showToast('Check-out berhasil · ' + data.check_out);
    }
  } catch (e) {
    showToast(e.message);
  }
}

// ── MY IZIN ──

async function renderMyIzin() {
  try {
    const data = await api('/leave');
    document.getElementById('myIzinList').innerHTML = data.map(i => `
      <div class="card" style="margin-bottom:12px">
        <div class="row" style="justify-content:space-between">
          <div>
            <h3 style="margin:0"><span class="material-symbols-rounded">event_available</span> ${esc(i.type)}</h3>
            <div class="mono small" style="margin-top:4px">${esc(i.start_date)} → ${esc(i.end_date)}</div>
            <div style="margin-top:6px;font-size:14px">"${esc(i.reason || '-')}"</div>
          </div>
          <span class="tag ${i.status}">${i.status === 'approved' ? 'Disetujui' : i.status === 'rejected' ? 'Ditolak' : 'Pending'}</span>
        </div>
      </div>`).join('') || '<div class="card small">Belum ada pengajuan.</div>';
  } catch (e) {
    showToast('Gagal memuat data: ' + e.message);
  }
}

async function submitIzin() {
  try {
    const jenis = document.getElementById('izinJenis').value;
    const dari = document.querySelector('#modalIzin input[type="date"]:nth-of-type(1)');
    const sampai = document.querySelector('#modalIzin input[type="date"]:nth-of-type(2)');
    const alasan = document.getElementById('izinAlasan').value;

    const inputs = document.querySelectorAll('#modalIzin input[type="date"]');
    const startDate = inputs[0] ? inputs[0].value : new Date().toISOString().split('T')[0];
    const endDate = inputs[1] ? inputs[1].value : startDate;

    await api('/leave', { method: 'POST', body: { type: jenis, start_date: startDate, end_date: endDate, reason: alasan } });
    closeModal('modalIzin');
    showToast('Pengajuan ' + jenis + ' terkirim');
    renderMyIzin();
  } catch (e) {
    showToast('Gagal: ' + e.message);
  }
}

// ── MY QUEST ──

async function renderMyQuest() {
  try {
    const data = await api('/quests');
    document.getElementById('myQuestList').innerHTML = data.map(q => `
      <div class="quest-item">
        <div class="row" style="justify-content:space-between;align-items:flex-start">
          <div style="flex:1">
            <h4>${esc(q.title)}</h4>
            <div class="quest-meta">Deadline: ${esc(q.deadline || '-')}</div>
            <div class="row">
              <span class="tag ${q.status === 'done' ? 'done' : q.status === 'progress' ? 'progress' : 'wait'}">${q.status === 'done' ? 'DONE' : q.status === 'progress' ? 'Menunggu' : 'Belum Selesai'}</span>
              ${q.photo_count ? `<span class="small"><span class="material-symbols-rounded" style="font-size:14px">photo</span> ${q.photo_count} foto</span>` : ''}
            </div>
            ${q.feedback ? `<div class="small" style="margin-top:8px;padding:8px;background:#f0ebdf;border:1px solid var(--ink)"><b>Feedback:</b> ${esc(q.feedback)}</div>` : ''}
          </div>
          <button class="btn btn-pink btn-sm" onclick="openUploadPhoto(${q.id})"><span class="material-symbols-rounded" style="font-size:16px">upload</span> Upload Foto</button>
        </div>
        ${q.photo_count ? `<div class="photo-grid">${Array(q.photo_count).fill(0).map(() => `<div class="ph"><span class="material-symbols-rounded">image</span></div>`).join('')}</div>` : ''}
      </div>`).join('') || '<div class="card small">Belum ada quest yang ditugaskan untuk Anda.</div>';
  } catch (e) {
    showToast('Gagal memuat quest: ' + e.message);
  }
}

let uploadQuestId = null;
function openUploadPhoto(id) {
  uploadQuestId = id;
  openModal('modalUploadPhoto');
}

async function submitUploadPhoto() {
  if (!uploadQuestId) return;
  try {
    const fileInput = document.querySelector('#modalUploadPhoto input[type="file"]');
    if (!fileInput.files.length) { showToast('Pilih foto terlebih dahulu'); return; }

    const fd = new FormData();
    fd.append('photo', fileInput.files[0]);
    await apiUpload('/quests/' + uploadQuestId + '/upload', fd);

    closeModal('modalUploadPhoto');
    showToast('Foto berhasil diupload');
    renderMyQuest();
  } catch (e) {
    showToast('Gagal: ' + e.message);
  }
}

// ── HOST CHECK-IN ──

async function renderHostCheckin() {
  try {
    const schedules = await api('/schedules');
    const mySchedules = schedules.filter(j => j.username === currentUser.username);
    const scheduleContainer = document.getElementById('hostMySchedule');

    if (mySchedules.length > 0) {
      scheduleContainer.innerHTML = mySchedules.map(s => `
        <div class="user-list-item">
          <div class="avatar" style="background:var(--purple);color:#fff">${esc(s.session_number)}</div>
          <div class="info"><b>Sesi ${esc(s.session_number)}</b><small>${esc(s.date)} · ${esc(s.time_range)}</small></div>
          <span class="tag ${s.status === 'active' ? 'hadir' : 'scheduled'}">${s.status === 'active' ? 'Aktif' : 'Dijadwalkan'}</span>
        </div>`).join('');
    } else {
      scheduleContainer.innerHTML = '<div class="small">Belum ada jadwal live yang ditetapkan untuk Anda.</div>';
    }

    const logs = await api('/session-logs');
    document.getElementById('hostHistory').innerHTML = logs.map(h => `
      <tr><td>${h.timestamp.split('T')[0] || h.timestamp.split(' ')[0]}</td><td class="mono">${(h.timestamp.split('T')[1] || h.timestamp.split(' ')[1] || '').substring(0, 5)}</td>
      <td>${h.action}</td><td class="mono">-</td></tr>`
    ).join('') || '<tr><td colspan="4" class="small" style="text-align:center">Belum ada riwayat</td></tr>';
  } catch (e) {
    showToast('Gagal memuat data: ' + e.message);
  }
  updateClock();
}

async function hostAction(type) {
  const actionMap = { in: 'checkin', break: 'break', out: 'checkout' };
  try {
    await api('/session-log', { method: 'POST', body: { session_number: 1, action: actionMap[type] } });
    const el = document.getElementById('hostStatus');
    if (type === 'in') { el.textContent = 'LIVE AKTIF'; el.className = 'tag hadir'; showToast('Check-in sesi live'); }
    if (type === 'break') { el.textContent = 'ISTIRAHAT'; el.className = 'tag pending'; showToast('Mode istirahat'); }
    if (type === 'out') { el.textContent = 'SELESAI'; el.className = 'tag orange'; showToast('Check-out'); }
    renderHostCheckin();
  } catch (e) {
    showToast('Gagal: ' + e.message);
  }
}

// ── SESSIONS (SUPERVISOR) ──

function startSession(n) {
  const s = n === 1 ? session1 : session2;
  if (s.running) return;
  s.running = true;
  s.timer = setInterval(() => { s.seconds++; updateSessionUI(n); }, 1000);
  showToast('Sesi ' + n + ' dimulai');
}

function stopSession(n) {
  const s = n === 1 ? session1 : session2;
  if (!s.running) return;
  clearInterval(s.timer); s.running = false;
  showToast('Sesi ' + n + ' dihentikan');
}

function updateSessionUI(n) {
  const s = n === 1 ? session1 : session2;
  const total = 3 * 3600;
  const sec = s.seconds;
  const h = String(Math.floor(sec / 3600)).padStart(2, '0');
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
  const ss = String(sec % 60).padStart(2, '0');
  document.getElementById('sesi' + n + 'Time').textContent = `${h}:${m}:${ss} / 03:00:00`;
  document.getElementById('sesi' + n + 'Progress').style.width = Math.min((sec / total) * 100, 100) + '%';
}

// ── CLOCK ──

function togglePassword(id, btn) {
  const el = document.getElementById(id);
  const isPass = el.type === 'password';
  el.type = isPass ? 'text' : 'password';
  btn.innerHTML = `<span class="material-symbols-rounded">${isPass ? 'visibility' : 'visibility_off'}</span>`;
}

function updateClock() {
  const n = new Date();
  const t = `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}:${String(n.getSeconds()).padStart(2, '0')}`;
  const hari = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'][n.getDay()];
  const d = `${hari}, ${n.getDate()}/${n.getMonth() + 1}/${n.getFullYear()}`;
  ['liveClock', 'liveClockHost', 'loginClock'].forEach(id => { const el = document.getElementById(id); if (el) el.textContent = t; });
  ['liveDate', 'liveDateHost', 'loginDate'].forEach(id => { const el = document.getElementById(id); if (el) el.textContent = d; });
}
setInterval(updateClock, 1000);

// ── NOTIFICATIONS ──

async function clearNotif() {
  if (!confirm('Hapus semua notifikasi?')) return;
  try {
    await api('/notifications', { method: 'DELETE' });
    renderNotif();
  } catch (e) { showToast('Gagal: ' + e.message); }
}

async function renderNotif() {
  if (!currentUser) return;
  try {
    const data = await api('/notifications');
    const notifListEl = document.getElementById('notifList');

    if (data.length === 0) {
      notifListEl.innerHTML = '<div class="small" style="text-align:center;padding:20px;">Tidak ada notifikasi untuk Anda.</div>';
    } else {
      notifListEl.innerHTML = data.map(n => `
        <div class="notif ${n.unread ? 'unread' : ''}">
          <div class="dot"></div>
          <div class="txt"><b>${esc(n.title)}</b>${esc(n.message || '')}<div class="time">${esc(n.created_at)}</div></div>
        </div>`).join('');
    }

    const unreadCount = data.filter(n => n.unread).length;
    const badge = document.getElementById('notifBadge');
    badge.textContent = unreadCount;
    badge.style.display = unreadCount > 0 ? 'grid' : 'none';
  } catch {
    // silent fail for notifications
  }
}

// ── EXPORT ──

async function exportCSV() {
  try {
    const data = await api(`/attendance?month=${selectedMonth}&year=${selectedYear}`);
    let csv = 'Tanggal,Username,Nama,Masuk,Pulang,Total,Lembur,Status\n';
    data.forEach(a => { csv += `${a.date},${a.username},${a.name},${a.check_in || '-'},${a.check_out || '-'},${a.total_hours || '-'},${a.overtime_hours || '-'},${a.status}\n`; });
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'absensi_bulanan.csv'; a.click();
    URL.revokeObjectURL(url);
    showToast('Data absensi diekspor');
  } catch (e) {
    showToast('Gagal ekspor: ' + e.message);
  }
}

// ── TODOS ──

let todoFilter = 'all';
let todoSelected = new Set();

async function renderTodo() {
  const actionsEl = document.getElementById('todoActions');
  actionsEl.innerHTML = `<button class="btn btn-pink" onclick="openAddTodoModal()"><span class="material-symbols-rounded">add</span> TAMBAH</button>`;

  document.querySelectorAll('#todoFilterTabs button').forEach(b => b.classList.toggle('active', b.dataset.filter === todoFilter));

  try {
    const data = await api('/todos');
    let filtered = data;
    if (todoFilter === 'pending') filtered = data.filter(t => !t.completed);
    if (todoFilter === 'done') filtered = data.filter(t => t.completed);

    document.getElementById('todoList').innerHTML = filtered.map(t => `
      <div class="todo-item ${t.completed ? 'done' : ''}">
        <label class="todo-check">
          <input type="checkbox" ${todoSelected.has(t.id) ? 'checked' : ''} onchange="toggleSelectTodo(${t.id})">
          <span class="checkmark"></span>
        </label>
        <div class="todo-content">
          <div class="todo-title ${t.completed ? 'completed' : ''}">${t.title}</div>
          ${t.description ? `<div class="todo-desc">${t.description}</div>` : ''}
          ${t.image ? `<div class="todo-image"><img src="/uploads/${t.image}" alt="bukti"></div>` : ''}
          <div class="todo-meta">${t.created_at ? t.created_at.split(' ')[0] : ''}</div>
        </div>
        <div class="todo-actions">
          <button class="btn ${t.completed ? 'btn-ghost' : 'btn-green'} btn-sm" onclick="toggleTodo(${t.id})" title="${t.completed ? 'Batalkan' : 'Selesai'}">
            <span class="material-symbols-rounded" style="font-size:16px">${t.completed ? 'undo' : 'check'}</span>
          </button>
          <button class="btn btn-red btn-sm" onclick="deleteTodo(${t.id})" title="Hapus">
            <span class="material-symbols-rounded" style="font-size:16px">delete</span>
          </button>
        </div>
      </div>`
    ).join('') || '<div class="card small">Tidak ada to-do. Klik "TAMBAH" untuk membuat baru.</div>';
  } catch (e) {
    showToast('Gagal memuat to-do: ' + e.message);
  }
}

async function openAddTodoModal() {
  document.getElementById('todoTitle').value = '';
  document.getElementById('todoDesc').value = '';
  document.getElementById('todoImage').value = '';
  openModal('modalAddTodo');
}

async function addTodo() {
  const title = document.getElementById('todoTitle').value.trim();
  if (!title) { showToast('Judul wajib diisi'); return; }
  const desc = document.getElementById('todoDesc').value;
  const fileInput = document.getElementById('todoImage');
  try {
    const data = await api('/todos', { method: 'POST', body: { title, description: desc } });
    if (fileInput.files.length > 0) {
      const fd = new FormData();
      fd.append('image', fileInput.files[0]);
      await apiUpload('/todos/' + data.id + '/upload', fd);
    }
    closeModal('modalAddTodo');
    showToast('To-Do ditambahkan');
    renderTodo();
  } catch (e) { showToast('Gagal: ' + e.message); }
}

async function toggleTodo(id) {
  try {
    await api('/todos/' + id, { method: 'PATCH', body: {} });
    renderTodo();
  } catch (e) { showToast('Gagal: ' + e.message); }
}

function toggleSelectTodo(id) {
  if (todoSelected.has(id)) todoSelected.delete(id);
  else todoSelected.add(id);
}

async function deleteTodo(id) {
  if (!confirm('Hapus to-do ini?')) return;
  try {
    await api('/todos/' + id, { method: 'DELETE' });
    todoSelected.delete(id);
    showToast('To-Do dihapus');
    renderTodo();
  } catch (e) { showToast('Gagal: ' + e.message); }
}

async function deleteCompletedTodos() {
  if (!confirm('Hapus semua to-do yang sudah selesai?')) return;
  try {
    await api('/todos', { method: 'DELETE' });
    showToast('To-Do selesai dihapus');
    todoSelected.clear();
    renderTodo();
  } catch (e) { showToast('Gagal: ' + e.message); }
}

async function deleteSelectedTodos() {
  if (todoSelected.size === 0) { showToast('Pilih to-do yang mau dihapus'); return; }
  if (!confirm(`Hapus ${todoSelected.size} to-do terpilih?`)) return;
  try {
    for (const id of todoSelected) {
      await api('/todos/' + id, { method: 'DELETE' });
    }
    todoSelected.clear();
    showToast('To-Do terpilih dihapus');
    renderTodo();
  } catch (e) { showToast('Gagal: ' + e.message); }
}

document.addEventListener('click', e => {
  if (e.target.closest('#todoFilterTabs button')) {
    todoFilter = e.target.dataset.filter;
    renderTodo();
  }
});

// ── MONTH PICKER ──

const MONTH_NAMES = ['JANUARI','FEBRUARI','MARET','APRIL','MEI','JUNI','JULI','AGUSTUS','SEPTEMBER','OKTOBER','NOVEMBER','DESEMBER'];
let selectedMonth = new Date().getMonth() + 1;
let selectedYear = new Date().getFullYear();

function buildMonthPickerGrid(containerId, onSelect) {
  const grid = document.getElementById(containerId);
  if (!grid) return;
  const now = new Date();
  grid.innerHTML = MONTH_NAMES.map((name, i) => {
    const isCurrent = (i + 1 === now.getMonth() + 1 && now.getFullYear() === selectedYear);
    const isSelected = (i + 1 === selectedMonth);
    return `<button class="${isCurrent ? 'current-month' : ''} ${isSelected ? 'active' : ''}" data-month="${i + 1}">${name.substring(0, 3)}</button>`;
  }).join('');
  grid.querySelectorAll('button').forEach(btn => {
    btn.onclick = () => {
      selectedMonth = parseInt(btn.dataset.month);
      onSelect();
    };
  });
}

function toggleMonthPicker() {
  const popup = document.getElementById('monthPickerPopup');
  const isOpen = popup.classList.toggle('open');
  if (isOpen) buildMonthPickerGrid('monthPickerGrid', () => {
    updateMonthLabel();
    popup.classList.remove('open');
    renderDashboard();
  });
}

function prevMonth() {
  selectedMonth--;
  if (selectedMonth < 1) { selectedMonth = 12; selectedYear--; }
  updateMonthLabel();
  renderDashboard();
}

function nextMonth() {
  selectedMonth++;
  if (selectedMonth > 12) { selectedMonth = 1; selectedYear++; }
  updateMonthLabel();
  renderDashboard();
}

function updateMonthLabel() {
  const now = new Date();
  const isCurrent = selectedMonth === now.getMonth() + 1 && selectedYear === now.getFullYear();
  const label = isCurrent ? 'BULAN INI' : MONTH_NAMES[selectedMonth - 1] + ' ' + selectedYear;
  document.getElementById('monthPickerLabel').textContent = label;
  document.getElementById('myMonthPickerLabel').textContent = label;
}

function toggleMyMonthPicker() {
  const popup = document.getElementById('myMonthPickerPopup');
  const isOpen = popup.classList.toggle('open');
  if (isOpen) buildMonthPickerGrid('myMonthPickerGrid', () => {
    updateMonthLabel();
    popup.classList.remove('open');
    renderOfficeCheckin();
  });
}

document.addEventListener('click', e => {
  if (!e.target.closest('.month-picker-wrap')) {
    document.querySelectorAll('.month-picker-popup.open').forEach(p => p.classList.remove('open'));
  }
});

// ── INIT ──

updateClock();
checkAuth();
