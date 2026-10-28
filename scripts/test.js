import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workspaceRoot = path.resolve(backendRoot, '..');
const composeFile = path.join(workspaceRoot, 'docker-compose.test.yml');
const projectName = 'rms-test';
const databaseName = 'rms_test';
const rootPassword = 'rms-test-root';
const testEnv = {
  ...process.env,
  NODE_ENV: 'test',
  DATABASE_URL: '',
  DB_HOST: '127.0.0.1',
  DB_PORT: '3307',
  DB_NAME: databaseName,
  DB_USER: 'rms_test',
  DB_PASSWORD: 'rms-test-password',
  DB_SSL: 'false',
  REDIS_URL: 'redis://127.0.0.1:6380',
  JWT_SECRET: 'rms-test-only-secret',
};

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: backendRoot,
    env: testEnv,
    encoding: 'utf8',
    stdio: options.input === undefined ? 'inherit' : ['pipe', 'inherit', 'inherit'],
    input: options.input,
    timeout: options.timeout ?? 120_000,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed with exit code ${result.status ?? 'unknown'}.`);
  }
}

function compose(args, options = {}) {
  run('docker', ['compose', '--project-name', projectName, '--file', composeFile, ...args], options);
}

function mysql(args, input) {
  compose(
    ['exec', '-T', 'mysql', 'mysql', '--user=root', `--password=${rootPassword}`, ...args],
    input === undefined ? {} : { input },
  );
}

async function main() {
  compose(['up', '--detach', '--wait']);
  mysql(['--execute', `DROP DATABASE IF EXISTS ${databaseName}; CREATE DATABASE ${databaseName} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;`]);

  const testSchema = fs.readFileSync(path.join(backendRoot, 'src', 'db', 'test-schema.sql'), 'utf8');
  mysql([databaseName], testSchema);

  run(process.execPath, ['src/db/migrations/runMigrations.js']);
  run(process.execPath, ['scripts/test-seed.js']);
  run(process.execPath, ['--test', '--test-concurrency=1', 'src/tests/*.test.js'], { timeout: 600_000 });
}

main().catch((error) => {
  console.error(`Test stack failed: ${error.message}`);
  process.exitCode = 1;
});
