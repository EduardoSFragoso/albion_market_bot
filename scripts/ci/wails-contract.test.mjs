import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DESKTOP = join(ROOT, 'desktop-client');
const FRONTEND = join(DESKTOP, 'frontend');
const BINDING = join(
  FRONTEND,
  'bindings',
  'github.com',
  'ao-data',
  'albiondata-client',
  'internal',
  'dashboard',
  'dashboardservice.js',
);

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walk(path));
    else files.push(path);
  }
  return files;
}

function read(path) {
  return readFileSync(path, 'utf8');
}

function withoutGoComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

function names(pattern, source) {
  return [...source.matchAll(pattern)].map((match) => match[1]);
}

const frontendFiles = walk(join(FRONTEND, 'src')).filter((file) =>
  /\.(?:svelte|js|ts|tsx)$/.test(file),
);
const goFiles = walk(DESKTOP).filter((file) => file.endsWith('.go') && !file.endsWith('_test.go'));
const dashboardGoFiles = goFiles.filter((file) => file.includes(join('internal', 'dashboard')));
const serviceSource = dashboardGoFiles.map((file) => withoutGoComments(read(file))).join('\n');
const bindingSource = read(BINDING);

const bindingMethods = new Set(names(/export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g, bindingSource));
const serviceMethods = new Set(names(/func\s*\(\s*[A-Za-z_]\w*\s+\*?DashboardService\s*\)\s+([A-Z][A-Za-z0-9_]*)\s*\(/g, serviceSource));
const frontendCalls = [];
for (const file of frontendFiles) {
  const source = read(file);
  for (const match of source.matchAll(/DashboardService\.([A-Za-z_$][\w$]*)\s*\(/g)) {
    frontendCalls.push({ file, method: match[1] });
  }
}

const frontendEvents = new Set();
const frontendListenedEvents = new Set();
const frontendEmittedEvents = new Set();
for (const file of frontendFiles) {
  const source = read(file);
  for (const match of source.matchAll(/Events\.(On|Once|Emit)\s*\(\s*['"]([^'"]+)['"]/g)) {
    const method = match[1];
    const event = match[2];
    frontendEvents.add(event);
    if (method === 'Emit') frontendEmittedEvents.add(event);
    else frontendListenedEvents.add(event);
  }
}
const goSource = goFiles.map((file) => withoutGoComments(read(file))).join('\n');
const goEmittedEvents = new Set(names(/\.Emit\s*\(\s*['"]([^'"]+)['"]/g, goSource));
const goHeardEvents = new Set(names(/\bEvent\.On\s*\(\s*['"]([^'"]+)['"]/g, goSource));
const goRegisteredEvents = new Set(names(/RegisterEvent(?:\[[^\n]*\])?\s*\(\s*['"]([^'"]+)['"]/g, goSource));
// RegisterEvent declara o tipo do evento, mas não produz uma emissão em tempo de
// execução. Por isso, um evento ouvido pelo frontend precisa de um .Emit real.
const goKnownEvents = new Set([...goEmittedEvents, ...goHeardEvents, ...goRegisteredEvents]);

function display(path) {
  return relative(ROOT, path);
}

function version(value, label) {
  const match = String(value).match(/\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/);
  assert.ok(match, `${label}: versão inválida ou ausente: ${value}`);
  return match[0];
}

function majorMinor(value) {
  return value.split('-')[0].split('.').slice(0, 2).join('.');
}

const goMod = read(join(DESKTOP, 'go.mod'));
const goVersionMatch = goMod.match(/github\.com\/wailsapp\/wails\/v3\s+([^\s]+)/);
assert.ok(goVersionMatch, 'go.mod sem github.com/wailsapp/wails/v3');
const goVersion = goVersionMatch[1].replace(/^v/, '');
const packageJson = JSON.parse(read(join(FRONTEND, 'package.json')));
const runtimeRange = packageJson.dependencies?.['@wailsio/runtime'];
assert.ok(runtimeRange, 'package.json sem @wailsio/runtime');
const runtimeRangeVersion = version(runtimeRange, 'package.json');
const lock = JSON.parse(read(join(FRONTEND, 'package-lock.json')));
const lockedRuntime = lock.packages?.['node_modules/@wailsio/runtime']?.version
  ?? lock.dependencies?.['@wailsio/runtime']?.version;
const lockedRuntimeVersion = version(lockedRuntime, 'package-lock.json');

test('toda chamada DashboardService do frontend existe nos bindings gerados', () => {
  assert.ok(frontendCalls.length > 0, 'nenhuma chamada DashboardService encontrada no frontend');
  for (const call of frontendCalls) {
    assert.ok(
      bindingMethods.has(call.method),
      `${display(call.file)}: DashboardService.${call.method} não existe como export em ${display(BINDING)}`,
    );
  }
});

test('bindings, serviço Go e chamadas do frontend têm os mesmos métodos', () => {
  assert.ok(serviceMethods.size > 0, 'nenhum método de DashboardService encontrado no Go');
  for (const method of bindingMethods) {
    assert.ok(serviceMethods.has(method), `${display(BINDING)}: ${method} não existe no serviço Go`);
  }
  for (const method of serviceMethods) {
    assert.ok(bindingMethods.has(method), `DashboardService.${method} existe no Go mas não nos bindings`);
  }
  for (const call of frontendCalls) {
    assert.ok(serviceMethods.has(call.method), `${display(call.file)}: DashboardService.${call.method} não existe no serviço Go`);
  }
});

test('eventos do frontend existem no Go e todo evento emitido pelo Go tem ouvinte', () => {
  assert.ok(frontendEvents.size > 0, 'nenhum evento Events.On/Once/Emit encontrado no frontend');
  for (const event of frontendEvents) {
    assert.ok(goKnownEvents.has(event), `frontend usa o evento ${event}, mas ele não é registrado, emitido ou ouvido no Go`);
  }
  for (const event of frontendListenedEvents) {
    assert.ok(
      goEmittedEvents.has(event),
      `frontend ouve o evento ${event}, mas o Go não tem um .Emit("${event}") real; RegisterEvent não conta como emissão`,
    );
  }
  for (const event of frontendEmittedEvents) {
    assert.ok(
      goHeardEvents.has(event),
      `frontend emite o evento ${event}, mas o Go não tem um Event.On/listener para ele`,
    );
  }
  for (const event of goEmittedEvents) {
    assert.ok(frontendListenedEvents.has(event), `Go emite o evento ${event}, mas o frontend não o ouve`);
  }
});

test('Go e runtime JS são estáveis e compartimentalmente compatíveis', () => {
  assert.ok(!goVersion.includes('-'), `módulo Go deve ser estável, recebido ${goVersion}`);
  assert.ok(!lockedRuntimeVersion.includes('-'), `runtime lockado deve ser estável, recebido ${lockedRuntimeVersion}`);
  assert.equal(
    majorMinor(goVersion),
    majorMinor(runtimeRangeVersion),
    `go.mod ${goVersion} e package.json ${runtimeRange} têm major.minor diferentes`,
  );
  assert.equal(
    majorMinor(goVersion),
    majorMinor(lockedRuntimeVersion),
    `go.mod ${goVersion} e lock ${lockedRuntimeVersion} têm major.minor diferentes`,
  );
});

test('package-lock resolve @wailsio/runtime na mesma versão do módulo Go', () => {
  assert.equal(
    lockedRuntimeVersion,
    goVersion,
    `go.mod exige ${goVersion}, mas package-lock resolve ${lockedRuntimeVersion}`,
  );
});
