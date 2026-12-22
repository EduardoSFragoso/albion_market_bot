import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { once } from 'node:events';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const botDir = path.join(root, 'apps', 'bot');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

async function stopTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    signalTree(child, 'SIGTERM');
  } else {
    signalTree(child, 'SIGTERM');
  }
  await Promise.race([once(child, 'exit'), delay(2000)]);
  if (child.exitCode === null && child.signalCode === null) {
    signalTree(child, 'SIGKILL');
    await Promise.race([once(child, 'exit'), delay(2000)]);
  }
}

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const publicKeyHex = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');
const port = await freePort();
const base = `http://127.0.0.1:${port}`;
let child;
let output = '';
let spawnError;

function signed(body, timestamp = String(Math.floor(Date.now() / 1000))) {
  const signature = sign(null, Buffer.from(`${timestamp}${body}`, 'utf8'), privateKey).toString('hex');
  return {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-signature-ed25519': signature,
      'x-signature-timestamp': timestamp,
    },
    body,
  };
}

async function request(pathname, options = {}) {
  return fetch(`${base}${pathname}`, { ...options, signal: AbortSignal.timeout(10_000) });
}

async function ping() {
  const response = await request('/interactions', signed(JSON.stringify({ type: 1 })));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { type: 1 });
}

try {
  child = spawn(process.execPath, [
    path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
    'dev', '--local', '--port', String(port), '--ip', '127.0.0.1',
    '--var', `DISCORD_PUBLIC_KEY:${publicKeyHex}`,
    '--var', 'DISCORD_APPLICATION_ID:123456789012345678',
    '--var', 'SITE_URL:http://127.0.0.1:1',
  ], {
    cwd: botDir,
    detached: true,
    env: { ...process.env, CI: 'true', NO_UPDATE_NOTIFIER: '1', WRANGLER_SEND_METRICS: 'false' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (chunk) => { output += chunk.toString(); });
  child.stderr.on('data', (chunk) => { output += chunk.toString(); });
  child.on('error', (error) => { spawnError = error; });

  const deadline = Date.now() + 60_000;
  let ready = false;
  while (Date.now() < deadline) {
    if (spawnError) throw spawnError;
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`wrangler dev exited before readiness\n${output}`);
    }
    try {
      const response = await request('/');
      if (response.status === 200) {
        assert.equal(await response.text(), 'albion-market-bot online');
        ready = true;
        break;
      }
    } catch {
      // O workerd ainda está subindo; o output é preservado para o timeout.
    }
    await delay(250);
  }
  if (!ready) throw new Error(`wrangler dev não ficou pronto em 60 s\n${output}`);
  console.log('ok GET /');

  await ping();
  console.log('ok PING assinado');

  const invalid = await request('/interactions', {
    ...signed(JSON.stringify({ type: 1 })),
    headers: {
      'content-type': 'application/json',
      'x-signature-ed25519': '0'.repeat(128),
      'x-signature-timestamp': String(Math.floor(Date.now() / 1000)),
    },
  });
  assert.equal(invalid.status, 401);
  console.log('ok assinatura inválida');

  const oldTimestamp = String(Math.floor(Date.now() / 1000) - 301);
  const expired = await request('/interactions', signed(JSON.stringify({ type: 1 }), oldTimestamp));
  assert.equal(expired.status, 401);
  console.log('ok timestamp fora da janela');

  const missing = await request('/interactions', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 1 }),
  });
  assert.equal(missing.status, 401);
  console.log('ok cabeçalhos ausentes');

  const malformedBody = '{"type":';
  const malformed = await request('/interactions', signed(malformedBody));
  assert.equal(malformed.status, 400);
  assert.equal(await malformed.text(), 'invalid JSON');
  console.log('ok JSON malformado assinado');

  const largeBody = 'x'.repeat(1024 * 1024);
  const large = await request('/interactions', signed(largeBody));
  assert.equal(large.status, 413);
  await large.text();
  await ping();
  console.log('ok corpo de 1 MiB e PING seguinte');

  const parallel = await Promise.all(Array.from({ length: 50 }, () => ping()));
  assert.equal(parallel.length, 50);
  console.log('ok 50 PINGs paralelos');
} finally {
  if (child) {
    try {
      await stopTree(child);
      if (child.exitCode === null && child.signalCode === null) {
        throw new Error('wrangler/workerd ainda está vivo após cleanup');
      }
    } catch (error) {
      console.error(`falha ao encerrar wrangler/workerd: ${error.message}`);
      process.exitCode = 1;
    }
  }
}
