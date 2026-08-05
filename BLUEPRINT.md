# ABSENKU Blueprint

Arsitektur lengkap project ABSENKU — untuk reference saat scaling atau tambah fitur.

## Arsitektur

```
┌─────────────────────────────────────────────────────┐
│                    CLIENT (Browser)                  │
│                                                     │
│  index.html ──► screenRegistry.js ──► app.js        │
│       │              │                    │          │
│       │         SCREEN_REGISTRY     renderXxx()     │
│       │         (15 screens)        (per screen)    │
│       │              │                    │          │
│       ▼              ▼                    ▼          │
│  <section>     buildNav()           api('/path')     │
│  per page      routeFirst()            │             │
│  (show/hide)   renderPage()            ▼             │
│                              fetch('/api/...')       │
└──────────────────────────────┬──────────────────────┘
                               │
                         HTTP/JSON
                               │
┌──────────────────────────────▼──────────────────────┐
│                   SERVER (Express)                   │
│                                                     │
│  server.js ──► routes.js ──► db.js (bun:sqlite)     │
│       │              │              │                │
│  helmet/cors     38 endpoints    11 tables          │
│  static files    JWT auth        WAL mode           │
│  SPA fallback    rate limit      migrations         │
│                  audit log                          │
└─────────────────────────────────────────────────────┘
```

## Screen Registry

Central mapping di `frontend/js/screenRegistry.js`. Tambah screen baru = tambah entry.

```
SCREEN_REGISTRY = [
  { id, label, icon, roles[], group, render }
]
```

| ID | Label | Icon | Roles | Group | Render Function |
|----|-------|------|-------|-------|-----------------|
| `dashboard` | Dashboard | dashboard | supervisor | Utama | renderDashboard |
| `hostlive` | Jadwal Host Live | live_tv | supervisor, admin | Utama | renderHostLive |
| `absensi` | Absensi Office | badge | supervisor, admin | Utama | renderAbsensi |
| `work-hours` | Jam Kerja | schedule | supervisor | Manajemen | renderWorkHours |
| `office-location` | Lokasi Kantor | location_on | supervisor | Manajemen | renderOfficeLocation |
| `pengajuan` | Pengajuan | approval_delegation | supervisor | Manajemen | renderPengajuan |
| `supervisor-quest` | Monitoring Quest | task_alt | supervisor, admin | Manajemen | renderSupervisorQuest |
| `telat` | Karyawan Telat | warning | supervisor | Manajemen | renderTelat |
| `users` | Kelola User | group | supervisor | Manajemen | renderUsers |
| `audit-log` | Audit Log | history | supervisor | Manajemen | renderAuditLog |
| `office-checkin` | Check-In / Out | fingerprint | office, admin | Absensi | renderOfficeCheckin |
| `office-izin` | Pengajuan Izin | event_available | office, admin | Absensi | renderMyIzin |
| `office-quest` | Quest Saya | task_alt | office, admin | Absensi | renderMyQuest |
| `host-checkin` | Dashboard Live | radio | host | Live | renderHostCheckin |
| `todo` | To-Do List | checklist | all | — | renderTodo |

### Cara Tambah Screen Baru

1. Tambah entry di `SCREEN_REGISTRY` di `screenRegistry.js`
2. Tambah `<section class="page" id="page-{id}">` di `index.html`
3. Tambah fungsi `renderXxx()` di `app.js`
4. Nav sidebar + role access otomatis dari registry

## Role-Based Access Control

```
SUPERVISOR ──────────────────────────────────────► Full access
    │
    ├── dashboard, hostlive, absensi
    ├── work-hours, office-location
    ├── pengajuan, supervisor-quest
    ├── telat, users, audit-log
    └── todo

ADMIN (is_admin = 1) ───────────────────────────► Limited management
    │
    ├── office-checkin, office-izin, office-quest
    ├── hostlive, absensi, supervisor-quest
    └── todo

OFFICE ──────────────────────────────────────────► Self-service
    │
    ├── office-checkin, office-izin
    ├── office-quest
    └── todo

HOST ────────────────────────────────────────────► Live only
    │
    ├── host-checkin
    └── todo
```

### Access Control Flow

```
User Login
    │
    ▼
JWT Token (payload: id, username, role, is_admin, token_version)
    │
    ▼
Middleware Check:
    auth ──────────► token valid? → next()
    supervisorOnly ─► role === 'supervisor'? → next()
    adminOrSupervisor ► role === 'supervisor' || is_admin? → next()
    │
    ▼
Route Handler
```

## Data Flow

### Check-In/Out

```
Office/Host clicks "CHECK-IN"
    │
    ▼
app.js: doCheckin('in')
    │
    ▼
POST /api/attendance/checkin
    │
    ├──► Validate GPS (optional) ──► calculateDistance()
    ├──► Get work hours ──► getWorkHours()
    ├──► Calculate status (hadir/telat)
    ├──► INSERT/UPDATE attendance
    ├──► If telat → INSERT notification ke supervisor
    │
    ▼
Response: { check_in, status, gps }
    │
    ▼
app.js: update UI (status, table)
```

### Pengajuan Izin

```
Office clicks "AJUKAN BARU"
    │
    ▼
Modal: pilih jenis, tanggal, alasan
    │
    ▼
POST /api/leave
    │
    ├──► INSERT leave_requests (status: pending)
    ├──► INSERT notification ke semua supervisor
    │
    ▼
Supervisor reviews:
    │
    ▼
PATCH /api/leave/:id { status: 'approved' }
    │
    ├──► UPDATE leave_requests SET status = 'approved'
    ├──► INSERT attendance (status: izin/sakit) untuk range tanggal
    ├──► INSERT notification ke user
    │
    ▼
UI refreshes
```

### Quest Flow

```
Supervisor creates quest:
    │
    ▼
POST /api/quests { title, assigned_to, deadline }
    │
    ├──► INSERT quests (status: wait)
    ├──► INSERT notification ke target user
    │
    ▼
Office uploads foto:
    │
    ▼
POST /api/quests/:id/upload (multipart)
    │
    ├──► Validate magic bytes
    ├──► Save to /uploads/
    ├──► UPDATE quests SET photo_count + 1
    │
    ▼
Supervisor reviews:
    │
    ▼
PUT /api/quests/:id { status: 'done', feedback: '...' }
    │
    ├──► UPDATE quests SET status, feedback
    ├──► INSERT notification ke user
```

## Database Relationships

```
users ──────────┬──────── attendance.user_id
                ├──────── leave_requests.user_id
                ├──────── quests.assigned_to
                ├──────── schedules.host_id
                ├──────── session_logs.user_id
                └──────── todos.user_id

attendance ───── UNIQUE(user_id, date)

notifications ── recipient = username | role | 'all'

audit_log ────── actor = username (siapa yang melakukan)
                 target = username (ke siapa)
```

## API Structure

```
/api/
├── auth/
│   ├── POST   /login              (rate limited)
│   ├── POST   /register           (pending approval)
│   └── GET    /me
│
├── users/
│   ├── GET    /users              (list)
│   ├── GET    /users/:id          (detail)
│   ├── POST   /users              (create)
│   ├── DELETE /users/:id          (cascade delete)
│   ├── PATCH  /users/:id/admin    (toggle admin)
│   ├── PATCH  /users/:id/active   (toggle active)
│   └── PATCH  /users/:id/password (reset password)
│
├── profile/
│   ├── GET    /profile            (my profile)
│   └── PUT    /profile            (update)
│
├── attendance/
│   ├── GET    /dashboard          (stats + calendar)
│   ├── GET    /attendance         (all, filter by month)
│   ├── GET    /attendance/my      (self, 30 days)
│   ├── GET    /attendance/today   (today only)
│   ├── POST   /attendance/checkin (with GPS validation)
│   ├── POST   /attendance/checkout (with overtime calc)
│   └── GET    /telat              (late employees)
│
├── leave/
│   ├── GET    /leave              (list)
│   ├── POST   /leave              (create)
│   └── PATCH  /leave/:id          (approve/reject)
│
├── quests/
│   ├── GET    /quests             (list)
│   ├── POST   /quests             (create)
│   ├── PUT    /quests/:id         (update status/feedback)
│   └── POST   /quests/:id/upload  (photo upload)
│
├── schedules/
│   ├── GET    /schedules          (list)
│   ├── POST   /schedules          (create)
│   └── PUT    /schedules/:id      (update)
│
├── todos/
│   ├── GET    /todos              (list)
│   ├── POST   /todos              (create)
│   ├── POST   /todos/:id/upload   (image upload)
│   ├── PATCH  /todos/:id          (toggle complete)
│   ├── DELETE /todos/:id          (delete one)
│   └── DELETE /todos              (delete completed)
│
├── notifications/
│   ├── GET    /notifications      (list)
│   ├── POST   /notifications/custom (send warning)
│   ├── PATCH  /notifications/read (mark read)
│   └── DELETE /notifications      (clear all)
│
├── session-logs/
│   ├── POST   /session-log        (log host activity)
│   └── GET    /session-logs       (history)
│
├── config/
│   ├── GET    /work-hours
│   ├── PUT    /work-hours
│   ├── GET    /office-location
│   ├── PUT    /office-location
│   └── POST   /location/check     (GPS validation)
│
└── audit/
    └── GET    /audit-log          (supervisor only)
```

## File Dependencies

```
index.html
├── css/style.css
├── js/screenRegistry.js    (SCREEN_REGISTRY, buildNavFromRegistry, getScreenRender)
└── js/app.js               (uses screenRegistry globals)
        │
        ├── api()            ──► /api/* (fetch)
        ├── apiUpload()      ──► /api/* (multipart)
        ├── buildNav()       ──► buildNavFromRegistry()
        ├── renderPage()     ──► getScreenRender() → window[fn]()
        └── renderXxx()      ──► DOM innerHTML (escaped with esc())
```

## Scaling Guide

### Tambah Screen Baru
1. Entry di `SCREEN_REGISTRY`
2. `<section>` di `index.html`
3. `renderXxx()` di `app.js`

### Tambah API Endpoint
1. Tambah route di `routes.js`
2. Tambah fungsi `api()` call di `app.js`
3. Panggil dari render function atau event handler

### Tambah Role Baru
1. Tambah role di `roles[]` pada screen yang relevan di registry
2. Tambah role check di `middleware.js`
3. Tambah nav config di `buildNavFromRegistry()`

### Tambah Modal
1. Tambah `<div class="modal-wrap" id="modalXxx">` di `index.html`
2. `openModal('modalXxx')` / `closeModal('modalXxx')` dari app.js
