import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CONSENT_FLAG,
  DEFAULT_PHASE_C_REQUESTS,
  INTERLEAVED_429_MESSAGE,
  MAX_PHASE_REQUESTS,
  MAX_TOTAL_REQUESTS,
  NO_429_REUSED_MESSAGE,
  USER_AGENT,
  classify429,
  formatStatusBlocks,
  interpretWeight,
  parseArgs,
  printReport,
  runProbe,
} from './rate-limit-probe.mjs';

async function withServer(handler, run, setup) {
  const server = http.createServer(handler);
  setup?.(server);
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

test('a interpretação distingue peso, ausência de 429 e intercalamento', () => {
  assert.equal(interpretWeight(20, 2), 'peso 10 foi aplicado');
  assert.equal(interpretWeight(20, 20), 'peso NÃO aplicado');
  assert.equal(interpretWeight(20, 10), 'inconclusivo');
  assert.equal(interpretWeight(null, 2), 'inconclusivo');
  assert.equal(interpretWeight(20, null), NO_429_REUSED_MESSAGE);
  assert.equal(
    interpretWeight(20, null, { phaseCRequests: 8 }),
    'sem 429 em 8 requisições: com conexão reaproveitada isso indica que o peso NÃO foi aplicado OU que os contadores são por instância; repita com --fresh-connections e com 70 requisições na fase C',
  );
  assert.equal(
    interpretWeight(20, 2, { interleaved429: true }),
    INTERLEAVED_429_MESSAGE,
  );
});

test('o modo fresh usa transporte próprio e envia Connection: close', async () => {
  let freshCalls = 0;
  let normalCalls = 0;
  const result = await runProbe(localOptions('http://127.0.0.1:1', {
    freshConnections: true,
    phaseAMax: 1,
    phaseCMax: 1,
    freshFetchImpl: async (url, init) => {
      freshCalls++;
      assert.equal(init.headers.connection, 'close');
      const status = url.pathname === '/api/search' ? 200 : 400;
      return new Response(status === 200 ? '{"results":[]}' : '{"error":"invalid"}', { status });
    },
    fetchImpl: async () => {
      normalCalls++;
      throw new Error('o pool normal não deve ser usado');
    },
  }));
  assert.equal(freshCalls, 2);
  assert.equal(normalCalls, 0);
  assert.equal(result.totalRequests, 2);
});

test('--fresh-connections abre uma conexão nova e envia Connection: close', async () => {
  let connections = 0;
  let requests = 0;
  const connectionHeaders = [];
  await withServer((request, response) => {
    requests++;
    connectionHeaders.push(request.headers.connection);
    const status = request.url.startsWith('/api/search') ? 200 : 400;
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(status === 200 ? '{"results":[]}' : '{"error":"invalid enchants"}');
  }, async (site) => {
    const result = await runProbe(localOptions(site, {
      freshConnections: true,
      phaseAMax: 3,
      phaseCMax: 4,
    }));
    assert.equal(result.totalRequests, 7);
    assert.equal(result.freshConnections, true);
    assert.equal(connections, result.totalRequests);
    assert.ok(connectionHeaders.every((value) => value === 'close'));
  }, (server) => server.on('connection', () => { connections++; }));
  assert.equal(requests, 7);
  const parsed = parseArgs(['--site', 'https://example.com', CONSENT_FLAG, '--fresh-connections']);
  assert.equal(parsed.freshConnections, true);
});

test('o resumo mostra blocos e interpreta 429 intercalados', async () => {
  let searchCount = 0;
  let rankCount = 0;
  const searchStatuses = [200, 200, 429, 429, 200, 429];
  await withServer((request, response) => {
    let status;
    if (request.url.startsWith('/api/search')) {
      status = searchStatuses[searchCount++] ?? 200;
    } else {
      rankCount++;
      status = rankCount === 2 ? 429 : 400;
    }
    response.writeHead(status, { 'content-type': 'application/json', 'retry-after': '60' });
    response.end(status === 200 ? '{"results":[]}' : '{"error":"limited"}');
  }, async (site) => {
    const result = await runProbe(localOptions(site, {
      freshConnections: true,
      phaseAMax: 6,
      phaseCMax: 2,
    }));
    assert.equal(result.summary[0].blocos, '200x2 429x2 200x1 429x1');
    assert.equal(result.summary[0].padrao429, '429 intercalados');
    assert.equal(result.interpretation, `peso 10 foi aplicado; ${INTERLEAVED_429_MESSAGE} (fase A)`);
    assert.deepEqual(result.interleavedPhases, ['A']);
    const lines = [];
    const originalTable = console.table;
    console.table = () => {};
    try {
      printReport(result, (line) => lines.push(line));
    } finally {
      console.table = originalTable;
    }
    assert.ok(lines.some((line) => line.includes('200x2 429x2 200x1 429x1')));
    assert.ok(lines.some((line) => line.includes(INTERLEAVED_429_MESSAGE) && line.includes('fase A')));
  });
  const block = [{ status: 200 }, { status: 429 }, { status: 429 }, { status: 200 }];
  const interleaved = [{ status: 429 }, { status: 400 }, { status: 429 }];
  assert.equal(formatStatusBlocks(block), '200x1 429x2 200x1');
  assert.equal(classify429(block), '429 em bloco');
  assert.equal(classify429(interleaved), '429 intercalados');
  assert.equal(classify429([{ status: 400 }]), 'sem 429');
});

test('o modo com conexões novas limita cada fase a 70 requisições', async () => {
  assert.equal(MAX_PHASE_REQUESTS, 70);
  assert.equal(DEFAULT_PHASE_C_REQUESTS, 8);
  let rankRequests = 0;
  await withServer((request, response) => {
    if (!request.url.startsWith('/api/search')) rankRequests++;
    const status = request.url.startsWith('/api/search') ? 200 : 400;
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(status === 200 ? '{"results":[]}' : '{"error":"invalid enchants"}');
  }, async (site) => {
    const result = await runProbe(localOptions(site, {
      freshConnections: true,
      phaseAMax: 1,
      phaseCMax: 100,
    }));
    assert.equal(result.phases.C.records.length, 70);
    assert.equal(result.totalRequests, 71);
  });
  assert.equal(rankRequests, 70);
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
