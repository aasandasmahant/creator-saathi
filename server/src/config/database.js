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
