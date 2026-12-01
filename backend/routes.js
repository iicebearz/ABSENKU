const express = require('express');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { getDb } = require('./db');
const { auth, supervisorOnly, adminOrSupervisor, SECRET } = require('./middleware');

const router = express.Router();
const db = () => getDb();

// ponytail: minimal audit log — who did what, when
function logAudit(actor, action, target, detail) {
  db().query('INSERT INTO audit_log (actor, action, target, detail) VALUES (?, ?, ?, ?)').run(
    actor, action, target || null, detail || null
  );
}

// ponytail: in-memory rate limiter, per-IP + per-username
const loginAttempts = {};
const RATE_LIMIT = 5;
const RATE_WINDOW = 60_000;

function rateLimit(key) {
  const now = Date.now();
  if (!loginAttempts[key] || now - loginAttempts[key].start > RATE_WINDOW) {
    loginAttempts[key] = { start: now, count: 1 };
    return false;
  }
  loginAttempts[key].count++;
  return loginAttempts[key].count > RATE_LIMIT;
}

// ponytail: image magic bytes check (JPEG/PNG/GIF/WebP)
function isValidImage(buf) {
  const hex = buf.slice(0, 4).toString('hex');
  if (hex.startsWith('ffd8')) return true;
  if (hex.startsWith('89504e47')) return true;
  if (hex.startsWith('47494638')) return true;
  if (hex.startsWith('52494646')) return true; // WebP (RIFF)
  return false;
}

const uploadDir = process.env.UPLOAD_DIR || path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname)
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, file.mimetype.startsWith('image/'))
});

// ── AUTH ──

router.post('/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

  const ip = req.ip || req.connection.remoteAddress;
  if (rateLimit(ip)) return res.status(429).json({ error: 'Terlalu banyak percobaan. Coba lagi dalam 1 menit.' });

  const user = db().query('SELECT * FROM users WHERE username = ?').get(username);
  if (!user) return res.status(401).json({ error: 'Username atau password salah' });
  if (!user.active) return res.status(403).json({ error: 'Akun belum disetujui Supervisor. Silakan hubungi Supervisor untuk mengaktifkan akun Anda.' });

  // ponytail: per-username rate limit after user found
  if (rateLimit('user:' + username)) return res.status(429).json({ error: 'Terlalu banyak percobaan. Coba lagi dalam 1 menit.' });

  if (!Bun.password.verifySync(password, user.password)) return res.status(401).json({ error: 'Username atau password salah' });

  const payload = { id: user.id, username: user.username, name: user.name, role: user.role, is_admin: !!user.is_admin, phone: user.phone, email: user.email, biodata: user.biodata, token_version: user.token_version || 0 };
  const token = jwt.sign(payload, SECRET, { expiresIn: '24h' });
  res.json({ token, user: payload });
});

// ── REGISTER (self-registration, pending approval) ──

router.post('/register', (req, res) => {
  if (process.env.ALLOW_REGISTRATION === 'false') {
    return res.status(403).json({ error: 'Pendaftaran ditutup. Hubungi Supervisor.' });
  }
  const { username, password, name, role } = req.body;
  if (!username || !password || !name) return res.status(400).json({ error: 'Semua field wajib diisi' });
  if (password.length < 6) return res.status(400).json({ error: 'Password minimal 6 karakter' });

  const allowedRoles = ['office', 'host'];
  const userRole = allowedRoles.includes(role) ? role : 'office';

  const exists = db().query('SELECT id FROM users WHERE username = ?').get(username);
  if (exists) return res.status(409).json({ error: 'Username sudah terdaftar' });

  const hash = Bun.password.hashSync(password, { algorithm: 'bcrypt', cost: 10 });
  db().query('INSERT INTO users (username, password, name, role, active) VALUES (?, ?, ?, ?, 0)').run(username, hash, name, userRole);

  const supervisors = db().query("SELECT username FROM users WHERE role = 'supervisor'").all();
  supervisors.forEach(s => {
    db().query('INSERT INTO notifications (recipient, title, message) VALUES (?, ?, ?)').run(
      s.username, 'Pendaftaran Baru', `${name} (${username}) mendaftar sebagai ${userRole.toUpperCase()} — menunggu persetujuan`
    );
  });

  res.json({ ok: true, message: 'Pendaftaran berhasil. Menunggu persetujuan Supervisor.' });
});

router.get('/me', auth, (req, res) => {
  const user = db().query('SELECT id, username, name, role, is_admin, active, phone, email, biodata FROM users WHERE id = ?').get(req.user.id);
  res.json({ user });
});

router.get('/profile', auth, (req, res) => {
  const user = db().query('SELECT id, username, name, role, is_admin, phone, email, biodata FROM users WHERE id = ?').get(req.user.id);
  res.json(user);
});

router.put('/profile', auth, (req, res) => {
  const { phone, email, biodata } = req.body;
  db().query('UPDATE users SET phone = ?, email = ?, biodata = ? WHERE id = ?').run(
    phone || '', email || '', biodata || '', req.user.id
  );
  res.json({ ok: true });
});

// ── USERS ──

router.get('/users', auth, (req, res) => {
  const users = db().query('SELECT id, username, name, role, is_admin, active, created_at FROM users ORDER BY name').all();
  res.json(users);
});

router.get('/users/:id', auth, adminOrSupervisor, (req, res) => {
  const user = db().query('SELECT id, username, name, role, is_admin, phone, email, biodata FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json(user);
});

router.post('/users', auth, supervisorOnly, (req, res) => {
  const { username, password, name, role } = req.body;
  if (!username || !password || !name || !role) return res.status(400).json({ error: 'All fields required' });

  const exists = db().query('SELECT id FROM users WHERE username = ?').get(username);
  if (exists) return res.status(409).json({ error: 'Username sudah terdaftar' });

  const hash = Bun.password.hashSync(password, { algorithm: 'bcrypt', cost: 10 });
  const result = db().query('INSERT INTO users (username, password, name, role) VALUES (?, ?, ?, ?)').run(username, hash, name, role);
  res.json({ id: result.lastInsertRowid, username, name, role, is_admin: 0, active: 1 });
});

router.patch('/users/:id/admin', auth, supervisorOnly, (req, res) => {
  const user = db().query('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (user.role === 'supervisor') return res.status(400).json({ error: 'Cannot modify supervisor admin status' });

  const newVal = user.is_admin ? 0 : 1;
  db().query('UPDATE users SET is_admin = ? WHERE id = ?').run(newVal, req.params.id);
  logAudit(req.user.username, newVal ? 'grant_admin' : 'revoke_admin', user.username);

  db().query('INSERT INTO notifications (recipient, title, message) VALUES (?, ?, ?)').run(
    user.username,
    newVal ? 'Akses Admin Diberikan' : 'Akses Admin Dicabut',
    newVal ? 'Anda mendapat akses Admin dari Supervisor' : 'Akses Admin Anda dicabut oleh Supervisor'
  );

  res.json({ is_admin: newVal });
});

router.delete('/users/:id', auth, supervisorOnly, (req, res) => {
  const user = db().query('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (user.role === 'supervisor') return res.status(400).json({ error: 'Cannot delete supervisor' });

  const uid = req.params.id;
  const cleanup = () => {
    db().query('DELETE FROM session_logs WHERE user_id = ?').run(uid);
    db().query('DELETE FROM quests WHERE assigned_to = ?').run(uid);
    db().query('DELETE FROM leave_requests WHERE user_id = ?').run(uid);
    db().query('DELETE FROM attendance WHERE user_id = ?').run(uid);
    db().query('DELETE FROM todos WHERE user_id = ?').run(uid);
    db().query('DELETE FROM schedules WHERE host_id = ?').run(uid);
    db().query('DELETE FROM notifications WHERE recipient = ?').run(user.username);
    db().query('DELETE FROM users WHERE id = ?').run(uid);
  };
  db().exec('BEGIN');
  try { cleanup(); db().exec('COMMIT'); }
  catch (e) { db().exec('ROLLBACK'); throw e; }
  logAudit(req.user.username, 'delete_user', user.username);
  res.json({ ok: true });
});

router.patch('/users/:id/password', auth, supervisorOnly, (req, res) => {
  const { new_password } = req.body;
  if (!new_password || new_password.length < 6) return res.status(400).json({ error: 'Password minimal 6 karakter' });

  const user = db().query('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });

  const hash = Bun.password.hashSync(new_password, { algorithm: 'bcrypt', cost: 10 });
  db().query('UPDATE users SET password = ?, token_version = token_version + 1 WHERE id = ?').run(hash, req.params.id);
  logAudit(req.user.username, 'reset_password', user.username);

  db().query('INSERT INTO notifications (recipient, title, message) VALUES (?, ?, ?)').run(
    user.username, 'Password Direset', 'Password Anda telah direset oleh Supervisor. Login dengan password baru.'
  );

  res.json({ ok: true });
});

router.patch('/users/:id/active', auth, supervisorOnly, (req, res) => {
  const user = db().query('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });

  const newVal = user.active ? 0 : 1;
  db().query('UPDATE users SET active = ? WHERE id = ?').run(newVal, req.params.id);
  logAudit(req.user.username, newVal ? 'activate_user' : 'deactivate_user', user.username);
  res.json({ active: newVal });
});

// ── ATTENDANCE ──

router.get('/attendance', auth, adminOrSupervisor, (req, res) => {
  const { month, year } = req.query;
  let sql = `SELECT a.*, u.username, u.name, u.role FROM attendance a JOIN users u ON a.user_id = u.id`;
  const params = [];
  if (month && year) {
    sql += ` WHERE strftime('%m', a.date) = ? AND strftime('%Y', a.date) = ?`;
    params.push(String(month).padStart(2, '0'), year);
  }
  sql += ` ORDER BY a.date DESC, u.name`;
  res.json(db().query(sql).all(...params));
});

router.get('/attendance/my', auth, (req, res) => {
  const rows = db().query('SELECT * FROM attendance WHERE user_id = ? ORDER BY date DESC LIMIT 30').all(req.user.id);
  res.json(rows);
});

router.get('/attendance/today', auth, adminOrSupervisor, (req, res) => {
  const today = new Date().toISOString().split('T')[0];
  const rows = db().query(`
    SELECT a.*, u.username, u.name, u.role FROM attendance a
    JOIN users u ON a.user_id = u.id WHERE a.date = ? ORDER BY u.name
  `).all(today);
  res.json(rows);
});

router.post('/notifications/custom', auth, supervisorOnly, (req, res) => {
  const { userId, title, message } = req.body;
  if (!userId || !title || !message) return res.status(400).json({ error: 'userId, title, message diperlukan' });

  const user = db().query('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user) return res.status(404).json({ error: 'User tidak ditemukan' });

  db().query('INSERT INTO notifications (recipient, title, message) VALUES (?, ?, ?)').run(user.username, title, message);
  res.json({ ok: true, message: 'Notifikasi terkirim ke ' + user.username });
});

// ── ATTENDANCE WITH GPS ──

router.post('/attendance/checkin', auth, (req, res) => {
  const today = new Date().toISOString().split('T')[0];
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const wh = getWorkHours();
  const [whInH, whInM] = wh.check_in.split(':').map(Number);

  const existing = db().query('SELECT * FROM attendance WHERE user_id = ? AND date = ?').get(req.user.id, today);
  if (existing && existing.check_in) return res.status(400).json({ error: 'Sudah check-in hari ini' });

  const { latitude, longitude } = req.body || {};
  const gpsLat = latitude != null ? latitude : null;
  const gpsLng = longitude != null ? longitude : null;

  // GPS radius validation
  if (gpsLat != null && gpsLng != null) {
    const validation = validateOfficeRadius(gpsLat, gpsLng);
    if (!validation.valid) {
      return res.status(403).json({
        error: `Anda berada ${validation.distance}m dari kantor. Maksimal ${validation.radius}m dari "${validation.office_name}"`,
        distance: validation.distance,
        radius: validation.radius
      });
    }
  }

  const h = now.getHours();
  const m = now.getMinutes();
  const status = (h > whInH || (h === whInH && m > whInM + wh.late_tolerance)) ? 'telat' : 'hadir';

  if (existing) {
    db().query('UPDATE attendance SET check_in = ?, status = ?, gps_lat = ?, gps_lng = ? WHERE id = ?').run(time, status, gpsLat, gpsLng, existing.id);
  } else {
    db().query('INSERT INTO attendance (user_id, date, check_in, status, gps_lat, gps_lng) VALUES (?, ?, ?, ?, ?, ?)').run(req.user.id, today, time, status, gpsLat, gpsLng);
  }

  if (status === 'telat') {
    const lateMin = (h - whInH) * 60 + m - (whInM + wh.late_tolerance);
    db().query('INSERT INTO notifications (recipient, title, message) VALUES (?, ?, ?)').run(
      'supervisor', `${req.user.name} terlambat ${lateMin} menit`, `Check-in: ${time} (jam masuk: ${wh.check_in})`
    );
  }

  res.json({ check_in: time, status, gps: gpsLat != null ? { lat: gpsLat, lng: gpsLng } : null });
});

router.post('/attendance/checkout', auth, (req, res) => {
  const today = new Date().toISOString().split('T')[0];
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const wh = getWorkHours();
  const [whOutH, whOutM] = wh.check_out.split(':').map(Number);

  const record = db().query('SELECT * FROM attendance WHERE user_id = ? AND date = ?').get(req.user.id, today);
  if (!record || !record.check_in) return res.status(400).json({ error: 'Belum check-in hari ini' });
  if (record.check_out) return res.status(400).json({ error: 'Sudah check-out hari ini' });

  const { latitude, longitude } = req.body || {};
  const gpsLat = latitude != null ? latitude : null;
  const gpsLng = longitude != null ? longitude : null;

  if (gpsLat != null && gpsLng != null) {
    const validation = validateOfficeRadius(gpsLat, gpsLng);
    if (!validation.valid) {
      return res.status(403).json({
        error: `Anda berada ${validation.distance}m dari kantor. Maksimal ${validation.radius}m dari "${validation.office_name}"`,
        distance: validation.distance,
        radius: validation.radius
      });
    }
  }

  const [inH, inM] = record.check_in.split(':').map(Number);
  const outH = now.getHours();
  const outM = now.getMinutes();
  const totalMin = (outH * 60 + outM) - (inH * 60 + inM);
  const totalH = Math.floor(totalMin / 60);
  const totalMm = totalMin % 60;
  const overtimeMin = Math.max(0, (outH * 60 + outM) - (whOutH * 60 + whOutM));
  const overtimeH = Math.floor(overtimeMin / 60);
  const totalStr = `${totalH}j ${totalMm}m`;
  const otStr = overtimeH > 0 ? `${overtimeH} jam` : '0';

  db().query('UPDATE attendance SET check_out = ?, total_hours = ?, overtime_hours = ? WHERE id = ?').run(time, totalStr, otStr, record.id);

  if (overtimeH > 0) {
    db().query('INSERT INTO notifications (recipient, title, message) VALUES (?, ?, ?)').run(
      'supervisor', `${req.user.name} lembur ${overtimeH} jam`, `Check-out: ${time} (jam selesai: ${wh.check_out})`
    );
  }

  res.json({ check_out: time, total_hours: totalStr, overtime_hours: otStr, gps: gpsLat != null ? { lat: gpsLat, lng: gpsLng } : null });
});

// ── TODOS ──

router.get('/todos', auth, (req, res) => {
  let rows;
  if (req.user.role === 'supervisor' || req.user.is_admin) {
    rows = db().query(`SELECT t.*, u.name as user_name FROM todos t JOIN users u ON t.user_id = u.id ORDER BY t.completed ASC, t.created_at DESC`).all();
  } else {
    rows = db().query(`SELECT t.*, u.name as user_name FROM todos t JOIN users u ON t.user_id = u.id WHERE t.user_id = ? ORDER BY t.completed ASC, t.created_at DESC`).all(req.user.id);
  }
  res.json(rows);
});

router.post('/todos', auth, (req, res) => {
  const { title, description } = req.body;
  if (!title) return res.status(400).json({ error: 'Title required' });
  const result = db().query('INSERT INTO todos (user_id, title, description) VALUES (?, ?, ?)').run(req.user.id, title, description || '');
  res.json({ id: result.lastInsertRowid });
});

router.post('/todos/:id/upload', auth, upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  const buf = require('fs').readFileSync(req.file.path);
  if (!isValidImage(buf)) {
    require('fs').unlinkSync(req.file.path);
    return res.status(400).json({ error: 'File bukan gambar valid (JPEG/PNG/GIF/WebP)' });
  }

  const todo = db().query('SELECT * FROM todos WHERE id = ?').get(req.params.id);
  if (!todo) return res.status(404).json({ error: 'Not found' });
  if (todo.user_id !== req.user.id && req.user.role !== 'supervisor' && !req.user.is_admin) {
    return res.status(403).json({ error: 'Access denied' });
  }
  db().query('UPDATE todos SET image = ? WHERE id = ?').run(req.file.filename, req.params.id);
  res.json({ image: req.file.filename });
});

router.patch('/todos/:id', auth, (req, res) => {
  const todo = db().query('SELECT * FROM todos WHERE id = ?').get(req.params.id);
  if (!todo) return res.status(404).json({ error: 'Not found' });
  if (todo.user_id !== req.user.id && req.user.role !== 'supervisor' && !req.user.is_admin) {
    return res.status(403).json({ error: 'Access denied' });
  }
  const completed = req.body.completed !== undefined ? (req.body.completed ? 1 : 0) : (todo.completed ? 0 : 1);
  db().query('UPDATE todos SET completed = ? WHERE id = ?').run(completed, req.params.id);
  res.json({ completed });
});

router.delete('/todos/:id', auth, (req, res) => {
  const todo = db().query('SELECT * FROM todos WHERE id = ?').get(req.params.id);
  if (!todo) return res.status(404).json({ error: 'Not found' });
  if (todo.user_id !== req.user.id && req.user.role !== 'supervisor' && !req.user.is_admin) {
    return res.status(403).json({ error: 'Access denied' });
  }
  db().query('DELETE FROM todos WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

router.delete('/todos', auth, (req, res) => {
  if (req.user.role === 'supervisor' || req.user.is_admin) {
    db().query('DELETE FROM todos WHERE completed = 1').run();
  } else {
    db().query('DELETE FROM todos WHERE user_id = ? AND completed = 1').run(req.user.id);
  }
  res.json({ ok: true });
});

// ── LEAVE ──

router.get('/leave', auth, (req, res) => {
  let rows;
  if (req.user.role === 'supervisor' || req.user.is_admin) {
    rows = db().query(`SELECT l.*, u.username, u.name FROM leave_requests l JOIN users u ON l.user_id = u.id ORDER BY l.created_at DESC`).all();
  } else {
    rows = db().query(`SELECT l.*, u.username, u.name FROM leave_requests l JOIN users u ON l.user_id = u.id WHERE l.user_id = ? ORDER BY l.created_at DESC`).all(req.user.id);
  }
  res.json(rows);
});

router.post('/leave', auth, (req, res) => {
  const { type, start_date, end_date, reason } = req.body;
  if (!type || !start_date || !end_date) return res.status(400).json({ error: 'Type, start_date, end_date required' });

  const result = db().query('INSERT INTO leave_requests (user_id, type, start_date, end_date, reason) VALUES (?, ?, ?, ?, ?)').run(req.user.id, type, start_date, end_date, reason || '');

  db().query('INSERT INTO notifications (recipient, title, message) VALUES (?, ?, ?)').run(
    'supervisor', `Pengajuan ${type} baru`, `Dari: ${req.user.name} (${reason || '-'})`
  );

  res.json({ id: result.lastInsertRowid, status: 'pending' });
});

router.patch('/leave/:id', auth, adminOrSupervisor, (req, res) => {
  const { status } = req.body;
  if (!['approved', 'rejected', 'pending'].includes(status)) return res.status(400).json({ error: 'Invalid status' });

  const leave = db().query('SELECT l.*, u.username FROM leave_requests l JOIN users u ON l.user_id = u.id WHERE l.id = ?').get(req.params.id);
  if (!leave) return res.status(404).json({ error: 'Not found' });

  db().query('UPDATE leave_requests SET status = ? WHERE id = ?').run(status, req.params.id);

  if (status === 'approved') {
    // ponytail: iterate date range, INSERT OR IGNORE to preserve check-in/out data
    const start = new Date(leave.start_date);
    const end = new Date(leave.end_date);
    const insert = db().query('INSERT OR IGNORE INTO attendance (user_id, date, status) VALUES (?, ?, ?)');
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      insert.run(leave.user_id, d.toISOString().split('T')[0], leave.type.toLowerCase());
    }
  }

  db().query('INSERT INTO notifications (recipient, title, message) VALUES (?, ?, ?)').run(
    leave.username, `Pengajuan ${leave.type} ${status === 'approved' ? 'Disetujui' : 'Ditolak'}`, `Status: ${status}`
  );

  res.json({ status });
});

// ── QUESTS ──

router.get('/quests', auth, (req, res) => {
  let rows;
  if (req.user.role === 'supervisor' || req.user.is_admin) {
    rows = db().query(`SELECT q.*, u.username, u.name as assigned_name FROM quests q JOIN users u ON q.assigned_to = u.id ORDER BY q.created_at DESC`).all();
  } else {
    rows = db().query(`SELECT q.*, u.username, u.name as assigned_name FROM quests q JOIN users u ON q.assigned_to = u.id WHERE q.assigned_to = ? ORDER BY q.created_at DESC`).all(req.user.id);
  }
  res.json(rows);
});

router.post('/quests', auth, adminOrSupervisor, (req, res) => {
  const { title, description, assigned_to, deadline } = req.body;
  if (!title || !assigned_to) return res.status(400).json({ error: 'Title and assigned_to required' });

  const target = db().query('SELECT username FROM users WHERE id = ?').get(assigned_to);
  const result = db().query('INSERT INTO quests (title, description, assigned_to, deadline) VALUES (?, ?, ?, ?)').run(title, description || '', assigned_to, deadline || null);

  db().query('INSERT INTO notifications (recipient, title, message) VALUES (?, ?, ?)').run(
    target ? target.username : '', 'Quest Baru Ditugaskan', `${title} (Deadline: ${deadline || '-'})`
  );

  res.json({ id: result.lastInsertRowid });
});

router.put('/quests/:id', auth, adminOrSupervisor, (req, res) => {
  const { status, feedback } = req.body;
  const quest = db().query('SELECT q.*, u.username FROM quests q JOIN users u ON q.assigned_to = u.id WHERE q.id = ?').get(req.params.id);
  if (!quest) return res.status(404).json({ error: 'Not found' });

  db().query('UPDATE quests SET status = ?, feedback = ? WHERE id = ?').run(status || quest.status, feedback || quest.feedback, req.params.id);

  db().query('INSERT INTO notifications (recipient, title, message) VALUES (?, ?, ?)').run(
    quest.username, 'Feedback Quest Baru', `Status quest "${quest.title}" diupdate`
  );

  res.json({ status, feedback });
});

router.post('/quests/:id/upload', auth, upload.single('photo'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  // ponytail: magic bytes check after save, delete if invalid
  const buf = require('fs').readFileSync(req.file.path);
  if (!isValidImage(buf)) {
    require('fs').unlinkSync(req.file.path);
    return res.status(400).json({ error: 'File bukan gambar valid (JPEG/PNG/GIF/WebP)' });
  }

  const quest = db().query('SELECT * FROM quests WHERE id = ? AND assigned_to = ?').get(req.params.id, req.user.id);
  if (!quest) return res.status(404).json({ error: 'Not found' });

  db().query('UPDATE quests SET photo_count = photo_count + 1 WHERE id = ?').run(req.params.id);
  res.json({ filename: req.file.filename, photo_count: quest.photo_count + 1 });
});

// ── SCHEDULES ──

router.get('/schedules', auth, (req, res) => {
  const rows = db().query(`
    SELECT s.*, u.username, u.name as host_name FROM schedules s
    JOIN users u ON s.host_id = u.id ORDER BY s.date DESC, s.session_number
  `).all();
  res.json(rows);
});

router.post('/schedules', auth, adminOrSupervisor, (req, res) => {
  const { host_id, session_number, date } = req.body;
  if (!host_id || !session_number || !date) return res.status(400).json({ error: 'host_id, session_number, date required' });

  const time_range = session_number == 1 ? '09:00 - 12:00' : '13:00 - 16:00';
  const host = db().query('SELECT username FROM users WHERE id = ?').get(host_id);
  const result = db().query('INSERT INTO schedules (host_id, session_number, date, time_range) VALUES (?, ?, ?, ?)').run(host_id, session_number, date, time_range);

  db().query('INSERT INTO notifications (recipient, title, message) VALUES (?, ?, ?)').run(
    host ? host.username : '', 'Jadwal Live Baru', `Sesi ${session_number} pada ${date} (${time_range})`
  );

  res.json({ id: result.lastInsertRowid });
});

router.put('/schedules/:id', auth, adminOrSupervisor, (req, res) => {
  const { host_id, session_number, date, status } = req.body;
  const sched = db().query('SELECT * FROM schedules WHERE id = ?').get(req.params.id);
  if (!sched) return res.status(404).json({ error: 'Not found' });

  const time_range = (session_number || sched.session_number) == 1 ? '09:00 - 12:00' : '13:00 - 16:00';
  db().query('UPDATE schedules SET host_id = ?, session_number = ?, date = ?, time_range = ?, status = ? WHERE id = ?').run(
    host_id || sched.host_id, session_number || sched.session_number, date || sched.date, time_range, status || sched.status, req.params.id
  );
  res.json({ ok: true });
});

// ── SESSION LOGS ──

router.post('/session-log', auth, (req, res) => {
  const { schedule_id, session_number, action } = req.body;
  if (!session_number || !action) return res.status(400).json({ error: 'session_number and action required' });

  db().query('INSERT INTO session_logs (user_id, schedule_id, session_number, action) VALUES (?, ?, ?, ?)').run(req.user.id, schedule_id || null, session_number, action);
  res.json({ ok: true });
});

router.get('/session-logs', auth, (req, res) => {
  const rows = db().query(`
    SELECT sl.*, u.username, u.name FROM session_logs sl
    JOIN users u ON sl.user_id = u.id WHERE sl.user_id = ? ORDER BY sl.timestamp DESC LIMIT 30
  `).all(req.user.id);
  res.json(rows);
});

// ── NOTIFICATIONS ──

router.get('/notifications', auth, (req, res) => {
  const rows = db().query(`
    SELECT * FROM notifications WHERE recipient = ? OR recipient = ? OR recipient = 'all'
    ORDER BY created_at DESC LIMIT 50
  `).all(req.user.username, req.user.role);
  res.json(rows);
});

router.patch('/notifications/read', auth, (req, res) => {
  db().query(`UPDATE notifications SET unread = 0 WHERE (recipient = ? OR recipient = ? OR recipient = 'all') AND unread = 1`).run(req.user.username, req.user.role);
  res.json({ ok: true });
});

router.delete('/notifications', auth, (req, res) => {
  db().query(`DELETE FROM notifications WHERE recipient = ? OR recipient = ? OR recipient = 'all'`).run(req.user.username, req.user.role);
  res.json({ ok: true });
});

// ── DASHBOARD ──

router.get('/dashboard', auth, adminOrSupervisor, (req, res) => {
  const today = new Date().toISOString().split('T')[0];
  const { month, year } = req.query;
  const m = month || String(new Date().getMonth() + 1).padStart(2, '0');
  const y = year || String(new Date().getFullYear());

  const totalUsers = db().query('SELECT COUNT(*) as c FROM users WHERE active = 1 AND role != ?').get('supervisor').c;
  const presentToday = db().query('SELECT COUNT(*) as c FROM attendance WHERE date = ? AND status IN (?, ?)').get(today, 'hadir', 'telat').c;
  const lateToday = db().query('SELECT COUNT(*) as c FROM attendance WHERE date = ? AND status = ?').get(today, 'telat').c;
  const pendingLeave = db().query('SELECT COUNT(*) as c FROM leave_requests WHERE status = ?').get('pending').c;

  const monthAttendance = db().query(`
    SELECT a.date, a.status, u.username FROM attendance a
    JOIN users u ON a.user_id = u.id
    WHERE strftime('%m', a.date) = ? AND strftime('%Y', a.date) = ?
  `).all(m, y);

  const todayLive = db().query(`
    SELECT a.*, u.username, u.name, u.role FROM attendance a
    JOIN users u ON a.user_id = u.id WHERE a.date = ? ORDER BY u.name
  `).all(today);

  const monthStats = db().query(`
    SELECT status, COUNT(*) as count FROM attendance
    WHERE strftime('%m', date) = ? AND strftime('%Y', date) = ?
    GROUP BY status
  `).all(m, y);

  const attendanceDays = db().query(`
    SELECT COUNT(DISTINCT date) as days FROM attendance
    WHERE strftime('%m', date) = ? AND strftime('%Y', date) = ?
  `).get(m, y).days;

  res.json({
    total_users: totalUsers,
    present_today: presentToday,
    late_today: lateToday,
    pending_leave: pendingLeave,
    month_attendance: monthAttendance,
    today_live: todayLive,
    month_stats: monthStats,
    attendance_days: attendanceDays
  });
});

// ── TELAT ──

router.get('/telat', auth, adminOrSupervisor, (req, res) => {
  const today = new Date().toISOString().split('T')[0];
  const wh = getWorkHours();
  const [whInH, whInM] = wh.check_in.split(':').map(Number);

  const rows = db().query(`
    SELECT a.*, u.username, u.name FROM attendance a
    JOIN users u ON a.user_id = u.id WHERE a.date = ? AND a.status = 'telat' ORDER BY a.check_in
  `).all(today);

  const result = rows.map(r => {
    const [h, m] = (r.check_in || wh.check_in).split(':').map(Number);
    const lateMin = Math.max(0, (h - whInH) * 60 + m - wh.late_tolerance);
    return { ...r, late_minutes: lateMin };
  });

  res.json(result);
});

// ── WORK HOURS ──

function getWorkHours() {
  const row = db().query('SELECT * FROM work_hours WHERE id = 1').get();
  if (row) return row;
  db().run("INSERT OR IGNORE INTO work_hours (id, check_in, check_out, late_tolerance) VALUES (1, '09:00', '17:00', 5)");
  return db().query('SELECT * FROM work_hours WHERE id = 1').get();
}

router.get('/work-hours', auth, (req, res) => {
  res.json(getWorkHours());
});

router.put('/work-hours', auth, supervisorOnly, (req, res) => {
  const { check_in, check_out, late_tolerance } = req.body;
  if (!check_in || !check_out) return res.status(400).json({ error: 'check_in dan check_out wajib diisi' });

  const tol = parseInt(late_tolerance) || 5;
  db().run("UPDATE work_hours SET check_in = ?, check_out = ?, late_tolerance = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1", check_in, check_out, tol);
  logAudit(req.user.username, 'update_work_hours', null, `${check_in}-${check_out} toleransi ${tol}m`);

  res.json(getWorkHours());
});

// ── OFFICE LOCATION (GPS GEOFENCE) ──

function calculateDistance(lat1, lng1, lat2, lng2) {
  const R = 6371e3;
  const toRad = x => x * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getOfficeLocation() {
  const row = db().query('SELECT * FROM office_location WHERE id = 1').get();
  if (row) return row;
  db().query("INSERT OR IGNORE INTO office_location (id, name, latitude, longitude, radius_meters) VALUES (1, 'Kantor Pusat', 0, 0, 100)").run();
  return db().query('SELECT * FROM office_location WHERE id = 1').get();
}

function validateOfficeRadius(lat, lng) {
  const office = getOfficeLocation();
  if (!office || (office.latitude === 0 && office.longitude === 0)) return { valid: true, distance: null };
  const distance = calculateDistance(lat, lng, office.latitude, office.longitude);
  return {
    valid: distance <= office.radius_meters,
    distance: Math.round(distance),
    radius: office.radius_meters,
    office_name: office.name
  };
}

router.get('/office-location', auth, (req, res) => {
  res.json(getOfficeLocation());
});

router.put('/office-location', auth, supervisorOnly, (req, res) => {
  const { name, latitude, longitude, radius_meters } = req.body;
  if (latitude == null || longitude == null) return res.status(400).json({ error: 'latitude dan longitude wajib diisi' });

  const officeName = name || 'Kantor Pusat';
  const lat = parseFloat(latitude);
  const lng = parseFloat(longitude);
  const radius = parseInt(radius_meters) || 100;

  db().query("UPDATE office_location SET name = ?, latitude = ?, longitude = ?, radius_meters = ? WHERE id = 1").run(officeName, lat, lng, radius);
  logAudit(req.user.username, 'update_office_location', null, `${officeName} (${lat},${lng}) r=${radius}m`);

  res.json(getOfficeLocation());
});

router.post('/location/check', auth, (req, res) => {
  const { latitude, longitude } = req.body || {};
  if (latitude == null || longitude == null) return res.status(400).json({ error: 'latitude dan longitude wajib diisi' });

  const validation = validateOfficeRadius(latitude, longitude);
  const office = getOfficeLocation();

  res.json({
    valid: validation.valid,
    distance: validation.distance,
    radius: office.radius_meters,
    office_name: office.name,
    office_lat: office.latitude,
    office_lng: office.longitude,
    message: validation.valid
      ? `Anda ${validation.distance}m dari kantor "${office.name}" — dalam radius ${office.radius_meters}m`
      : `Anda ${validation.distance}m dari kantor "${office.name}" — DI LUAR radius ${office.radius_meters}m`
  });
});

// ── AUDIT LOG ──

router.get('/audit-log', auth, supervisorOnly, (req, res) => {
  const rows = db().query('SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 100').all();
  res.json(rows);
});

module.exports = router;
