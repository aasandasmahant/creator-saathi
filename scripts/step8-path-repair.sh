#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail

cd "$HOME/creator-saathi"
ROOT="$(pwd)"

echo "===== CREATOR SAATHI STEP 8 PATH REPAIR ====="

mkdir -p database database/backups

# Fix database module with absolute project-root path
cat > server/src/config/database.js <<'JS'
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const root = path.resolve(__dirname, '../../..');
const dbPath = process.env.DB_PATH ||
  path.join(root, 'database', 'creator-saathi.sqlite');

const schemaPath = path.join(root, 'database', 'schema.sql');

if (!fs.existsSync(schemaPath)) {
  throw new Error('Database schema missing: ' + schemaPath);
}

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA foreign_keys = ON');
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA busy_timeout = 5000');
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

echo
echo "===== SQLITE TEST ====="

node <<'NODE'
const database = require('./server/src/config/database');
const result = database.get('SELECT 1 AS healthy');
const tables = database.query(
  "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
);

if (result.healthy !== 1) throw new Error('SQLite test failed');

console.log('SQLite connection: PASS');
console.log('Database path:', database.dbPath);
console.log('Tables:', tables.map(t => t.name).join(', '));
database.close();
NODE

echo
echo "===== FINAL FILE CHECK ====="
ls -lh database/schema.sql
ls -lh database/creator-saathi.sqlite
wc -c server/src/config/database.js

echo
echo "===== STEP 8 PATH REPAIR COMPLETE ====="
