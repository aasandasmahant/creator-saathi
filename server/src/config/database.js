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

// Step 14 backward-compatible notification archive migration.
const notificationColumns = db.prepare('PRAGMA table_info(notifications)').all();
if (!notificationColumns.some(column => column.name === 'archived_at')) {
  db.exec('ALTER TABLE notifications ADD COLUMN archived_at TEXT');
}
db.exec(`CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK(category IN ('follow','comment','message','brand_application','system')),
  in_app_enabled INTEGER NOT NULL DEFAULT 1 CHECK(in_app_enabled IN (0,1)),
  email_enabled INTEGER NOT NULL DEFAULT 0 CHECK(email_enabled IN (0,1)),
  push_enabled INTEGER NOT NULL DEFAULT 0 CHECK(push_enabled IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(user_id,category)
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_notifications_inbox ON notifications(user_id,archived_at,read_at,id)');

// Backward-compatible migration for databases created before creator profile updates.
const creatorProfileColumns = db.prepare('PRAGMA table_info(creator_profiles)').all();
if (!creatorProfileColumns.some(column => column.name === 'updated_at')) {
  db.exec('ALTER TABLE creator_profiles ADD COLUMN updated_at TEXT');
  db.exec('UPDATE creator_profiles SET updated_at = created_at WHERE updated_at IS NULL');
}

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

// Step 3: persistent authentication rate-limit buckets survive server restarts.
db.exec(`CREATE TABLE IF NOT EXISTS auth_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  hit_count INTEGER NOT NULL CHECK(hit_count > 0),
  reset_at INTEGER NOT NULL
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_reset ON auth_rate_limits(reset_at)');

// Step 3 security: persist revoked access-token fingerprints until their expiry.
db.exec(`CREATE TABLE IF NOT EXISTS revoked_access_tokens (
  token_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  revoked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_revoked_access_tokens_expiry ON revoked_access_tokens(expires_at)');
