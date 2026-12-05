import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const apiUrl = process.env.CORE_API_UNDER_TEST
  ? pathToFileURL(process.env.CORE_API_UNDER_TEST).href
  : new URL('../src/api.ts', import.meta.url).href;
const { fetchGold, fetchPrices } = await import(apiUrl);

const response = { ok: true, async json() { return []; } };

test('deduplica chamadas concorrentes com a mesma chave', async (t) => {
  const previousFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return response;
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  const id = 'T4_CACHE_DEDUPE_AUDIT';
  await Promise.all([
    fetchPrices('west', [id]),
    fetchPrices('west', [id]),
  ]);
  assert.equal(calls, 1);
});

test('remove entradas antigas quando o cache atinge o limite', async (t) => {
  const previousFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return response;
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  const ids = Array.from({ length: 257 }, (_, i) => `T4_CACHE_LIMIT_AUDIT_${i}`);
  for (const id of ids) await fetchPrices('west', [id], { ttlMs: 600_000 });
  await fetchPrices('west', [ids[0]], { ttlMs: 600_000 });
  assert.equal(calls, 258);
});

test('rejeita chamadas únicas acima do teto em voo', async (t) => {
  const previousFetch = globalThis.fetch;
  const releases = [];
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Promise((resolve) => releases.push(() => resolve(response)));
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  const requests = Array.from({ length: 65 }, (_, i) =>
    fetchPrices('west', [`T4_CACHE_IN_FLIGHT_AUDIT_${i}`]),
  );
  const resultsPromise = Promise.allSettled(requests);
  await new Promise((resolve) => setTimeout(resolve, 10));
  for (const release of releases) release();
  const results = await resultsPromise;

  assert.equal(calls, 64);
  assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
});

test('interrompe a consulta quando o AODP não responde no prazo', async (t) => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options = {}) => {
    if (!options.signal) return response;
    return new Promise((_, reject) => {
      if (options.signal.aborted) reject(options.signal.reason);
      else options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
    });
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  await assert.rejects(
    fetchPrices('west', ['T4_CACHE_TIMEOUT_AUDIT'], { timeoutMs: 5 }),
    { name: 'TimeoutError' },
  );
});

test('consulta histórico de ouro no endpoint documentado com gzip e intervalo limitado', async (t) => {
  const previousFetch = globalThis.fetch;
  let requestedUrl;
  let requestedHeaders;
  globalThis.fetch = async (url, options = {}) => {
    requestedUrl = new URL(String(url));
    requestedHeaders = new Headers(options.headers);
    return response;
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  await fetchGold('west', 3);

  assert.equal(requestedUrl.pathname, '/api/v2/stats/gold');
  assert.equal(requestedUrl.searchParams.get('date'), new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10));
  assert.equal(requestedUrl.searchParams.get('end_date'), new Date().toISOString().slice(0, 10));
  assert.equal(requestedHeaders.get('accept-encoding'), 'gzip');
});
