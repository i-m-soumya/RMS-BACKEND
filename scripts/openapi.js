import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const routesDirectory = path.join(backendRoot, 'src', 'api', 'routes');
const serverFile = path.join(backendRoot, 'server.js');
const outputFile = path.join(backendRoot, 'docs', 'openapi.yaml');
const serverSource = fs.readFileSync(serverFile, 'utf8');
const routeFiles = fs.readdirSync(routesDirectory).filter((file) => file.endsWith('.js'));

function normalizePath(routePath) {
  return routePath.replace(/:([A-Za-z0-9_]+)/g, '{$1}').replace(/\/+/g, '/');
}

function collectRoutes() {
  const imports = new Map();
  for (const match of serverSource.matchAll(/import\s+(\w+)\s+from\s+['"]\.\/src\/api\/routes\/([^'"]+)['"]/g)) {
    imports.set(match[1], match[2]);
  }

  const mounts = new Map();
  for (const match of serverSource.matchAll(/app\.use\(\s*['"]([^'"]*)['"]\s*,\s*(\w+)\s*\)/g)) {
    const file = imports.get(match[2]);
    if (file) mounts.set(file, match[1]);
  }

  const routes = new Map();
  const addRoute = (method, routePath) => {
    const normalized = normalizePath(routePath);
    const methods = routes.get(normalized) || new Set();
    methods.add(method.toLowerCase());
    routes.set(normalized, methods);
  };

  for (const [file, mount] of mounts) {
    const source = fs.readFileSync(path.join(routesDirectory, file), 'utf8');
    const isRouterProtected = /router\.use\([^)]*authenticateToken/.test(source);
    for (const match of source.matchAll(/router\.(get|post|put|patch|delete|options|head)\s*\(\s*['"]([^'"]+)['"]/g)) {
      const localPath = match[2] === '/' ? '' : match[2];
      addRoute(match[1], `${mount}${localPath}`);
    }
    if (isRouterProtected && !mount) {
      throw new Error(`Protected router "${file}" has no server mount.`);
    }
  }

  for (const match of serverSource.matchAll(/app\.(get|post|put|patch|delete|options|head)\s*\(\s*['"]([^'"]+)['"]/g)) {
    addRoute(match[1], match[2]);
  }
  return routes;
}

function operationId(method, routePath) {
  return `${method}_${routePath}`.replace(/[{}]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function generatedSpec(routes) {
  const lines = [
    'openapi: 3.1.0',
    'info:',
    '  title: RMS API',
    '  version: 1.0.0',
    '  description: Route inventory generated from the Express routers.',
    'servers:',
    '  - url: http://localhost:5000',
    'paths:',
  ];

  for (const [routePath, methods] of [...routes].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(`  ${routePath}:`);
    const params = [...routePath.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
    for (const method of [...methods].sort()) {
      lines.push(`    ${method}:`);
      lines.push(`      operationId: ${operationId(method, routePath)}`);
      lines.push(`      summary: ${method.toUpperCase()} ${routePath}`);
      if (params.length) {
        lines.push('      parameters:');
        for (const name of params) {
          lines.push(`        - in: path`, `          name: ${name}`, '          required: true', '          schema:', '            type: string');
        }
      }
      lines.push('      responses:', "        '200':", '          description: Request handled by the corresponding route.');
    }
  }
  return `${lines.join('\n')}\n`;
}

const mode = process.argv[2];
if (!['--write', '--check'].includes(mode)) {
  throw new Error('Usage: node scripts/openapi.js --write|--check');
}
const checkFile = mode === '--check' && process.argv[3] ? path.resolve(process.argv[3]) : outputFile;
const routes = collectRoutes();
const generated = generatedSpec(routes);

if (mode === '--write') {
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.writeFileSync(outputFile, generated);
  console.log(`Generated ${routes.size} OpenAPI route paths.`);
} else {
  const current = fs.existsSync(checkFile) ? fs.readFileSync(checkFile, 'utf8') : '';
  const expectedOperations = new Set(
    [...routes].flatMap(([routePath, methods]) => [...methods].map((method) => `${method} ${routePath}`)),
  );
  const actualOperations = new Set();
  let currentPath;
  for (const line of current.split(/\r?\n/)) {
    const pathMatch = line.match(/^  (\/[^:]*):\s*$/);
    if (pathMatch) {
      currentPath = pathMatch[1];
      continue;
    }
    const methodMatch = line.match(/^    (get|post|put|patch|delete|options|head):\s*$/);
    if (currentPath && methodMatch) actualOperations.add(`${methodMatch[1]} ${currentPath}`);
  }
  const missing = [...expectedOperations].filter((operation) => !actualOperations.has(operation));
  const unexpected = [...actualOperations].filter((operation) => !expectedOperations.has(operation));
  if (missing.length || unexpected.length) {
    console.error([
      missing.length ? `OpenAPI is missing ${missing.length} route operation(s):\n${missing.map((route) => `- ${route}`).join('\n')}` : '',
      unexpected.length ? `OpenAPI has ${unexpected.length} unregistered operation(s):\n${unexpected.map((route) => `- ${route}`).join('\n')}` : '',
    ].filter(Boolean).join('\n'));
    process.exitCode = 1;
  } else {
    const operationCount = expectedOperations.size;
    console.log(`OpenAPI covers ${operationCount} method/path operations across ${routes.size} paths.`);
  }
}
