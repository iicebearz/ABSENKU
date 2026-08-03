# ABSENKU

Sistem Absensi Kantor — dashboard, manajemen user, pengajuan izin, quest, jadwal host live, monitoring real-time, dan To-Do List.

**Runtime: Bun** (bukan Node.js)

## Fitur

- Dashboard real-time (hadir, telat, pending leave)
- Dashboard filter tanggal — prev/next month navigation
- Jam kerja & toleransi keterlambatan
- Pengajuan izin/cuti
- Quest & upload foto bukti
- Jadwal host live (Sesi 1 & 2)
- Notifikasi otomatis (telat, pengajuan)
- Notifikasi peringatan manual ke karyawan
- Manajemen user (supervisor, admin, office, host)
- Bulk action — select multiple users, bulk activate/deactivate
- Profil user — popup profil dengan data nama, no. ponsel/WA, email, biodata
- To-Do List — daftar tugas harian dengan upload gambar optional
- Admin role — akses terbatas: check-in/out, kelola jadwal host, monitoring quest
- Export CSV
- Navigator bulan — picker popup untuk filter data per bulan
- Show/Hide password — toggle visibility pada form login
- Screen Registry — central mapping semua screen, mudah scaling
- XSS protection — escape user input sebelum render ke DOM
- Audit log — log aksi kritikal (reset pass, delete user, ubah jam kerja)
- Rate limiting — brute force protection pada login (5x/menit per IP + per-username)

## Struktur Project

```
ABSENKU/
│
├── backend/
│   ├── server.js           Entry point — Express server, security headers, cors, static files
│   ├── db.js               SQLite init via bun:sqlite, PRAGMA WAL + migrations
│   ├── middleware.js        JWT auth middleware, role checks (supervisor, admin)
│   ├── routes.js           Semua API endpoints (auth, attendance, todos, dll)
│   └── uploads/            Quest photo & todo image uploads (max 5MB, images only)
│
├── frontend/
│   ├── index.html          SPA — login page, 15 halaman, 13 modal
│   ├── css/
│   │   └── style.css       Industrial brutalist design system (CSS variables, grid)
│   └── js/
│       ├── screenRegistry.js   Screen registry — central mapping semua UI screen
│       └── app.js              Client-side logic, API calls, routing, rendering
│
├── database/
│   ├── schema.sql          Database schema — 11 tabel
│   └── absenku.db          SQLite database file (auto-created on first run)
│
├── seed.js                 CLI tool — buat/update akun supervisor
├── .env                    Environment variables (DO NOT commit)
├── .env.example            Template environment variables
├── .gitignore              Git ignore rules
├── package.json            Dependencies & scripts (Bun runtime)
├── bun.lock                Bun lockfile
└── README.md               Dokumentasi ini
```

## Jalankan

```bash
# install bun (kalau belum)
curl -fsSL https://bun.sh/install | bash

# install deps
bun install

# copy env
cp .env.example .env      # edit JWT_SECRET untuk production

# buat akun supervisor (default: supervisor / Garuda123*)
bun run seed.js

# jalankan
bun run start
```

Buka `http://localhost:3000`

### Development

```bash
bun run dev    # auto-reload on file change
```

### Buat / Reset Akun Supervisor

```bash
# Buat akun baru (atau reset password jika sudah ada)
bun run seed.js supervisor Garuda123* "Nama Supervisor"
```

### Reset untuk Deployment (hapus semua user karyawan)

```bash
bun run seed.js --reset
```

> Menghapus semua user non-supervisor + data terkait, reset password supervisor ke `Garuda123*`.

Setelah akun supervisor dibuat, login dan buat user lain dari halaman **Kelola User**.

**Default credentials:**
- Username: `supervisor`
- Password: `Garuda123*`

> **Penting:** Ganti password setelah login pertama kali.

---

## Deploy ke VPS

### 1. Install Bun di VPS

```bash
curl -fsSL https://bun.sh/install | bash
source ~/.bashrc
```

### 2. Clone & Install

```bash
git clone <repo-url> /var/www/absenku
cd /var/www/absenku
bun install
```

### 3. Environment Variables

```bash
cp .env.example .env
nano .env
```

Isi untuk production:

```env
PORT=3000
JWT_SECRET=<random-string-min-32-char>
DB_PATH=/var/lib/absenku/absenku.db
UPLOAD_DIR=/var/lib/absenku/uploads
CORS_ORIGIN=https://absensi.yourdomain.com
```

Generate JWT_SECRET:
```bash
openssl rand -hex 32
```

### 4. Buat Akun Supervisor & Reset Data Karyawan

```bash
bun run seed.js --reset
# atau buat manual:
bun run seed.js supervisor Garuda123* "Nama Supervisor"
```

### 5. Buat Data Directory

```bash
mkdir -p /var/lib/absenku/uploads
```

### 6. Setup Systemd Service

```bash
sudo nano /etc/systemd/system/absenku.service
```

```ini
[Unit]
Description=ABSENKU Attendance System
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/var/www/absenku
ExecStart=/home/<user>/.bun/bin/bun backend/server.js
Restart=on-failure
RestartSec=5
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable absenku
sudo systemctl start absenku
```

Cek status:
```bash
sudo systemctl status absenku
```

### 7. Setup Nginx Reverse Proxy

```bash
sudo nano /etc/nginx/sites-available/absenku
```

```nginx
server {
    listen 80;
    server_name absensi.yourdomain.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name absensi.yourdomain.com;

    ssl_certificate /etc/letsencrypt/live/absensi.yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/absensi.yourdomain.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    client_max_body_size 5M;

    location ~* \.(css|js|png|jpg|jpeg|gif|ico|svg|woff2?)$ {
        proxy_pass http://127.0.0.1:3000;
        expires 7d;
        add_header Cache-Control "public, immutable";
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/absenku /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

### 8. Setup SSL (Let's Encrypt)

```bash
sudo certbot --nginx -d absensi.yourdomain.com
sudo certbot renew --dry-run
```

### 9. Backup Database

```bash
# Manual
cp /var/lib/absenku/absenku.db /var/backups/absenku/absenku.db.$(date +%Y%m%d)

# Cron job (daily)
echo "0 2 * * * cp /var/lib/absenku/absenku.db /var/backups/absenku/absenku.db.\$(date +\%Y\%m\%d)" | sudo crontab -
```

### 10. Security Checklist

- [ ] `JWT_SECRET` diisi string acak minimal 32 karakter (generate: `openssl rand -hex 32`)
- [ ] `CORS_ORIGIN` diatur ke domain production
- [ ] `ALLOW_REGISTRATION=false` — nonaktifkan self-registration di production
- [ ] Password Supervisor diganti setelah seed (via `bun run seed.js --reset`)
- [ ] Token invalidated otomatis saat password direset (token_version)
- [ ] Upload file divalidasi magic bytes (JPEG/PNG/GIF/WebP), bukan cuma ekstensi/mimetype
- [ ] Body request dibatasi 1MB untuk mencegah DoS
- [ ] Rate limiting per-IP dan per-username (5x/menit) pada login
- [ ] XSS protection — semua user input di-escape sebelum render ke DOM
- [ ] Audit log aktif — reset password, delete user, ubah jam kerja/lokasi tercatat
- [ ] SQLite database di-backup secara berkala
- [ ] HTTPS aktif via Let's Encrypt
- [ ] Firewall aktif (ufw/iptables)
- [ ] Port 3000 tidak ter-expose langsung (hanya lewat Nginx)

---

## Tech Stack

| Layer | Tool | Why |
|-------|------|-----|
| Runtime | Bun | Built-in SQLite, .env, watch — no nodemon/dotenv |
| HTTP | Express 4.18 | Familiar, minimal |
| Auth | jsonwebtoken + Bun.password | JWT + native bcrypt |
| Database | bun:sqlite | Zero-dep, WAL mode, 10 tables |
| Upload | multer 2.2 | Image-only, 5MB cap |
| Security | cors 2.8 + manual headers | CSP, X-Frame-Options, X-Content-Type-Options, origin allowlist |
| Frontend | Vanilla HTML/CSS/JS | SPA, no framework, no build step |
| Icons | Material Symbols Rounded | Google Fonts CDN |
| Fonts | Space Grotesk, Space Mono | Google Fonts CDN |

## Database Schema (11 Tabel)

| Tabel | Fungsi |
|-------|--------|
| `users` | User accounts + profile (phone, email, biodata) |
| `attendance` | Check-in/out harian |
| `leave_requests` | Pengajuan izin/cuti/sakit |
| `quests` | Tugas dari supervisor + foto bukti |
| `schedules` | Jadwal host live (Sesi 1 & 2) |
| `notifications` | Notifikasi system + peringatan manual |
| `session_logs` | Log aktivitas host live |
| `work_hours` | Pengaturan jam kerja & toleransi |
| `office_location` | GPS geofence lokasi kantor |
| `todos` | To-Do List harian + gambar optional |
| `audit_log` | Log aksi kritikal (reset pass, delete user, dll) |

## Role & Akses

| Role | Akses |
|------|-------|
| **Supervisor** | Full access — dashboard, semua manajemen, kelola user, lokasi kantor |
| **Admin** | Terbatas — check-in/out, jadwal host live, monitoring quest, absensi, to-do |
| **Office** | Check-in/out, pengajuan izin, quest saya, to-do |
| **Host** | Dashboard live, to-do |

## API Endpoints (36 Routes)

### Auth
| Method | Endpoint | Auth | Keterangan |
|--------|----------|------|------------|
| POST | /api/login | - | Login (rate limit: 5x/menit) |
| POST | /api/register | - | Self-register (pending approval) |
| GET | /api/me | ✓ | Cek user aktif |

### Users & Profile
| Method | Endpoint | Auth | Keterangan |
|--------|----------|------|------------|
| GET | /api/users | ✓ Supervisor/Admin | Daftar user |
| GET | /api/users/:id | ✓ Supervisor/Admin | Profil user spesifik |
| POST | /api/users | ✓ Supervisor | Buat user baru |
| DELETE | /api/users/:id | ✓ Supervisor | Hapus user + cascade delete |
| PATCH | /api/users/:id/admin | ✓ Supervisor | Toggle admin |
| PATCH | /api/users/:id/active | ✓ Supervisor | Toggle aktif/nonaktif |
| PATCH | /api/users/:id/password | ✓ Supervisor | Reset password user |
| GET | /api/profile | ✓ | Profil saya |
| PUT | /api/profile | ✓ | Update profil (phone, email, biodata) |

### Attendance
| Method | Endpoint | Auth | Keterangan |
|--------|----------|------|------------|
| GET | /api/dashboard | ✓ Supervisor/Admin | Data dashboard + month_stats |
| GET | /api/attendance | ✓ Supervisor/Admin | Rekap absensi (filter bulan) |
| GET | /api/attendance/my | ✓ | Absensi sendiri (30 hari) |
| GET | /api/attendance/today | ✓ Supervisor/Admin | Absensi hari ini |
| POST | /api/attendance/checkin | ✓ | Check-in |
| POST | /api/attendance/checkout | ✓ | Check-out (hitung lembur) |
| GET | /api/telat | ✓ Supervisor/Admin | Karyawan terlambat |

### GPS & Location
| Method | Endpoint | Auth | Keterangan |
|--------|----------|------|------------|
| GET | /api/office-location | ✓ | Ambil lokasi kantor |
| PUT | /api/office-location | ✓ Supervisor | Atur lokasi kantor |

### Leave
| Method | Endpoint | Auth | Keterangan |
|--------|----------|------|------------|
| GET | /api/leave | ✓ | Pengajuan izin |
| POST | /api/leave | ✓ | Buat pengajuan |
| PATCH | /api/leave/:id | ✓ Supervisor/Admin | Setujui/tolak |

### Quests
| Method | Endpoint | Auth | Keterangan |
|--------|----------|------|------------|
| GET | /api/quests | ✓ | Daftar quest |
| POST | /api/quests | ✓ Supervisor/Admin | Buat quest |
| PUT | /api/quests/:id | ✓ Supervisor/Admin | Update status/feedback |
| POST | /api/quests/:id/upload | ✓ | Upload foto bukti |

### Schedules
| Method | Endpoint | Auth | Keterangan |
|--------|----------|------|------------|
| GET | /api/schedules | ✓ | Jadwal host live |
| POST | /api/schedules | ✓ Supervisor/Admin | Buat jadwal |
| PUT | /api/schedules/:id | ✓ Supervisor/Admin | Update jadwal |

### To-Do List
| Method | Endpoint | Auth | Keterangan |
|--------|----------|------|------------|
| GET | /api/todos | ✓ | Lihat to-do (self) / semua (supervisor) |
| POST | /api/todos | ✓ | Buat to-do baru |
| POST | /api/todos/:id/upload | ✓ | Upload gambar to-do |
| PATCH | /api/todos/:id | ✓ | Toggle selesai/batal |
| DELETE | /api/todos/:id | ✓ | Hapus to-do |
| DELETE | /api/todos | ✓ | Hapus semua yang selesai |

### Notifications & System
| Method | Endpoint | Auth | Keterangan |
|--------|----------|------|------------|
| GET | /api/notifications | ✓ | Daftar notifikasi |
| POST | /api/notifications/custom | ✓ Supervisor | Kirim notifikasi peringatan |
| PATCH | /api/notifications/read | ✓ | Tandai sudah dibaca |
| POST | /api/session-log | ✓ | Log aktivitas host |
| GET | /api/session-logs | ✓ | Riwayat aktivitas host |
| GET | /api/work-hours | ✓ | Jam kerja |
| PUT | /api/work-hours | ✓ Supervisor | Update jam kerja |
| GET | /api/audit-log | ✓ Supervisor | Riwayat aksi kritikal (100 terakhir) |

## Environment Variables

| Variable | Default | Keterangan |
|----------|---------|------------|
| PORT | 3000 | Port server |
| JWT_SECRET | (wajib diisi) | Secret key JWT (min 32 char) |
| DB_PATH | ./database/absenku.db | Lokasi database |
| UPLOAD_DIR | ./backend/uploads | Lokasi upload |
| CORS_ORIGIN | http://localhost:3000 | Domain yang diizinkan |
| ALLOW_REGISTRATION | true | Izinkan self-registration (false di production) |
# ABSENKU
# ABSENKU
