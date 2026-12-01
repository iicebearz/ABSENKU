#!/usr/bin/env bun
// Usage: bun run seed.js <username> <password> <name>
//        bun run seed.js --reset    ← delete all non-supervisor users, reset supervisor password
// Default password: Garuda123*

const { Database } = require('bun:sqlite');
const path = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'database', 'absenku.db');
const [,, flag, arg2, arg3] = process.argv;

const DEFAULT_PASS = 'Garuda123*';

const db = new Database(DB_PATH);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

const fs = require('fs');
const schema = fs.readFileSync(path.join(__dirname, 'database', 'schema.sql'), 'utf8');
db.exec(schema);

if (flag === '--reset') {
  // ponytail: delete all non-supervisor users + reset supervisor password
  const nonSuper = db.query("SELECT id, username FROM users WHERE role != 'supervisor'").all();
  db.exec('BEGIN');
  try {
    for (const u of nonSuper) {
      db.query('DELETE FROM session_logs WHERE user_id = ?').run(u.id);
      db.query('DELETE FROM quests WHERE assigned_to = ?').run(u.id);
      db.query('DELETE FROM leave_requests WHERE user_id = ?').run(u.id);
      db.query('DELETE FROM attendance WHERE user_id = ?').run(u.id);
      db.query('DELETE FROM schedules WHERE host_id = ?').run(u.id);
      db.query('DELETE FROM notifications WHERE recipient = ?').run(u.username);
      db.query('DELETE FROM todos WHERE user_id = ?').run(u.id);
      db.query('DELETE FROM users WHERE id = ?').run(u.id);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  const hash = Bun.password.hashSync(DEFAULT_PASS, { algorithm: 'bcrypt', cost: 10 });
  db.query("UPDATE users SET password = ?, token_version = token_version + 1 WHERE role = 'supervisor'").run(hash);
  console.log('Reset selesai. Hanya supervisor tersisa.');
  console.log(`Login: http://localhost:${process.env.PORT || 3000}`);
  process.exit(0);
}

const user = flag || 'supervisor';
const pass = arg2 || DEFAULT_PASS;
const userName = arg3 || 'Supervisor';

if (pass.length < 6) {
  console.error('Password minimal 6 karakter');
  process.exit(1);
}

const exists = db.query('SELECT id FROM users WHERE username = ?').get(user);
if (exists) {
  const hash = Bun.password.hashSync(pass, { algorithm: 'bcrypt', cost: 10 });
  db.query('UPDATE users SET password = ?, token_version = token_version + 1 WHERE username = ?').run(hash, user);
  console.log(`Password "${user}" berhasil diupdate.`);
  console.log(`Login: http://localhost:${process.env.PORT || 3000}`);
} else {
  const hash = Bun.password.hashSync(pass, { algorithm: 'bcrypt', cost: 10 });
  db.query('INSERT INTO users (username, password, name, role, is_admin, active) VALUES (?, ?, ?, ?, ?, ?)').run(
    user, hash, userName, 'supervisor', 0, 1
  );
  console.log(`Akun supervisor "${user}" berhasil dibuat`);
  console.log(`Login: http://localhost:${process.env.PORT || 3000}`);
}
