/**
 * SCREEN REGISTRY — ABSENKU
 * Central mapping semua screen/UI. Tambah screen baru cukup tambah entry di sini.
 *
 * Setiap entry:
 *   id       : string  — unik, dipakai sebagai page-{id} di HTML
 *   label    : string  — tampil di sidebar nav
 *   icon     : string  — Material Symbols icon name
 *   roles    : string[] — role yang boleh akses: 'supervisor'|'admin'|'office'|'host'
 *   group    : string  — label grup di sidebar (opsional, untuk section header)
 *   render   : string  — nama fungsi render di app.js (dipanggil saat navigate)
 */

const SCREEN_REGISTRY = [
  // ── SUPERVISOR ──
  {
    id: 'dashboard',
    label: 'Dashboard',
    icon: 'dashboard',
    roles: ['supervisor'],
    group: 'Utama',
    render: 'renderDashboard',
  },
  {
    id: 'hostlive',
    label: 'Jadwal Host Live',
    icon: 'live_tv',
    roles: ['supervisor', 'admin'],
    group: 'Utama',
    render: 'renderHostLive',
  },
  {
    id: 'absensi',
    label: 'Absensi Office',
    icon: 'badge',
    roles: ['supervisor', 'admin'],
    group: 'Utama',
    render: 'renderAbsensi',
  },
  {
    id: 'work-hours',
    label: 'Jam Kerja',
    icon: 'schedule',
    roles: ['supervisor'],
    group: 'Manajemen',
    render: 'renderWorkHours',
  },
  {
    id: 'office-location',
    label: 'Lokasi Kantor',
    icon: 'location_on',
    roles: ['supervisor'],
    group: 'Manajemen',
    render: 'renderOfficeLocation',
  },
  {
    id: 'pengajuan',
    label: 'Pengajuan',
    icon: 'approval_delegation',
    roles: ['supervisor'],
    group: 'Manajemen',
    render: 'renderPengajuan',
  },
  {
    id: 'supervisor-quest',
    label: 'Monitoring Quest',
    icon: 'task_alt',
    roles: ['supervisor', 'admin'],
    group: 'Manajemen',
    render: 'renderSupervisorQuest',
  },
  {
    id: 'telat',
    label: 'Karyawan Telat',
    icon: 'warning',
    roles: ['supervisor'],
    group: 'Manajemen',
    render: 'renderTelat',
  },
  {
    id: 'users',
    label: 'Kelola User',
    icon: 'group',
    roles: ['supervisor'],
    group: 'Manajemen',
    render: 'renderUsers',
  },
  {
    id: 'audit-log',
    label: 'Audit Log',
    icon: 'history',
    roles: ['supervisor'],
    group: 'Manajemen',
    render: 'renderAuditLog',
  },

  // ── OFFICE / ADMIN ──
  {
    id: 'office-checkin',
    label: 'Check-In / Out',
    icon: 'fingerprint',
    roles: ['office', 'admin'],
    group: 'Absensi',
    render: 'renderOfficeCheckin',
  },
  {
    id: 'office-izin',
    label: 'Pengajuan Izin',
    icon: 'event_available',
    roles: ['office', 'admin'],
    group: 'Absensi',
    render: 'renderMyIzin',
  },
  {
    id: 'office-quest',
    label: 'Quest Saya',
    icon: 'task_alt',
    roles: ['office', 'admin'],
    group: 'Absensi',
    render: 'renderMyQuest',
  },

  // ── HOST ──
  {
    id: 'host-checkin',
    label: 'Dashboard Live',
    icon: 'radio',
    roles: ['host'],
    group: 'Live',
    render: 'renderHostCheckin',
  },

  // ── ALL ROLES ──
  {
    id: 'todo',
    label: 'To-Do List',
    icon: 'checklist',
    roles: ['supervisor', 'admin', 'office', 'host'],
    group: null, // no group header
    render: 'renderTodo',
  },
];

/**
 * Generate NAV config dari registry untuk role tertentu.
 * Supervisor melihat semua screen supervisor.
 * Admin melihat screen admin + shared screens.
 * Office/host melihat screen mereka.
 */
function buildNavFromRegistry(role, isAdmin) {
  const effectiveRole = (isAdmin && role !== 'supervisor') ? 'admin' : role;
  const screens = SCREEN_REGISTRY.filter(s => s.roles.includes(effectiveRole));

  const nav = [];
  let lastGroup = null;

  for (const screen of screens) {
    if (screen.group && screen.group !== lastGroup) {
      nav.push({ title: screen.group });
      lastGroup = screen.group;
    }
    if (!screen.group && lastGroup !== null) {
      // Insert a separator-style title for "all roles" section if needed
      lastGroup = null;
    }
    nav.push({ id: screen.id, icon: screen.icon, label: screen.label });
  }

  return nav;
}

/**
 * Get render function name dari screen id.
 */
function getScreenRender(id) {
  const screen = SCREEN_REGISTRY.find(s => s.id === id);
  return screen ? screen.render : null;
}


