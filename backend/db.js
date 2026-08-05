const { Database } = require('bun:sqlite');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'database', 'absenku.db');

let db;

function getDb() {
  if (!db) {
    db = new Database(DB_PATH);
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA foreign_keys = ON');
  }
  return db;
}

function initDb() {
  const db = getDb();
  const schema = fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sql'), 'utf8');
  db.exec(schema);
  // ponytail: add profile columns if missing (migration for existing DB)
  const cols = db.query("PRAGMA table_info(users)").all().map(c => c.name);
  if (!cols.includes('phone')) db.exec("ALTER TABLE users ADD COLUMN phone TEXT DEFAULT ''");
  if (!cols.includes('email')) db.exec("ALTER TABLE users ADD COLUMN email TEXT DEFAULT ''");
  if (!cols.includes('biodata')) db.exec("ALTER TABLE users ADD COLUMN biodata TEXT DEFAULT ''");
  // ponytail: add todo image column + remove assigned_by if missing
  const todoCols = db.query("PRAGMA table_info(todos)").all().map(c => c.name);
  if (!todoCols.includes('image')) db.exec("ALTER TABLE todos ADD COLUMN image TEXT DEFAULT ''");
  // ponytail: add token_version column for session revocation
  if (!cols.includes('token_version')) db.exec("ALTER TABLE users ADD COLUMN token_version INTEGER DEFAULT 0");
  return db;
}

module.exports = { getDb, initDb };
