import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const configPath = process.argv[2] ? path.resolve(process.argv[2]) : path.join(here, 'api-smoke.config.json');
const configuredRoles = ['platform_admin', 'restaurant_admin', 'waiter', 'chef'];
const roleAliases = { platform_admin: 'platform_admin', restaurant_admin: 'adminA', waiter: 'waiterA', chef: 'chefA' };
const tenantBRoleAliases = { restaurant_admin: 'adminB', waiter: 'waiterB', chef: 'chefB' };
const tenantAIds = new Set([
  '00000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000021',
  '00000000-0000-4000-8000-000000000031',
  '00000000-0000-4000-8000-000000000062',
  '00000000-0000-4000-8000-000000000063',
  '00000000-0000-4000-8000-000000000064',
  '00000000-0000-4000-8000-000000000051',
]);

function routeRoles(testCase) {
  const { method, path: requestPath } = testCase;
  if (requestPath.startsWith('/api/platform/')) return ['platform_admin'];
  if (requestPath.startsWith('/api/console/waiter/')) {
    if (requestPath.includes('/generate-bill') || requestPath.includes('/tables/') && method === 'POST') return ['waiter'];
    return ['waiter', 'restaurant_admin'];
  }
  if (requestPath.startsWith('/api/kitchen/')) return ['chef', 'restaurant_admin'];
  if (requestPath.startsWith('/api/admin/')) {
    if (requestPath.includes('/dashboard/snapshot') || requestPath.includes('/notifications')) return ['restaurant_admin', 'waiter', 'chef'];
    if (requestPath.includes('/menu/items/') && requestPath.endsWith('/availability')) return ['restaurant_admin', 'waiter', 'chef'];
    if (requestPath.includes('/menu/items') && method === 'GET') return ['restaurant_admin', 'chef'];
    if (requestPath.includes('/kitchen/shift-history')) return ['restaurant_admin', 'chef'];
    return ['restaurant_admin'];
  }
  return [];
}

function resolveTemplate(value, variables) {
  if (typeof value === 'string') return value.replace(/\{\{(\w+)\}\}/g, (_match, key) => String(variables[key] ?? ''));
  if (Array.isArray(value)) return value.map((item) => resolveTemplate(item, variables));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolveTemplate(item, variables)]));
  return value;
}

function captureVariables(value, variables) {
  if (!value || typeof value !== 'object') return;
  for (const [key, nested] of Object.entries(value)) {
    if (typeof nested === 'string' && (/(?:_id|Id)$/.test(key) || key === 'guestToken')) variables[key] = nested;
    captureVariables(nested, variables);
  }
}

async function send(baseUrl, method, requestPath, token, body, extraHeaders = {}) {
  const response = await fetch(new URL(requestPath, baseUrl), {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(extraHeaders['x-guest-token'] ? { Authorization: `Bearer ${extraHeaders['x-guest-token']}` } : {}),
      ...(body == null ? {} : { 'Content-Type': 'application/json' }),
      ...extraHeaders,
    },
    ...(body == null ? {} : { body: JSON.stringify(body) }),
  });
  let responseBody;
  try { responseBody = await response.json(); } catch { responseBody = undefined; }
  return { status: response.status, body: responseBody };
}

function reportResult(results, name, actual, expected) {
  const accepted = Array.isArray(expected) ? expected : [expected];
  results.push({ name, actual, expected: accepted.join('|'), pass: accepted.includes(actual) });
}

async function main() {
  if (!fs.existsSync(configPath)) throw new Error(`Missing smoke config: ${configPath}`);
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  if (config.target?.disposable !== true) throw new Error('Refusing to run: target.disposable must be true.');
  if (!Array.isArray(config.cases) || config.cases.length < 20) throw new Error('Config must include the single critical-path cases array (at least 20 cases).');
  const baseUrl = new URL(config.baseUrl);
  if (!['localhost', '127.0.0.1'].includes(baseUrl.hostname)) throw new Error('Refusing to run against a non-localhost host.');
  if (!config.roles || configuredRoles.some((role) => !config.roles[roleAlias(role)]?.email || !config.roles[roleAlias(role)]?.password)) {
    throw new Error('Disposable fixture credentials are required for platform admin and all restaurant roles.');
  }

  const tokens = {};
  const refreshTokens = {};
  const results = [];
  for (const role of configuredRoles) {
    const credentials = config.roles[roleAliases[role]];
    const login = await send(baseUrl, 'POST', '/api/auth/console-login', undefined, credentials);
    if (login.status !== 200 || !login.body?.token) throw new Error(`Login failed for ${role}: HTTP ${login.status}`);
    tokens[role] = login.body.token;
    refreshTokens[role] = login.body.refreshToken;
    reportResult(results, `auth login: ${role}`, login.status, 200);
  }
  for (const role of ['restaurant_admin', 'waiter', 'chef']) {
    const credentials = config.roles[tenantBRoleAliases[role]];
    const login = await send(baseUrl, 'POST', '/api/auth/console-login', undefined, credentials);
    if (login.status !== 200 || !login.body?.token) throw new Error(`Tenant B login failed for ${role}: HTTP ${login.status}`);
    tokens[tenantBRoleAliases[role]] = login.body.token;
  }

  const variables = { ...config.seedIds, today: new Date().toISOString().slice(0, 10) };
  for (const testCase of config.cases) {
    const requestPath = resolveTemplate(testCase.path, variables);
    const body = resolveTemplate(testCase.body, variables);
    const role = testCase.role;
    if (!testCase.name || !testCase.method || !requestPath || !Number.isInteger(testCase.expectStatus)) throw new Error('Each case requires name, role, method, path, body, and expectStatus.');
    const result = await send(baseUrl, testCase.method, requestPath, role === 'public' ? undefined : tokens[role], body, role === 'public' && variables.guestToken ? { 'x-guest-token': variables.guestToken } : {});
    reportResult(results, `${testCase.name} :: happy`, result.status, testCase.expectStatus);

    if (role !== 'public') {
      for (const otherRole of configuredRoles.filter((candidate) => candidate !== role && !routeRoles(testCase).includes(candidate))) {
        const wrongRole = await send(baseUrl, testCase.method, requestPath, tokens[otherRole], body);
        reportResult(results, `${testCase.name} :: wrong role ${otherRole}`, wrongRole.status, 403);
      }
    }

    const hasTenantAId = [...tenantAIds].some((id) => requestPath.includes(id));
    if (hasTenantAId && role !== 'public' && role !== 'platform_admin' && tenantBRoleAliases[role]) {
      const crossTenant = await send(baseUrl, testCase.method, requestPath, tokens[tenantBRoleAliases[role]], body);
      reportResult(results, `${testCase.name} :: tenant B token on tenant A ID`, crossTenant.status, [403, 404]);
    }
    captureVariables(result.body, variables);
    for (const value of Object.values(variables)) {
      if (typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value)) tenantAIds.add(value);
    }
    if (testCase.name === 'platform restaurant create' && result.body?.data) {
      variables.createdRestaurantId = result.body.data.restaurant_id ?? result.body.data.id;
    }
  }

  const refresh = await send(baseUrl, 'POST', '/api/auth/refresh', undefined, { refreshToken: refreshTokens.waiter });
  reportResult(results, 'auth refresh', refresh.status, 200);
  const handoff = await send(baseUrl, 'POST', '/api/auth/handoff/exchange', undefined, { code: 'invalid-smoke-code' });
  reportResult(results, 'auth handoff invalid-code response', handoff.status, 422);
  const logout = await send(baseUrl, 'POST', '/api/auth/logout', refresh.body?.token ?? tokens.waiter, { refreshToken: refresh.body?.refreshToken ?? refreshTokens.waiter });
  reportResult(results, 'auth logout', logout.status, 204);

  const failures = results.filter((result) => !result.pass);
  const details = failures.length
    ? failures.map((result) => `- FAIL ${result.name}: expected HTTP ${result.expected}, got ${result.actual}`).join('\n')
    : '- No failures.';
  const report = [
    '# Critical-path smoke findings',
    '',
    `Run: ${new Date().toISOString()}`,
    `Target: ${baseUrl.origin} (disposable localhost fixture)`,
    `Result: ${results.length - failures.length}/${results.length} checks passed; ${failures.length} failed.`,
    '',
    'Only endpoint failures are recorded here. Fixes are limited to launch-gate behavior.',
    '',
    details,
    '',
  ].join('\n');
  const docsDirectory = path.resolve(here, '..', 'docs');
  fs.mkdirSync(docsDirectory, { recursive: true });
  fs.writeFileSync(path.join(docsDirectory, 'smoke-findings.md'), report);
  for (const result of results) console.log(`${result.pass ? 'PASS' : 'FAIL'} ${result.name}: expected ${result.expected}, got ${result.actual}`);
  console.log(`\n${results.length - failures.length}/${results.length} passed; findings written to backend/docs/smoke-findings.md`);
  if (failures.length) process.exitCode = 1;
}

function roleAlias(role) {
  return roleAliases[role];
}

main().catch((error) => {
  console.error(`Critical-path smoke setup failed: ${error.message}`);
  process.exitCode = 2;
});
