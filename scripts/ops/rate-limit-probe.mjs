import http from 'node:http';
import https from 'node:https';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const MAX_TOTAL_REQUESTS = 200;
export const MAX_PHASE_REQUESTS = 70;
export const DEFAULT_PHASE_C_REQUESTS = 8;
export const REQUEST_TIMEOUT_MS = 15_000;
export const WAIT_AFTER_PHASE_A_MS = 65_000;
export const USER_AGENT = 'albion-market-bot-probe';
export const CONSENT_FLAG = '--i-understand-this-consumes-my-own-ip-quota';
export const NO_429_REUSED_MESSAGE = 'sem 429 em 8 requisições: com conexão reaproveitada isso indica que o peso NÃO foi aplicado OU que os contadores são por instância; repita com --fresh-connections e com 70 requisições na fase C';
export const INTERLEAVED_429_MESSAGE = '429 intercalados indicam contadores por instância';

const SEARCH_PATH = '/api/search?q=T4_BAG';
// invalid enchants is rejected by the Function after the limiter and before AODP.
const RANK_PATH = '/api/rank?enchants=9';
const USAGE = `Uso: node scripts/ops/rate-limit-probe.mjs --site <URL> ${CONSENT_FLAG} [--allow-local] [--fresh-connections]
A sonda consome a cota de IP da rede usada e pode causar 429 por cerca de 60 s.`;

export class ProbeUsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ProbeUsageError';
    this.exitCode = 2;
  }
}

const isLocalHostname = (hostname) =>
  ['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname);

export function validateSite(value, allowLocal = false) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ProbeUsageError(`URL do site inválida: ${value}`);
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new ProbeUsageError('A URL do site deve conter somente esquema e hostname, sem credenciais, query ou fragment');
  }
  const local = isLocalHostname(url.hostname);
  if (local && !allowLocal) {
    throw new ProbeUsageError('localhost é proibido sem --allow-local; use somente para teste local');
  }
  if (url.protocol !== 'https:' && !(allowLocal && local && url.protocol === 'http:')) {
    throw new ProbeUsageError('A sonda aceita somente https; http local exige --allow-local');
  }
  return url;
}

export function parseArgs(argv) {
  const options = { site: null, consent: false, allowLocal: false, freshConnections: false };
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    if (argument === '--site') {
      if (!argv[index + 1]) throw new ProbeUsageError('--site exige uma URL');
      options.site = argv[++index];
    } else if (argument === CONSENT_FLAG) {
      options.consent = true;
    } else if (argument === '--allow-local') {
      options.allowLocal = true;
    } else if (argument === '--fresh-connections') {
      options.freshConnections = true;
    } else {
      throw new ProbeUsageError(`argumento desconhecido: ${argument}`);
    }
  }
  if (!options.site) throw new ProbeUsageError('--site é obrigatório');
  if (!options.consent) {
    throw new ProbeUsageError(`A flag ${CONSENT_FLAG} é obrigatória: esta sonda consome a cota de IP da sua rede`);
  }
  options.site = validateSite(options.site, options.allowLocal).href;
  return options;
}

export function interpretWeight(first429A, first429C, context = {}) {
  const freshConnections = context.freshConnections === true;
  const phaseCRequests = context.phaseCRequests
    ?? (freshConnections ? MAX_PHASE_REQUESTS : DEFAULT_PHASE_C_REQUESTS);
  const interleaved429 = context.interleaved429 === true;
  if (!first429C) {
    if (!freshConnections && phaseCRequests === DEFAULT_PHASE_C_REQUESTS) return NO_429_REUSED_MESSAGE;
    const mode = freshConnections ? 'com conexões novas' : 'com conexão reaproveitada';
    return `sem 429 em ${phaseCRequests} requisições ${mode}: os contadores aproximados por instância podem explicar o resultado`;
  }
  if (interleaved429) return INTERLEAVED_429_MESSAGE;
  if (!first429A) return 'inconclusivo';
  if (first429A === first429C) return 'peso NÃO aplicado';
  // Around one tenth is the expected weighted result. The wide upper bound
  // accommodates the approximate nature of production counters.
  const weightedCeiling = Math.max(2, Math.ceil(first429A / 5));
  return first429C <= weightedCeiling ? 'peso 10 foi aplicado' : 'inconclusivo';
}

function countStatuses(records) {
  const counts = { 200: 0, 400: 0, 429: 0, '5xx': 0, other: 0 };
  for (const record of records) {
    if (record.status === 200 || record.status === 400 || record.status === 429) counts[record.status]++;
    else if (record.status >= 500 && record.status <= 599) counts['5xx']++;
    else counts.other++;
  }
  return counts;
}

function statusRuns(records) {
  const runs = [];
  for (const record of records) {
    const previous = runs.at(-1);
    if (previous?.status === record.status) previous.count++;
    else runs.push({ status: record.status, count: 1 });
  }
  return runs;
}

export function formatStatusBlocks(records) {
  return statusRuns(records).map((run) => `${run.status}x${run.count}`).join(' ');
}

export function classify429(records) {
  if (!records.some((record) => record.status === 429)) return 'sem 429';
  const limitedRuns = statusRuns(records).filter((run) => run.status === 429);
  return limitedRuns.length > 1 ? '429 intercalados' : '429 em bloco';
}

function phaseSummary(name, phase) {
  const counts = countStatuses(phase.records);
  const first = phase.records.find((record) => record.status === 429);
  return {
    fase: name,
    requisicoes: phase.records.length,
    '200': counts[200],
    '400': counts[400],
    '429': counts[429],
    '5xx': counts['5xx'],
    outros: counts.other,
    primeiro429: phase.first429 ?? '—',
    'retry-after': first?.retryAfter ?? '—',
    blocos: formatStatusBlocks(phase.records),
    padrao429: classify429(phase.records),
  };
}

async function waitCountdown(milliseconds, sleep, logger) {
  let remaining = milliseconds;
  while (remaining > 0) {
    logger(`Aguardando ${Math.ceil(remaining / 1000)} s para a janela do limitador...`);
    const step = Math.min(1000, remaining);
    await sleep(step);
    remaining -= step;
  }
}

// Node's fetch pools connections. The fresh mode uses a new, non-keep-alive
// agent and an explicit Connection: close header for each request instead.
function freshFetch(url, init) {
  const transport = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const agent = new transport.Agent({ keepAlive: false });
    const request = transport.request(url, {
      method: init.method,
      headers: { ...init.headers, connection: 'close' },
      agent,
      signal: init.signal,
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const status = response.statusCode ?? 500;
        const headers = new Headers();
        for (const [name, value] of Object.entries(response.headers)) {
          if (value === undefined) continue;
          if (Array.isArray(value)) {
            for (const item of value) headers.append(name, item);
          } else {
            headers.set(name, String(value));
          }
        }
        const body = Buffer.concat(chunks);
        try {
          if (status < 200 || status > 599) throw new Error(`status HTTP inválido: ${status}`);
          resolve(new Response([204, 205, 304].includes(status) ? null : body, { status, headers }));
        } catch (error) {
          reject(error);
        } finally {
          agent.destroy();
        }
      });
      response.on('error', (error) => {
        agent.destroy();
        reject(error);
      });
    });
    request.on('error', (error) => {
      agent.destroy();
      reject(error);
    });
    request.end();
  });
}

export async function runProbe(options) {
  if (!options.consent) {
    throw new ProbeUsageError(`A flag ${CONSENT_FLAG} é obrigatória: esta sonda consome a cota de IP da sua rede`);
  }
  const site = validateSite(options.site, options.allowLocal);
  const freshConnections = options.freshConnections === true;
  const maxRequests = Math.min(options.maxRequests ?? MAX_TOTAL_REQUESTS, MAX_TOTAL_REQUESTS);
  const phaseAMax = Math.min(options.phaseAMax ?? MAX_PHASE_REQUESTS, MAX_PHASE_REQUESTS);
  const phaseCDefault = freshConnections ? MAX_PHASE_REQUESTS : DEFAULT_PHASE_C_REQUESTS;
  const phaseCMax = Math.min(options.phaseCMax ?? phaseCDefault, phaseCDefault);
  const afterFirst429 = options.afterFirst429 ?? 5;
  const waitMs = options.waitMs ?? WAIT_AFTER_PHASE_A_MS;
  const timeoutMs = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
  const fetcher = freshConnections
    ? (options.freshFetchImpl ?? options.fetchImpl ?? freshFetch)
    : (options.fetchImpl ?? fetch);
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const logger = options.logger ?? console.log;
  let totalRequests = 0;

  async function request(pathname, phase, index) {
    if (totalRequests >= maxRequests) {
      throw new Error(`limite de segurança de ${maxRequests} requisições atingido`);
    }
    totalRequests++;
    const started = Date.now();
    let response;
    try {
      response = await fetcher(new URL(pathname, site), {
        method: 'GET',
        headers: {
          'user-agent': USER_AGENT,
          accept: 'application/json',
          ...(freshConnections ? { connection: 'close' } : {}),
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new Error(`falha de rede na fase ${phase}, requisição ${index}: ${error.message}`);
    }
    const body = await response.text();
    const record = {
      phase,
      index,
      total: totalRequests,
      status: response.status,
      retryAfter: response.headers.get('retry-after'),
      at: new Date().toISOString(),
      durationMs: Date.now() - started,
      body: body.slice(0, 200),
    };
    if (response.status >= 500 && response.status <= 599) {
      throw new Error(`5xx na fase ${phase}, requisição ${index}: ${response.status}; sonda abortada`);
    }
    return record;
  }

  async function phaseA() {
    const records = [];
    let first429 = null;
    for (let index = 1; index <= phaseAMax; index++) {
      const record = await request(SEARCH_PATH, 'A', index);
      records.push(record);
      if (record.status === 429) {
        if (first429 === null) first429 = index;
        if (!freshConnections) break;
      }
    }
    if (!freshConnections && first429 !== null) {
      for (let extra = 1; extra <= afterFirst429; extra++) {
        const record = await request(SEARCH_PATH, 'A', records.length + 1);
        records.push(record);
      }
    }
    return { name: 'A', records, first429 };
  }

  async function phaseC() {
    const records = [];
    let first429 = null;
    for (let index = 1; index <= phaseCMax; index++) {
      const record = await request(RANK_PATH, 'C', index);
      records.push(record);
      if (record.status === 429) {
        if (first429 === null) first429 = index;
        if (!freshConnections) break;
      }
    }
    return { name: 'C', records, first429 };
  }

  const phaseAResult = await phaseA();
  await waitCountdown(waitMs, sleep, logger);
  const phaseCResult = await phaseC();
  const interleavedPhases = [phaseAResult, phaseCResult]
    .filter((phase) => classify429(phase.records) === '429 intercalados')
    .map((phase) => phase.name);
  const interpretation = interpretWeight(phaseAResult.first429, phaseCResult.first429, {
    freshConnections,
    phaseCRequests: phaseCResult.records.length,
    interleaved429: interleavedPhases.includes('C'),
  });
  const phaseNote = interleavedPhases.includes('A')
    ? `; ${INTERLEAVED_429_MESSAGE} (fase A)`
    : '';
  const phases = { A: phaseAResult, C: phaseCResult };
  const summary = [
    phaseSummary('A', phaseAResult),
    { fase: 'B (espera)', requisicoes: 0, '200': 0, '400': 0, '429': 0, '5xx': 0, outros: 0, primeiro429: '—', 'retry-after': '—', blocos: '—', padrao429: '—' },
    phaseSummary('C', phaseCResult),
  ];
  return {
    phases,
    summary,
    interpretation: `${interpretation}${phaseNote}`,
    totalRequests,
    freshConnections,
    interleavedPhases,
  };
}

export function printReport(result, logger = console.log) {
  logger('Resumo da sonda:');
  console.table(result.summary);
  for (const phase of Object.values(result.phases)) {
    const phaseResult = result.summary.find((entry) => entry.fase === phase.name);
    logger(`Fase ${phase.name}: ${phaseResult.blocos} — ${phaseResult.padrao429}`);
    if (phaseResult.padrao429 === '429 intercalados') {
      logger(`${INTERLEAVED_429_MESSAGE} (fase ${phase.name})`);
    }
    logger(`Responses da fase ${phase.name}:`);
    console.table(phase.records.map((record) => ({
      fase: record.phase,
      indice: record.index,
      status: record.status,
      'retry-after': record.retryAfter ?? '—',
      tempo: record.at,
      duracao_ms: record.durationMs,
    })));
  }
  logger(`Interpretação: ${result.interpretation}`);
  logger(`Total de requisições: ${result.totalRequests}`);
}

export async function main(argv = process.argv.slice(2)) {
  try {
    const options = parseArgs(argv);
    const result = await runProbe(options);
    printReport(result);
  } catch (error) {
    if (error instanceof ProbeUsageError) {
      console.error(error.message);
      console.error(USAGE);
      process.exitCode = error.exitCode;
    } else {
      console.error(`Sonda abortada: ${error.message}`);
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
