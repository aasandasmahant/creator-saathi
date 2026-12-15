const fs = require('fs');
const path = require('path');

const root = process.cwd();
const dbFile = path.join(root, 'server/src/config/database.js');

console.log('\n[1/6] Checking required files');

for (const file of [
  'database/schema.sql',
  'database/creator-saathi.sqlite',
  'server/src/config/database.js',
  'server/src/server.js',
  'server/src/app.js'
]) {
  const full = path.join(root, file);
  if (!fs.existsSync(full)) {
    console.log('FAIL: Missing ' + file);
    process.exitCode = 1;
  } else {
    console.log('PASS: ' + file + ' (' + fs.statSync(full).size + ' bytes)');
  }
}

if (process.exitCode) process.exit(1);

console.log('\n[2/6] Checking schema');
const schema = fs.readFileSync(
  path.join(root, 'database/schema.sql'), 'utf8'
);
if (!schema.trim()) {
  console.log('FAIL: schema.sql is empty');
  process.exit(1);
}
console.log('PASS: Schema is not empty');

console.log('\n[3/6] Loading database module');
let database;
try {
  database = require(dbFile);
  console.log('PASS: Database module loaded');
  console.log('Exports:', Object.keys(database).join(', '));
} catch (error) {
  console.error('FAIL: Database module:', error.message);
  process.exit(1);
}

console.log('\n[4/6] Testing SQLite read and tables');
try {
  const result = database.get('SELECT 1 AS healthy');
  if (!result || result.healthy !== 1) throw new Error('SELECT test failed');

  console.log('PASS: SQLite read query');

  const tables = database.query(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
  );

  console.log('Database tables:');
  for (const table of tables) console.log(' - ' + table.name);

  if (!tables.length) throw new Error('No application tables found');
  console.log('PASS: Application tables found');
} catch (error) {
  console.error('FAIL: Database query:', error.message);
  process.exitCode = 1;
}

try {
  if (database.close) database.close();
} catch (error) {
  console.log('Database close warning:', error.message);
}

console.log('\n[5/6] Checking backend database integration');
const sourceFiles = [];
function scan(dir) {
  if (!fs.existsSync(dir)) return;
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, item.name);
    if (item.isDirectory()) scan(full);
    else if (/\.(js|cjs|mjs)$/.test(item.name)) sourceFiles.push(full);
  }
}
scan(path.join(root, 'server/src'));

const matches = [];
for (const file of sourceFiles) {
  if (file === dbFile) continue;
  const content = fs.readFileSync(file, 'utf8');
  if (/config\/database|require\(.*database|from\s+['"].*database/.test(content)) {
    matches.push(path.relative(root, file));
  }
}

if (matches.length) {
  console.log('Database references found:');
  matches.forEach(file => console.log(' - ' + file));
  console.log('PASS: Backend references database module');
} else {
  console.log('WARNING: No database import/reference found in backend source');
}

console.log('\n[6/6] Backend health endpoint');
const { execFileSync } = require('child_process');
try {
  const output = execFileSync('curl', [
    '-fsS', '--max-time', '5',
    'http://127.0.0.1:5000/api/health'
  ], { encoding: 'utf8' });
  console.log('PASS: Backend health response');
  console.log(output);
} catch (error) {
  console.log('WARNING: Backend health endpoint unavailable on port 5000');
  console.log('Start/check the existing backend before final verification.');
}

console.log('\n======================================');
console.log(' STEP 8 INTEGRATION CHECK FINISHED');
console.log('======================================');
