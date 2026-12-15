#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail

ROOT="$HOME/creator-saathi"
cd "$ROOT"

echo "======================================"
echo " CREATOR SAATHI - STEP 8 MASTER REPAIR"
echo "======================================"

mkdir -p database/migrations database/backups server/src/config logs

# Node SQLite support check
node -e "require('node:sqlite').DatabaseSync" || {
  echo "ERROR: Node built-in SQLite unavailable."
  exit 1
}

# Preserve existing non-empty files
for f in server/src/config/database.js database/schema.sql; do
  if [ -s "$f" ]; then
    cp "$f" "database/backups/$(basename "$f").step8-backup"
    echo "Backup created: $f"
  fi
done

# Write schema only if missing or empty
if [ ! -s database/schema.sql ]; then
cat > database/schema.sql <<'SQL'
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 email TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'user',
 status TEXT NOT NULL DEFAULT 'active',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS creator_profiles (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
 display_name TEXT NOT NULL,
 bio TEXT DEFAULT '',
 avatar_url TEXT DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS posts (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 title TEXT NOT NULL,
 content TEXT DEFAULT '',
 status TEXT NOT NULL DEFAULT 'draft',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS follows (
 follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 following_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(follower_id, following_id)
);

CREATE TABLE IF NOT EXISTS comments (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 content TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payments (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL REFERENCES users(id),
 amount_minor INTEGER NOT NULL,
 currency TEXT NOT NULL,
 provider TEXT,
 provider_reference TEXT UNIQUE,
 status TEXT NOT NULL DEFAULT 'pending',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS referrals (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 referrer_id INTEGER NOT NULL REFERENCES users(id),
 referred_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
 commission_minor INTEGER NOT NULL DEFAULT 0,
 status TEXT NOT NULL DEFAULT 'pending',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 admin_user_id INTEGER REFERENCES users(id),
 action TEXT NOT NULL,
 details TEXT DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_posts_user ON posts(user_id);
CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id);
SQL
fi

# Create database connection module only if empty
if [ ! -s server/src/config/database.js ]; then
cat > server/src/config/database.js <<'JS'
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const root = path.resolve(__dirname, '../../../..');
const dbPath = process.env.DB_PATH ||
  path.join(root, 'database', 'creator-saathi.sqlite');

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA busy_timeout = 5000;');

const schemaPath = path.join(root, 'database', 'schema.sql');
db.exec(fs.readFileSync(schemaPath, 'utf8'));

module.exports = {
  db,
  dbPath,
  query(sql, params = []) {
    return db.prepare(sql).all(...params);
  },
  get(sql, params = []) {
    return db.prepare(sql).get(...params);
  },
  run(sql, params = []) {
    return db.prepare(sql).run(...params);
  },
  close() {
    db.close();
  }
};
JS
fi

echo
echo "===== SQLITE CONNECTION TEST ====="

node <<'NODE'
const database = require('./server/src/config/database');
const result = database.get('SELECT 1 AS healthy');
const tables = database.query(
  "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
);
if (result.healthy !== 1) throw new Error('SQLite test failed');
console.log('SQLite connection: PASS');
console.log('Database:', database.dbPath);
console.log('Tables:', tables.map(t => t.name).join(', '));
database.close();
NODE

echo
echo "===== FILE VERIFICATION ====="
wc -c database/schema.sql server/src/config/database.js
ls -lh database/creator-saathi.sqlite

echo
echo "===== STEP 8 DATABASE SETUP FINISHED ====="
echo "Existing backend process was not stopped."
