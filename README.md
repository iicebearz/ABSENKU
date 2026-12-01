# ABSENKU

Sistem absensi kantor berbasis web. Satu supervisor, banyak karyawan. Check-in/out, izin, quest, jadwal host live, to-do.

**Runtime: Bun**

## Fitur

- Check-in/out dengan validasi GPS dan geofence. Peta Leaflet + CartoDB.
- Dashboard absensi, filter bulan, export CSV.
- Kelola user: supervisor, admin, office, host. Aktif/nonaktif massal, reset password.
- Pengajuan izin/cuti/sakit, quest + bukti foto, jadwal host live.
- Notifikasi otomatis dan peringatan manual, to-do, profil.
- Audit log aksi kritikal. Rate limit login. XSS escape.

## Jalankan

```bash
git clone https://github.com/iicebearz/ABSENKU.git
cd ABSENKU
curl -fsSL https://bun.sh/install | bash
bun install
cp .env.example .env
```

Isi `.env`: `JWT_SECRET` acak minimal 32 karakter, `CORS_ORIGIN`, `ALLOW_REGISTRATION=false`.

```bash
bun run seed.js supervisor <password> "Nama Supervisor"
bun run start
```

Buka `http://localhost:3000`.

## Script

| Perintah | Fungsi |
|---|---|
| `bun run start` | Jalankan server |
| `bun run dev` | Watch mode |
| `bun run seed.js <user> <pass> "Nama"` | Buat/update akun supervisor |
| `bun run seed.js --reset` | Hapus user non-supervisor + data, reset password ke `Garuda123*` |

`--reset` untuk deployment awal. Jangan dipakai setelah user produksi dibuat.

## Environment

| Variable | Default | Catatan |
|---|---|---|
| `PORT` | `3000` | Port server |
| `JWT_SECRET` | wajib | Acak, minimal 32 karakter |
| `DB_PATH` | `./database/absenku.db` | File SQLite |
| `UPLOAD_DIR` | `./backend/uploads` | Foto quest dan to-do |
| `CORS_ORIGIN` | `http://localhost:3000` | Ganti ke domain produksi |
| `ALLOW_REGISTRATION` | `false` | Self-registration; false di production |

## Deploy

- VPS dengan Bun + reverse proxy HTTPS. Port 3000 tidak diekspos langsung.
- Set `JWT_SECRET`, `CORS_ORIGIN`, `ALLOW_REGISTRATION=false`.
- Buat supervisor dengan password sendiri, bukan default.
- Backup `absenku.db` berkala.
- Atribusi peta wajib tampil.

## Peta

Tile CartoDB Positron. CSP mengizinkan `cdn.jsdelivr.net` untuk Leaflet dan `*.basemaps.cartocdn.com` untuk tile. Atribusi `© OpenStreetMap contributors © CARTO` dan tautannya harus tampil. Jangan disembunyikan.

## API

47 endpoint, awalan `/api`, auth Bearer JWT. Daftar lengkap: `backend/routes.js`.

## Struktur

```
backend/     server.js, db.js, middleware.js, routes.js
frontend/    index.html, css/style.css, js/app.js, js/screenRegistry.js
database/    schema.sql, absenku.db
seed.js      CLI supervisor
```

## Stack

Bun · Express 4.22 · bun:sqlite · JWT · multer 2.5 · Leaflet 1.9.4 + CartoDB · HTML/CSS/JS vanilla.

MIT.
