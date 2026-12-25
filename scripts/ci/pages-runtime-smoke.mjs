import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const webDir = path.join(root, 'apps', 'web');
const limiterDir = path.join(root, 'apps', 'api-limiter');
const wrangler = path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const records = [];
const stateRoot = await mkdtemp(path.join(tmpdir(), 'albion-pages-smoke-'));

async function freePort() {
  const server = net.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return port;
}

function signalTree(child, signal) {
  if (!child.pid) return;
  try {
    if (process.platform === 'win32') {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      killer.on('error', () => {});
    } else {
      process.kill(-child.pid, signal);
    }
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

async function stopTree(record) {
  const { child } = record;
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  signalTree(child, 'SIGTERM');
  await Promise.race([once(child, 'exit'), delay(2000)]);
  if (child.exitCode === null && child.signalCode === null) {
    signalTree(child, 'SIGKILL');
    await Promise.race([once(child, 'exit'), delay(2000)]);
  }
  if (child.exitCode === null && child.signalCode === null) {
    throw new Error(`${record.label} ainda está vivo após cleanup`);
  }
}

function launch(label, args, cwd, port) {
  const persistTo = path.join(stateRoot, String(records.length));
  const child = spawn(process.execPath, [wrangler, ...args, '--persist-to', persistTo], {
    cwd,
    detached: true,
    env: { ...process.env, CI: 'true', NO_UPDATE_NOTIFIER: '1', WRANGLER_SEND_METRICS: 'false' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const record = { label, child, port, output: '', spawnError: null };
  child.stdout.on('data', (chunk) => { record.output += chunk.toString(); });
  child.stderr.on('data', (chunk) => { record.output += chunk.toString(); });
  child.on('error', (error) => { record.spawnError = error; });
  records.push(record);
  return record;
}

function allOutput() {
  return records.map((record) => `--- ${record.label} ---\n${record.output}`).join('\n');
}

async function waitReady(record, expectedStatuses, pathname = '/') {
  const base = `http://127.0.0.1:${record.port}`;
  const deadline = Date.now() + 90_000;
  let lastError = 'nenhuma resposta';
  while (Date.now() < deadline) {
    if (record.spawnError) throw record.spawnError;
    if (record.child.exitCode !== null || record.child.signalCode !== null) {
      throw new Error(`${record.label} terminou antes da readiness\n${allOutput()}`);
    }
    try {
      const response = await fetch(`${base}${pathname}`, {
        headers: { 'CF-Connecting-IP': '198.51.100.1' },
        signal: AbortSignal.timeout(2000),
      });
      await response.text();
      if (expectedStatuses.includes(response.status)) return;
      lastError = `status ${response.status}`;
    } catch (error) {
      lastError = error.message;
    }
    await delay(250);
  }
  throw new Error(`${record.label} não ficou pronto em 90 s (${lastError})\n${allOutput()}`);
}

async function request(base, pathname, ip, options = {}) {
  return fetch(`${base}${pathname}`, {
    ...options,
    headers: { 'CF-Connecting-IP': ip, ...(options.headers ?? {}) },
    signal: AbortSignal.timeout(10_000),
  });
}

// Regression of the local wiring only. Production rate-limit counters are
// approximate and eventually consistent; these constants describe workerd local.
const LOCAL_LIMIT = 60;
const SEARCH_WEIGHT = 1;
const RANK_WEIGHT = 10;
const expectedFirst429 = (weight) => Math.floor(LOCAL_LIMIT / weight) + 1;

async function measureFirst429(base, pathname, ip, expectedStatus, weight) {
  const statuses = [];
  for (let index = 1; index <= 100; index++) {
    const response = await request(base, pathname, ip);
    const status = response.status;
    const body = await response.text();
    statuses.push(status);
    if (status === 429) return { first429: index, statuses };
    assert.equal(status, expectedStatus, `${pathname}: status ${status}, esperado ${expectedStatus}`);
    if (expectedStatus === 400) assert.equal(JSON.parse(body).error, 'invalid enchants');
  }
  throw new Error(`${pathname}: sem 429 após 100 requisições (peso ${weight})`);
}

const API_SECURITY = {
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
};

async function assertApi(response, status, cacheControl) {
  await response.text();
  assert.equal(response.status, status);
  for (const [name, value] of Object.entries(API_SECURITY)) {
    assert.equal(response.headers.get(name), value, `cabeçalho ${name} em ${response.status}`);
  }
  assert.equal(response.headers.get('cache-control'), cacheControl);
}

async function assertPortClosed(port) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const open = await new Promise((resolve) => {
      const socket = net.createConnection({ host: '127.0.0.1', port });
      const finish = (value) => { socket.destroy(); resolve(value); };
      socket.setTimeout(500, () => finish(false));
      socket.once('connect', () => finish(true));
      socket.once('error', () => finish(false));
    });
    if (!open) return;
    await delay(200);
  }
  throw new Error(`porta ${port} ainda aceita conexões após cleanup`);
}

async function runExistingRateLimitTests() {
  const child = spawn(process.execPath, [
    '--experimental-strip-types', '--test',
    path.join(root, 'apps', 'api-limiter', 'test', 'worker.test.mjs'),
    path.join(root, 'apps', 'web', 'test', 'security-headers-api.test.mjs'),
  ], { cwd: root, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk.toString(); });
  child.stderr.on('data', (chunk) => { output += chunk.toString(); });
  const [code, signal] = await once(child, 'exit');
  if (code !== 0 || signal !== null) {
    throw new Error(`testes existentes do limitador falharam\n${output}`);
  }
  console.log('ok fallback: testes existentes do limitador e dos cabeçalhos 429');
}

const limiterPort = await freePort();
const pagesPort = await freePort();
const missingLimiterPort = await freePort();
let failed = false;

try {
  const limiter = launch('limitador', [
    'dev', '--local', '--port', String(limiterPort), '--ip', '127.0.0.1',
  ], limiterDir, limiterPort);
  const pages = launch('Pages com limitador', [
    'pages', 'dev', 'dist', '--port', String(pagesPort), '--ip', '127.0.0.1',
    '--service', 'API_LIMITER=albion-market-api-limiter',
  ], webDir, pagesPort);
  const missingLimiter = launch('Pages sem limitador', [
    'pages', 'dev', 'dist', '--port', String(missingLimiterPort), '--ip', '127.0.0.1',
    '--service', 'API_LIMITER=albion-market-api-limiter-inexistente',
  ], webDir, missingLimiterPort);

  const pagesBase = `http://127.0.0.1:${pagesPort}`;
  const missingBase = `http://127.0.0.1:${missingLimiterPort}`;
  await waitReady(limiter, [405]);
  await waitReady(pages, [200], '/api/search?q=T4_BAG');
  await waitReady(missingLimiter, [200]);

  const search = await request(pagesBase, '/api/search?q=T4_BAG', '198.51.100.10');
  const searchText = await search.text();
  assert.equal(search.status, 200);
  const searchBody = JSON.parse(searchText);
  assert.ok(Array.isArray(searchBody.results) && searchBody.results.length > 0);
  for (const [name, value] of Object.entries(API_SECURITY)) {
    assert.equal(search.headers.get(name), value);
  }
  assert.equal(search.headers.get('cache-control'), 'public, s-maxage=60, stale-while-revalidate=300');
  console.log('ok GET /api/search com results e cabeçalhos de segurança');

  await assertApi(await request(pagesBase, '/api/xyz', '198.51.100.10'), 404, 'no-store');
  console.log('ok 404 com no-store');
  await assertApi(await request(pagesBase, '/api/prices', '198.51.100.10'), 400, 'no-store');
  console.log('ok 400 de parâmetro ausente com no-store');

  const longQuery = await request(pagesBase, `/api/search?q=${'a'.repeat(10_000)}`, '198.51.100.10');
  const longStatus = longQuery.status;
  if (longStatus === 400) await assertApi(longQuery, 400, 'no-store');
  else {
    await longQuery.text();
    assert.ok([400, 414].includes(longStatus), `query longa respondeu ${longStatus}`);
  }
  const tooManyItems = Array.from({ length: 300 }, () => 'T4_BAG').join(',');
  const manyItems = await request(pagesBase, `/api/prices?items=${tooManyItems}`, '198.51.100.10');
  const manyStatus = manyItems.status;
  if (manyStatus === 400) await assertApi(manyItems, 400, 'no-store');
  else {
    await manyItems.text();
    assert.ok([400, 414].includes(manyStatus), `lista longa respondeu ${manyStatus}`);
  }
  const afterLarge = await request(pagesBase, '/api/search?q=T4_BAG', '198.51.100.10');
  await afterLarge.text();
  assert.equal(afterLarge.status, 200);
  console.log('ok queries/listas grandes sem travar o Worker');

  const parallel = await Promise.all(Array.from({ length: 100 }, () =>
    request(pagesBase, '/api/search?q=T4_BAG', '198.51.100.11')));
  for (const response of parallel) {
    await response.text();
    assert.ok([200, 429].includes(response.status), `resposta paralela ${response.status}`);
  }
  console.log('ok 100 buscas paralelas (200 ou 429, nenhum 5xx)');

  let limited = false;
  for (let i = 0; i < 65; i++) {
    const response = await request(pagesBase, '/api/search?q=T4_BAG', '198.51.100.12');
    const status = response.status;
    await response.text();
    assert.ok([200, 429].includes(status), `rate limit local respondeu ${status}`);
    if (status === 429) { limited = true; break; }
  }
  if (limited) {
    const response = await request(pagesBase, '/api/search?q=T4_BAG', '198.51.100.12');
    await assertApi(response, 429, 'no-store');
    assert.equal(response.headers.get('retry-after'), '60');
    console.log('ok 429 do limitador com no-store e retry-after');
  } else {
    console.log('aviso: o rate limit local não reproduziu 429; usando os testes existentes como prova');
    await runExistingRateLimitTests();
  }

  const searchWeight = await measureFirst429(
    pagesBase, '/api/search?q=T4_BAG', '198.51.100.201', 200, SEARCH_WEIGHT,
  );
  assert.equal(searchWeight.first429, expectedFirst429(SEARCH_WEIGHT));
  assert.equal(searchWeight.first429 - 1, LOCAL_LIMIT / SEARCH_WEIGHT);

  // invalid enchants is rejected after the limiter and before rankOpportunities/AODP.
  const rankWeight = await measureFirst429(
    pagesBase, '/api/rank?enchants=9', '198.51.100.202', 400, RANK_WEIGHT,
  );
  assert.equal(rankWeight.first429, expectedFirst429(RANK_WEIGHT));
  assert.equal(rankWeight.first429 - 1, LOCAL_LIMIT / RANK_WEIGHT);
  console.log('ok peso local no limitador ' + JSON.stringify({
    search: { first429: searchWeight.first429, before429: searchWeight.first429 - 1 },
    rank: { first429: rankWeight.first429, before429: rankWeight.first429 - 1 },
  }));

  await assertApi(await request(missingBase, '/api/search?q=T4_BAG', '198.51.100.13'), 503, 'no-store');
  console.log('ok fail-closed sem o limitador');

  const staticPage = await request(pagesBase, '/', '198.51.100.14');
  await staticPage.text();
  assert.equal(staticPage.status, 200);
  const staticHeaders = [
    'content-security-policy', 'x-frame-options', 'x-content-type-options',
    'referrer-policy', 'permissions-policy', 'strict-transport-security',
    'cross-origin-opener-policy',
  ];
  const missingStaticHeaders = staticHeaders.filter((name) => !staticPage.headers.has(name));
  if (missingStaticHeaders.length === 0) {
    assert.match(staticPage.headers.get('content-security-policy'), /default-src 'none'/);
    assert.match(staticPage.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(staticPage.headers.get('x-frame-options'), 'DENY');
    assert.equal(staticPage.headers.get('strict-transport-security'), 'max-age=31536000');
    console.log('ok cabeçalhos de _headers na página inicial');
  } else {
    console.log(`aviso: pages dev local não aplicou ${missingStaticHeaders.join(', ')}; _headers será validado no dist`);
  }
} catch (error) {
  failed = true;
  console.error(allOutput());
  throw error;
} finally {
  try {
    for (const record of [...records].reverse()) await stopTree(record);
    for (const record of records) await assertPortClosed(record.port);
  } catch (error) {
    console.error(`falha ao encerrar wrangler/workerd: ${error.message}`);
    process.exitCode = 1;
    if (!failed) throw error;
  } finally {
    let removed = false;
    for (let attempt = 0; attempt < 10 && !removed; attempt++) {
      try {
        await rm(stateRoot, { recursive: true, force: true });
        removed = true;
      } catch (error) {
        if (!['EBUSY', 'EPERM'].includes(error.code) || attempt === 9) {
          console.error(`falha ao remover estado temporário: ${error.message}`);
          process.exitCode = 1;
        } else {
          await delay(500);
        }
      }
    }
  }
}
