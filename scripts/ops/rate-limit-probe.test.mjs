import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CONSENT_FLAG,
  MAX_TOTAL_REQUESTS,
  USER_AGENT,
  interpretWeight,
  parseArgs,
  runProbe,
} from './rate-limit-probe.mjs';

async function withServer(handler, run) {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  try {
    return await run(`http://127.0.0.1:${port}`);
  } finally {
    const closed = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections?.();
    await closed;
  }
}

const localOptions = (site, extra = {}) => ({
  site,
  consent: true,
  allowLocal: true,
  waitMs: 0,
  logger: () => {},
  ...extra,
});

test('a flag de consentimento é obrigatória e http só é aceito em allow-local', async () => {
  assert.throws(
    () => parseArgs(['--site', 'https://example.com']),
    (error) => error.exitCode === 2 && /obrigatória/.test(error.message),
  );
  assert.throws(
    () => parseArgs(['--site', 'http://example.com', CONSENT_FLAG]),
    /https/,
  );
  assert.throws(
    () => parseArgs(['--site', 'http://127.0.0.1:8080', CONSENT_FLAG]),
    /allow-local/,
  );
  const local = parseArgs(['--site', 'http://127.0.0.1:8080', CONSENT_FLAG, '--allow-local']);
  assert.equal(local.allowLocal, true);
  await assert.rejects(
    runProbe({
      site: 'http://127.0.0.1:1',
      consent: false,
      allowLocal: true,
      fetchImpl: async () => { throw new Error('rede não deve ser chamada'); },
    }),
    (error) => error.exitCode === 2,
  );

  const probe = fileURLToPath(new URL('./rate-limit-probe.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [probe, '--site', 'http://127.0.0.1:1', '--allow-local'], { encoding: 'utf8' });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /obrigatória/);
});

test('conta respostas, mantém sequentialidade e interpreta o peso 10', async () => {
  let searchCount = 0;
  let rankCount = 0;
  let active = 0;
  let maxActive = 0;
  const userAgents = [];
  await withServer((request, response) => {
    active++;
    maxActive = Math.max(maxActive, active);
    userAgents.push(request.headers['user-agent']);
    setTimeout(() => {
      active--;
      if (request.url.startsWith('/api/search')) {
        searchCount++;
        const status = searchCount === 20 ? 429 : 200;
        response.writeHead(status, { 'content-type': 'application/json', 'retry-after': '60' });
        response.end(status === 429 ? '{"error":"limited"}' : '{"results":[]}');
      } else {
        rankCount++;
        const status = rankCount === 2 ? 429 : 400;
        response.writeHead(status, { 'content-type': 'application/json', 'retry-after': '60' });
        response.end(status === 429 ? '{"error":"limited"}' : '{"error":"invalid enchants"}');
      }
    }, 2);
  }, async (site) => {
    const result = await runProbe(localOptions(site));
    assert.equal(result.totalRequests, 27);
    assert.equal(result.phases.A.records.length, 25);
    assert.equal(result.phases.A.first429, 20);
    assert.equal(result.phases.C.first429, 2);
    assert.equal(result.phases.A.records[20].index, 21);
    assert.equal(result.phases.A.records[19].retryAfter, '60');
    assert.equal(result.summary[0]['retry-after'], '60');
    assert.equal(result.interpretation, 'peso 10 foi aplicado');
    assert.equal(maxActive, 1);
    assert.ok(userAgents.every((agent) => agent === USER_AGENT));
  });
  assert.equal(searchCount, 25);
  assert.equal(rankCount, 2);
});

test('a interpretação distingue peso aplicado, não aplicado e inconclusivo', () => {
  assert.equal(interpretWeight(20, 2), 'peso 10 foi aplicado');
  assert.equal(interpretWeight(20, 20), 'peso NÃO aplicado');
  assert.equal(interpretWeight(20, 10), 'inconclusivo');
  assert.equal(interpretWeight(null, 2), 'inconclusivo');
});

test('o limite total de 200 é explícito e a guarda aborta antes de ultrapassar', async () => {
  assert.equal(MAX_TOTAL_REQUESTS, 200);
  let requests = 0;
  await withServer((request, response) => {
    requests++;
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end('{"results":[]}');
  }, async (site) => {
    await assert.rejects(
      runProbe(localOptions(site, { maxRequests: 3, phaseAMax: 10 })),
      /limite de segurança de 3 requisições/,
    );
    assert.equal(requests, 3);
  });
});

test('qualquer 5xx aborta a sonda imediatamente', async () => {
  let requests = 0;
  await withServer((request, response) => {
    requests++;
    response.writeHead(500, { 'content-type': 'application/json' });
    response.end('{"error":"boom"}');
  }, async (site) => {
    await assert.rejects(runProbe(localOptions(site)), /5xx.*abortada/);
    assert.equal(requests, 1);
  });
});
