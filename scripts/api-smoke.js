import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import supertest from 'supertest';

const roles = ['platform_admin', 'restaurant_admin', 'waiter', 'chef'];
const here = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(here, '..', '..');
const authApiPath = path.join(workspaceRoot, 'console', 'src', 'console', 'authApi.ts');
const consoleSourcePath = path.join(workspaceRoot, 'console', 'src');

function usage() {
  console.log('Usage: node backend/scripts/api-smoke.js --config <disposable-fixture.json>');
  console.log('The config must contain role credentials and a case for every API method used by the console.');
  console.log('Use --list to print the API-client methods that require cases.');
}

function getArgument(name) {
  const index = process.argv.indexOf(name);
  return index < 0 ? undefined : process.argv[index + 1];
}

function getConsoleApiMethods() {
  const apiSource = fs.readFileSync(authApiPath, 'utf8');
  const methodBodies = new Map();
  const methodPattern = /async\s+(\w+)\s*\([^)]*\)[^{]*\{([\s\S]*?)(?=\n  async\s+\w+\s*\(|\n  private\s+\w+\s*\(|\n\})/g;
  for (const match of apiSource.matchAll(methodPattern)) {
    if (/fetch\(\s*`?\$\{API_BASE\}/.test(match[2]) || /fetch\(\s*`\$\{API_BASE\}/.test(match[2])) {
      methodBodies.set(match[1], match[2]);
    }
  }

  const invokedMethods = new Set();
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const filePath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(filePath);
      } else if (/\.(tsx?|jsx?)$/.test(entry.name)) {
        const source = fs.readFileSync(filePath, 'utf8');
        for (const match of source.matchAll(/authApiClient\.(\w+)\s*\(/g)) {
          invokedMethods.add(match[1]);
        }
      }
    }
  }
  visit(consoleSourcePath);

  return [...methodBodies.keys()].filter((name) => invokedMethods.has(name)).sort();
}

function normalizeExpectedStatus(status) {
  if (Array.isArray(status)) return status;
  if (Number.isInteger(status)) return [status];
  return null;
}

function assertConfig(config) {
  if (!config || config.target?.disposable !== true) {
    throw new Error('Refusing to run: config.target.disposable must be true for an isolated test target.');
  }
  if (typeof config.baseUrl !== 'string') {
    throw new Error('config.baseUrl is required.');
  }

  const baseUrl = new URL(config.baseUrl);
  if (baseUrl.hostname !== 'localhost') {
    throw new Error('Refusing to run: baseUrl must use the localhost hostname.');
  }
  if (!config.roles || roles.some((role) => !config.roles[role]?.email || !config.roles[role]?.password)) {
    throw new Error(`Credentials for all roles are required: ${roles.join(', ')}.`);
  }
  if (!Array.isArray(config.cases)) {
    throw new Error('config.cases must be an array.');
  }

  const requiredMethods = getConsoleApiMethods();
  const configuredMethods = new Set(config.cases.map((testCase) => testCase.apiMethod));
  const missingMethods = requiredMethods.filter((name) => !configuredMethods.has(name));
  const unknownMethods = config.cases.map((testCase) => testCase.apiMethod).filter((name) => !requiredMethods.includes(name));
  if (missingMethods.length || unknownMethods.length) {
    throw new Error([
      missingMethods.length ? `Missing console API methods: ${missingMethods.join(', ')}` : '',
      unknownMethods.length ? `Unknown console API methods: ${[...new Set(unknownMethods)].join(', ')}` : '',
    ].filter(Boolean).join('\n'));
  }

  for (const testCase of config.cases) {
    if (!testCase.name || !testCase.method || !testCase.path) {
      throw new Error('Each case requires name, method, and path.');
    }
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(testCase.method.toUpperCase())) {
      throw new Error(`Case "${testCase.name}" has unsupported HTTP method "${testCase.method}".`);
    }
    if (!roles.includes(testCase.role) && testCase.role !== 'public') {
      throw new Error(`Case "${testCase.name}" has unsupported role "${testCase.role}".`);
    }
    if (!['tenant', 'global', 'public'].includes(testCase.scope)) {
      throw new Error(`Case "${testCase.name}" must declare scope: tenant, global, or public.`);
    }
    if (!testCase.invalid) {
      throw new Error(`Case "${testCase.name}" must define an invalid-input check.`);
    }
    if (testCase.scope === 'tenant' && (!testCase.wrongRole || !testCase.crossTenant)) {
      throw new Error(`Tenant case "${testCase.name}" must define wrongRole and crossTenant checks.`);
    }
    if (testCase.scope === 'global' && !testCase.wrongRole) {
      throw new Error(`Global platform case "${testCase.name}" must define a wrongRole check.`);
    }
    if (testCase.scope === 'global' && testCase.role !== 'platform_admin') {
      throw new Error(`Global platform case "${testCase.name}" must use platform_admin.`);
    }
    if (testCase.wrongRole && !roles.includes(testCase.wrongRole.role)) {
      throw new Error(`Case "${testCase.name}" must set wrongRole.role to a configured role.`);
    }
    if (testCase.crossTenant && testCase.crossTenant.role && !roles.includes(testCase.crossTenant.role)) {
      throw new Error(`Case "${testCase.name}" has an unsupported crossTenant.role.`);
    }
  }
}

async function request(baseUrl, method, requestPath, { token, body, file, headers = {} } = {}) {
  let testRequest = supertest(baseUrl)[method.toLowerCase()](requestPath);
  if (token) testRequest = testRequest.set('Authorization', `Bearer ${token}`);
  for (const [name, value] of Object.entries(headers)) testRequest = testRequest.set(name, value);
  if (file) {
    testRequest = testRequest.attach(file.field, path.resolve(file.path), file.filename);
  } else if (body !== undefined) {
    testRequest = testRequest.send(body);
  }
  const response = await testRequest;
  return { status: response.status, body: response.body };
}

function addResult(results, name, response, expected, error) {
  const acceptedStatuses = normalizeExpectedStatus(expected);
  const pass = !error && acceptedStatuses?.includes(response.status);
  results.push({
    name,
    status: error ? 'BLOCKED' : pass ? 'PASS' : 'FAIL',
    actual: error ? error.message : response.status,
    expected: acceptedStatuses?.join('|') ?? 'configured status required',
  });
}

async function runCase(testCase, baseUrl, tokens, results) {
  const tokenFor = (role) => role === 'public' ? undefined : tokens[role];
  const run = async (label, method, requestPath, options, expected) => {
    try {
      const response = await request(baseUrl, method, requestPath, options);
      addResult(results, `${testCase.name} :: ${label}`, response, expected);
    } catch (error) {
      addResult(results, `${testCase.name} :: ${label}`, {}, expected, error);
    }
  };

  const success = testCase.success ?? {};
  await run(
    'happy',
    success.method ?? testCase.method,
    success.path ?? testCase.path,
    { token: tokenFor(success.role ?? testCase.role), body: success.body, file: success.file, headers: success.headers },
    success.expectedStatus ?? [200, 201, 202, 204],
  );

  if (testCase.invalid) {
    const invalid = testCase.invalid;
    await run(
      'invalid input',
      invalid.method ?? testCase.method,
      invalid.path ?? testCase.path,
      { token: tokenFor(invalid.role ?? testCase.role), body: invalid.body, file: invalid.file, headers: invalid.headers },
      invalid.expectedStatus ?? 422,
    );
  }

  if (testCase.wrongRole) {
    const wrongRole = testCase.wrongRole;
    await run(
      'wrong role',
      wrongRole.method ?? testCase.method,
      wrongRole.path ?? testCase.path,
      { token: tokenFor(wrongRole.role), body: wrongRole.body ?? success.body, headers: wrongRole.headers },
      wrongRole.expectedStatus ?? 403,
    );
  }

  if (testCase.crossTenant) {
    const crossTenant = testCase.crossTenant;
    await run(
      'cross tenant',
      crossTenant.method ?? testCase.method,
      crossTenant.path,
      { token: tokenFor(crossTenant.role ?? testCase.role), body: crossTenant.body ?? success.body, headers: crossTenant.headers },
      crossTenant.expectedStatus ?? [403, 404],
    );
  }
}

async function main() {
  if (process.argv.includes('--help')) {
    usage();
    return;
  }
  if (process.argv.includes('--list')) {
    const apiMethods = getConsoleApiMethods();
    console.log(`Console API methods requiring fixtures (${apiMethods.length}):`);
    console.log(apiMethods.join('\n'));
    return;
  }

  const configPath = getArgument('--config');
  if (!configPath) {
    usage();
    process.exitCode = 2;
    return;
  }

  const resolvedConfigPath = path.resolve(process.cwd(), configPath);
  const config = JSON.parse(fs.readFileSync(resolvedConfigPath, 'utf8'));
  assertConfig(config);
  const baseUrl = new URL(config.baseUrl);
  const tokens = {};
  const results = [];

  for (const role of roles) {
    try {
      const response = await request(baseUrl, 'POST', '/api/auth/console-login', {
        body: { email: config.roles[role].email, password: config.roles[role].password },
      });
      const token = response.body?.token;
      const actualRole = response.body?.user?.role;
      if (response.status < 200 || response.status >= 300 || !token || actualRole !== role) {
        results.push({
          name: `login :: ${role}`,
          status: 'FAIL',
          actual: `HTTP ${response.status}; role=${actualRole ?? 'missing'}`,
          expected: `2xx; role=${role}`,
        });
      } else {
        tokens[role] = token;
        results.push({ name: `login :: ${role}`, status: 'PASS', actual: `HTTP ${response.status}`, expected: `role=${role}` });
      }
    } catch (error) {
      results.push({ name: `login :: ${role}`, status: 'BLOCKED', actual: error.message, expected: `role=${role}` });
    }
  }

  if (roles.some((role) => !tokens[role])) {
    for (const testCase of config.cases) {
      results.push({ name: `${testCase.name} :: all checks`, status: 'BLOCKED', actual: 'Role login failed', expected: 'configured endpoint checks' });
    }
  } else {
    for (const testCase of config.cases) {
      await runCase(testCase, baseUrl, tokens, results);
    }
  }

  for (const result of results) {
    console.log(`${result.status.padEnd(7)} ${result.name} | actual=${result.actual} | expected=${result.expected}`);
  }

  const failures = results.filter((result) => result.status !== 'PASS').length;
  console.log(`\n${results.length - failures}/${results.length} checks passed; ${failures} failed or blocked.`);
  if (failures) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`API smoke setup failed: ${error.message}`);
  process.exitCode = 2;
});
