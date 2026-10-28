import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import db, { buildConnectionConfig } from '../src/db/connection.js';

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = path.join(backendRoot, 'src', 'db', 'test-schema.sql');

async function applyBaseline() {
  const connection = buildConnectionConfig();
  if (!connection.host || !connection.database) {
    throw new Error('DB_HOST and DB_NAME (or DATABASE_URL) must identify the empty target database.');
  }

  const [tables] = await db.raw(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = ? AND table_type = 'BASE TABLE'`,
    [connection.database],
  );
  if (tables.length) {
    throw new Error(`Refusing bootstrap: database "${connection.database}" is not empty (${tables.length} tables found).`);
  }

  const sql = fs.readFileSync(baselinePath, 'utf8');
  const statements = sql.split(';').map((statement) => statement.trim()).filter(Boolean);
  for (const statement of statements) {
    await db.raw(statement);
  }
}

function runMigrations() {
  const result = spawnSync(process.execPath, ['src/db/migrations/runMigrations.js'], {
    cwd: backendRoot,
    env: process.env,
    stdio: 'inherit',
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Migration runner failed with exit code ${result.status ?? 'unknown'}.`);
  }
}

try {
  await applyBaseline();
  await db.destroy();
  runMigrations();
  console.log('Database bootstrap complete.');
} catch (error) {
  await db.destroy().catch(() => {});
  console.error(`Database bootstrap failed: ${error.message}`);
  process.exitCode = 1;
}
