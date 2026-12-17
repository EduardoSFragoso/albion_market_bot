import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const workerUrl = process.env.WORKER_UNDER_TEST
  ? pathToFileURL(process.env.WORKER_UNDER_TEST).href
  : new URL('../src/worker.ts', import.meta.url).href;
const { default: worker } = await import(workerUrl);

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const publicKeyHex = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');
const env = {
  SITE_URL: 'https://site.example',
  DISCORD_PUBLIC_KEY: publicKeyHex,
  DISCORD_APPLICATION_ID: '1234567890',
};
const ctx = { waitUntil() {} };

function signedRequest(timestamp = String(Math.floor(Date.now() / 1000)), interaction = { type: 1 }) {
  const body = JSON.stringify(interaction);
  const signature = sign(null, Buffer.from(`${timestamp}${body}`), privateKey).toString('hex');
  return new Request('https://bot.example/interactions', {
    method: 'POST',
    headers: {
      'x-signature-ed25519': signature,
      'x-signature-timestamp': timestamp,
    },
    body,
  });
}

test('Discord assina o PING e recebe PONG', async () => {
  const response = await worker.fetch(signedRequest(), env, ctx);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { type: 1 });
});

test('GET mantém healthcheck e método diferente de POST é rejeitado', async () => {
  const health = await worker.fetch(new Request('https://bot.example/'), env, ctx);
  const rejected = await worker.fetch(new Request('https://bot.example/', { method: 'PUT' }), env, ctx);
  assert.equal(health.status, 200);
  assert.equal(await health.text(), 'albion-market-bot online');
  assert.equal(rejected.status, 405);
});

test('comando desconhecido responde no formato de mensagem do Discord sem chamar APIs', async (t) => {
  const previousFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('{}'); };
  t.after(() => { globalThis.fetch = previousFetch; });

  const response = await worker.fetch(signedRequest(undefined, {
    type: 2,
    data: { id: 'command-1', name: 'desconhecido' },
  }), env, ctx);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    type: 4,
    data: { content: '❓ Comando desconhecido: `/desconhecido`.' },
  });
  assert.equal(calls, 0);
});

test('preco responde sincronamente com resumo por cidade e melhor rota', async (t) => {
  const previousFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    calls.push(url);
    if (url.pathname.endsWith('/api/search')) {
      return Response.json({ results: [{ id: 'T4_BAG', en: 'Bag', pt: 'Bolsa', tier: 4, ench: 0, cat: 'bag', craftable: 1 }] });
    }
    if (url.pathname.endsWith('/api/prices')) {
      return Response.json({ prices: [
        { item_id: 'T4_BAG', city: 'Thetford', quality: 1, sell_price_min: 100, buy_price_max: 70 },
        { item_id: 'T4_BAG', city: 'Fort Sterling', quality: 1, sell_price_min: 120, buy_price_max: 90 },
      ] });
    }
    if (url.pathname.endsWith('/api/flip')) {
      return Response.json({ best: { buyCity: 'Thetford', sellCity: 'Fort Sterling', profitPerUnit: 10, profitPct: 0.1 } });
    }
    throw new Error('unexpected API request');
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  const response = await worker.fetch(signedRequest(undefined, {
    type: 2,
    data: {
      id: 'command-preco', name: 'preco',
      options: [{ name: 'item', value: 'Bolsa', type: 3 }],
    },
  }), env, ctx);
  const message = await response.json();

  assert.equal(response.status, 200);
  assert.equal(message.type, 4);
  assert.deepEqual(calls.map((url) => url.pathname.split('/').at(-1)), ['search', 'prices', 'flip']);
  assert.equal(message.data.embeds[0].title, 'Bolsa — preços');
  assert.match(message.data.embeds[0].fields[0].value, /Thetford/);
  assert.match(message.data.embeds[0].fields[0].value, /Fort Sterling/);
  assert.equal(message.data.embeds[0].fields.at(-1).name, '🚚 Melhor rota');
});

test('craft mostra materiais, custo, receita e lucro líquido', async (t) => {
  const previousFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    calls.push(url);
    if (url.pathname.endsWith('/api/craft')) {
      return Response.json({
        recipe: { resources: [{ id: 'T4_CLOTH', count: 2 }], amount: 1 },
        result: {
          ok: true, outputId: 'T4_BAG', amountPerCraft: 1,
          materials: [{ id: 'T4_CLOTH', countPerCraft: 2, effectiveCount: 1.7, unitPrice: 100, cost: 170, missingPrice: false }],
          materialCost: 170, totalCost: 170, salePrice: 500, revenue: 450,
          profit: 280, profitPctOfCost: 280 / 170, missingCities: [],
        },
        cheapest: [{ id: 'T4_CLOTH', city: 'Bridgewatch', unitPrice: 100 }],
      });
    }
    if (url.pathname.endsWith('/api/search')) {
      return Response.json({ results: [{ id: 'T4_CLOTH', en: 'Cloth', pt: 'Tecido', tier: 4, ench: 0, cat: 'material', craftable: 0 }] });
    }
    throw new Error('unexpected API request');
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  const response = await worker.fetch(signedRequest(undefined, {
    type: 2,
    data: {
      id: 'command-craft', name: 'craft',
      options: [
        { name: 'item', value: 'T4_BAG', type: 3 },
        { name: 'cidade_compra', value: 'Bridgewatch', type: 3 },
        { name: 'cidade_venda', value: 'Black Market', type: 3 },
        { name: 'rrr', value: 0.15, type: 10 },
      ],
    },
  }), env, ctx);
  const message = await response.json();

  assert.equal(message.type, 4);
  assert.equal(message.data.embeds[0].title, 'T4_BAG — fabricação');
  assert.equal(message.data.embeds[0].fields[0].name, '🧱 Materiais');
  assert.match(message.data.embeds[0].fields[0].value, /Tecido ×2/);
  assert.equal(message.data.embeds[0].fields[2].name, 'Receita (Black Market)');
  assert.match(message.data.embeds[0].fields[3].value, /280/);
  // campo de cidade mais barata: lista por material da API, cidade única →
  // resume em custo médio (nunca "undefined"/NaN)
  const cheapestField = message.data.embeds[0].fields.at(-1);
  assert.match(cheapestField.name, /Cidade mais barata/);
  assert.match(cheapestField.value, /Bridgewatch/);
  assert.match(cheapestField.value, /100/);
  assert.doesNotMatch(cheapestField.value, /undefined|NaN/);
  assert.deepEqual(calls.map((url) => url.pathname.split('/').at(-1)), ['craft', 'search']);
  assert.equal(calls[0].searchParams.get('buyCity'), 'Bridgewatch');
  assert.equal(calls[0].searchParams.get('rrr'), '0.15');
});

test('lucro monta as rotas entre cidades com impostos base', async (t) => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    assert.equal(url.pathname, '/api/flip');
    return Response.json({ prices: [
      { item_id: 'T4_BAG', city: 'Thetford', quality: 1, sell_price_min: 100, buy_price_max: 70 },
      { item_id: 'T4_BAG', city: 'Fort Sterling', quality: 1, sell_price_min: 200, buy_price_max: 180 },
    ], best: null });
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  const response = await worker.fetch(signedRequest(undefined, {
    type: 2,
    data: { id: 'command-lucro', name: 'lucro', options: [{ name: 'item', value: 'T4_BAG', type: 3 }] },
  }), env, ctx);
  const message = await response.json();

  assert.equal(message.type, 4);
  assert.equal(message.data.embeds[0].title, 'T4_BAG — top rotas de lucro');
  assert.match(message.data.embeds[0].fields[0].value, /Thetford.*Fort Sterling/);
  assert.match(message.data.embeds[0].fields[1].value, /Thetford.*Fort Sterling/);
  assert.match(message.data.embeds[0].footer.text, /8%.*2\.5%/);
});

test('encantamento compara preço pronto e craft com o preset padrão de RRR', async (t) => {
  const previousFetch = globalThis.fetch;
  let requestUrl;
  globalThis.fetch = async (input) => {
    requestUrl = new URL(String(input));
    return Response.json({
      server: 'west', baseId: 'T4_BAG',
      rows: [{
        ench: 0, outputId: 'T4_BAG', en: 'Bag', pt: 'Bolsa', hasRecipe: true,
        buyPrice: 1000, buyCity: 'Bridgewatch', craftCost: 1200, craftCities: 'Caerleon',
        missing: [], cheaper: 'buy', savings: 200, savingsPct: 0.2,
      }],
    });
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  const response = await worker.fetch(signedRequest(undefined, {
    type: 2,
    data: { id: 'command-enchant', name: 'encantamento', options: [{ name: 'item', value: 'T4_BAG', type: 3 }] },
  }), env, ctx);
  const message = await response.json();

  assert.equal(message.type, 4);
  assert.equal(message.data.embeds[0].title, 'T4_BAG — comprar pronto vs. craftar');
  assert.match(message.data.embeds[0].fields[0].value, /comprar pronto: 1\.000/);
  assert.match(message.data.embeds[0].fields[0].value, /craftar: 1\.200/);
  assert.match(message.data.embeds[0].fields[0].value, /comprar pronto.*20% mais barato/);
  assert.equal(requestUrl.pathname, '/api/enchant');
  assert.equal(requestUrl.searchParams.get('rrr'), '0.152');
});

test('oportunidades responde deferred e edita a resposta original pelo webhook', async (t) => {
  const previousFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.startsWith('https://site.example/api/rank?')) {
      return Response.json({ universeSize: 0, entries: [] });
    }
    return new Response(null, { status: 204 });
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  let deferredWork;
  const interaction = {
    type: 2,
    application_id: '1234567890',
    token: 'one-time-interaction-token',
    data: { id: 'command-2', name: 'oportunidades', options: [] },
  };
  const response = await worker.fetch(signedRequest(undefined, interaction), env, {
    waitUntil(promise) { deferredWork = promise; },
  });

  assert.deepEqual(await response.json(), { type: 5 });
  await deferredWork;
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url.startsWith('https://site.example/api/rank?'), true);
  assert.equal(calls[1].url, 'https://discord.com/api/v10/webhooks/1234567890/one-time-interaction-token/messages/@original');
  assert.equal(calls[1].init.method, 'PATCH');
  assert.match(calls[1].init.body, /Nenhuma oportunidade encontrada/);
});

test('assinatura Ed25519 inválida recebe 401', async () => {
  const request = signedRequest();
  const headers = new Headers(request.headers);
  headers.set('x-signature-ed25519', '0'.repeat(128));
  const invalidRequest = new Request(request, { headers });
  const response = await worker.fetch(invalidRequest, env, ctx);
  assert.equal(response.status, 401);
});

test('assinatura válida fora da janela de tempo recebe 401', async () => {
  const timestamps = ['0', String(Math.floor(Date.now() / 1000) + 301)];
  for (const timestamp of timestamps) {
    const response = await worker.fetch(signedRequest(timestamp), env, ctx);
    assert.equal(response.status, 401);
  }
});

test('rejeita corpo acima do limite antes de verificar assinatura', async () => {
  const request = new Request('https://bot.example/interactions', {
    method: 'POST',
    headers: {
      'x-signature-ed25519': '0'.repeat(128),
      'x-signature-timestamp': String(Math.floor(Date.now() / 1000)),
    },
    body: 'x'.repeat(64 * 1024 + 1),
  });

  const response = await worker.fetch(request, env, ctx);
  assert.equal(response.status, 413);
});

test('craft com cidade_venda=melhor passa sellCity=best e mostra a cidade resolvida', async (t) => {
  const previousFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    calls.push(url);
    if (url.pathname.endsWith('/api/craft')) {
      return Response.json({
        sellCity: 'Martlock',
        recipe: { resources: [{ id: 'T4_CLOTH', count: 2 }], amount: 1 },
        result: {
          ok: true, outputId: 'T4_BAG', amountPerCraft: 1,
          materials: [{ id: 'T4_CLOTH', countPerCraft: 2, effectiveCount: 1.7, unitPrice: 100, cost: 170, missingPrice: false }],
          materialCost: 170, totalCost: 170, salePrice: 500, revenue: 450,
          profit: 280, profitPctOfCost: 280 / 170, missingCities: [],
        },
        cheapest: [{ id: 'T4_CLOTH', city: 'Bridgewatch', unitPrice: 100 }],
      });
    }
    if (url.pathname.endsWith('/api/search')) {
      return Response.json({ results: [{ id: 'T4_CLOTH', en: 'Cloth', pt: 'Tecido', tier: 4, ench: 0, cat: 'material', craftable: 0 }] });
    }
    throw new Error('unexpected API request');
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  const response = await worker.fetch(signedRequest(undefined, {
    type: 2,
    data: {
      id: 'command-craft-best', name: 'craft',
      options: [
        { name: 'item', value: 'T4_BAG', type: 3 },
        { name: 'cidade_venda', value: 'best', type: 3 },
        { name: 'incluir_risco', value: true, type: 5 },
      ],
    },
  }), env, ctx);
  const message = await response.json();

  assert.equal(message.type, 4);
  assert.equal(calls[0].searchParams.get('sellCity'), 'best');
  assert.equal(calls[0].searchParams.get('risky'), '1');
  // cidade resolvida pela API aparece no rodapé e no campo de receita
  assert.match(message.data.embeds[0].footer.text, /Venda em Martlock/);
  assert.equal(message.data.embeds[0].fields[2].name, 'Receita (Martlock)');
});

test('oportunidades ordena por lucro líquido por padrão e aceita margem', async (t) => {
  const previousFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    calls.push(url);
    return Response.json({ universeSize: 10, entries: [] });
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  await worker.fetch(signedRequest(undefined, {
    type: 2, data: { id: 'c1', name: 'oportunidades', options: [] },
  }), env, ctx);
  await new Promise((resolve) => setTimeout(resolve, 10)); // deferred: espera o followup
  await worker.fetch(signedRequest(undefined, {
    type: 2,
    data: { id: 'c2', name: 'oportunidades', options: [{ name: 'ordenar', value: 'margem', type: 3 }] },
  }), env, ctx);
  await new Promise((resolve) => setTimeout(resolve, 10));

  const rankCalls = calls.filter((u) => u.pathname.endsWith('/api/rank'));
  assert.equal(rankCalls.length, 2);
  assert.equal(rankCalls[0].searchParams.get('sort'), 'profit');
  assert.equal(rankCalls[1].searchParams.get('sort'), 'profitPct');
});

test('encantamento mostra o plano de compra por cidade', async (t) => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/api/enchant')) {
      return Response.json({
        baseId: 'T4_BAG',
        rows: [{
          ench: 1, outputId: 'T4_BAG@1', en: 'Adept\u2019s Bag', pt: 'Bolsa do Adepto',
          hasRecipe: true, buyPrice: 9500, buyCity: 'Bridgewatch', craftCost: 15331, craftCities: 'Lymhurst+Caerleon',
          buyPlan: [
            { city: 'Lymhurst', total: 500, items: [{ id: 'T4_LEATHER', en: 'Leather', pt: 'Couro', count: 16.96, unitPrice: 29.5, subtotal: 500 }] },
            { city: 'Caerleon', total: 300, items: [{ id: 'T4_CLOTH', en: 'Cloth', pt: 'Tecido', count: 20, unitPrice: 15, subtotal: 300 }] },
          ],
          missing: [], cheaper: 'buy', savings: 5831, savingsPct: 0.38,
        }],
      });
    }
    throw new Error('unexpected API request');
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  const response = await worker.fetch(signedRequest(undefined, {
    type: 2, data: { id: 'c-ench', name: 'encantamento', options: [{ name: 'item', value: 'T4_BAG', type: 3 }] },
  }), env, ctx);
  const message = await response.json();

  assert.equal(message.type, 4);
  const field = message.data.embeds[0].fields[0].value;
  assert.match(field, /📍 Lymhurst: 16,96× Couro/);
  assert.match(field, /Caerleon: 20× Tecido/);
});

test('diarios compara rodar o job vs vender o journal cheio', async (t) => {
  const previousFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    calls.push(url);
    if (url.pathname.endsWith('/api/journals')) {
      return Response.json({
        server: 'west', type: 'ore', tier: 4, buyCity: 'Caerleon', sellCity: 'Martlock',
        result: {
          ok: true, journalId: 'T4_JOURNAL_ORE_FULL', fillFame: 0,
          journalCost: 8000, journalCostSource: 'market',
          fullJournalPrice: 30000, sellFullNet: 27150,
          returns: [{ id: 'T4_ORE', count: 38, unitPrice: 200, value: 7600, missingPrice: false }],
          grossValue: 7600, netValue: 6855, profit: 6855, firstCycleProfit: -1145,
          missingPrice: false,
        },
      });
    }
    throw new Error('unexpected API request');
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  const response = await worker.fetch(signedRequest(undefined, {
    type: 2,
    data: {
      id: 'c-diarios', name: 'diarios',
      options: [{ name: 'tipo', value: 'ore', type: 3 }, { name: 'cidade_venda', value: 'best', type: 3 }],
    },
  }), env, ctx);
  const message = await response.json();

  assert.equal(message.type, 4);
  assert.equal(calls[0].searchParams.get('sellCity'), 'best');
  assert.equal(calls[0].searchParams.get('type'), 'ore');
  assert.match(message.data.embeds[0].title, /Minério.*T4/);
  assert.match(message.data.embeds[0].fields[0].value, /6\.855/);
  assert.match(message.data.embeds[0].fields[1].name, /Martlock/);
  assert.match(message.data.embeds[0].footer.text, /Venda em Martlock/);
});

// Mock do /api/transmute no contrato REAL da Function (a API devolve
// stationFeePer100Nutrition — nunca stationFeePct, campo morto de 2026-12-16).
function mockTransmuteApi(calls) {
  return async (input) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    calls.push(url);
    if (url.pathname.endsWith('/api/transmute')) {
      return Response.json({
        server: 'west', buyCity: 'Caerleon', sellCity: 'Bridgewatch',
        result: {
          ok: true, sourceId: 'T5_ORE', targetId: 'T6_ORE', quantity: 100,
          totalFeeWithStation: 125000, stationFeePer100Nutrition: Number(url.searchParams.get('stationFee') ?? 0),
          sourceUnitPrice: 1000, sourceMissing: false,
          unitCost: 2250, totalCost: 225000,
          targetUnitPrice: 2500, targetMissing: false,
          totalRevenue: 230000, profit: 5000,
          directBuyUnitPrice: 2400, directBuyTotal: 240000, directBuyMissing: false,
        },
      });
    }
    if (url.pathname.endsWith('/api/search')) {
      return Response.json({ results: [{ id: 'T5_ORE', en: 'Ore', pt: 'Minério', tier: 5, ench: 0, cat: 'material', craftable: 0 }] });
    }
    throw new Error('unexpected API request');
  };
}

test('transmutar compara transmutar vs comprar o destino pronto', async (t) => {
  const previousFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = mockTransmuteApi(calls);
  t.after(() => { globalThis.fetch = previousFetch; });

  const response = await worker.fetch(signedRequest(undefined, {
    type: 2, data: { id: 'c-transm', name: 'transmutar', options: [] },
  }), env, ctx);
  const message = await response.json();

  assert.equal(message.type, 4);
  assert.equal(calls[0].searchParams.get('fromTier'), '5');
  assert.equal(calls[0].searchParams.get('toTier'), '6');
  assert.match(message.data.embeds[0].title, /Minério/);
  assert.match(message.data.embeds[0].fields[0].value, /5\.000/);
  assert.match(message.data.embeds[0].fields.at(-1).value, /mais barato/);
});

test('transmutar envia taxa_estacao à API com clamp 0–1.000.000', async (t) => {
  const cases = [
    { opts: [{ name: 'taxa_estacao', type: 4, value: 500 }], expected: '500' },
    { opts: [], expected: null },
    { opts: [{ name: 'taxa_estacao', type: 4, value: 1000000 }], expected: '1000000' },
    { opts: [{ name: 'taxa_estacao', type: 4, value: 5000000 }], expected: '1000000' },
  ];
  for (const { opts, expected } of cases) {
    const previousFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = mockTransmuteApi(calls);
    t.after(() => { globalThis.fetch = previousFetch; });

    const response = await worker.fetch(signedRequest(undefined, {
      type: 2, data: { id: 'c-transm-fee', name: 'transmutar', options: opts },
    }), env, ctx);
    assert.equal((await response.json()).type, 4);
    if (expected === null) {
      assert.equal(calls[0].searchParams.has('stationFee'), false,
        `stationFee não deveria ir à API (caso ${JSON.stringify(opts)})`);
    } else {
      assert.equal(calls[0].searchParams.get('stationFee'), expected,
        `stationFee na URL (caso ${JSON.stringify(opts)})`);
    }
  }
});

test('fundicao mostra a rota mais barata e compara com comprar pronto', async (t) => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/api/foundry')) {
      return Response.json({
        server: 'west', item: 'T4_RUNE_BENEFACTOR', buyCity: 'Caerleon', sellCity: 'Caerleon',
        result: {
          ok: true, targetId: 'T4_RUNE_BENEFACTOR', quantity: 1,
          routes: [
            { kind: 'combine', craftCost: 1000, yield: 1, crafts: 1, totalCost: 1000, perUnit: 1000, missingPrice: false },
            { kind: 'silver', craftCost: 1500, yield: 1, crafts: 1, totalCost: 1500, perUnit: 1500, missingPrice: false },
          ],
          bestRoute: 0, bestCost: 1000,
          directBuyUnitPrice: 1200, directBuyTotal: 1200, directBuyMissing: false,
          sellNetUnit: 1100, sellNetTotal: 1100,
        },
      });
    }
    throw new Error('unexpected API request');
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  const response = await worker.fetch(signedRequest(undefined, {
    type: 2,
    data: { id: 'c-fnd', name: 'fundicao', options: [{ name: 'item', value: 'T4_RUNE_BENEFACTOR', type: 3 }] },
  }), env, ctx);
  const message = await response.json();

  assert.equal(message.type, 4);
  assert.match(message.data.embeds[0].title, /fundição \(1×\)/);
  assert.match(message.data.embeds[0].fields[0].value, /combinar 5×/);
  assert.match(message.data.embeds[0].fields.at(-1).value, /200/);
});

test('faccao ranqueia itens por prata/1.000 Favor com a SE como referência', async (t) => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/api/faction')) {
      return Response.json({
        server: 'west', sellMode: 'instant',
        result: {
          ok: true, missingIds: ['UNIQUE_LOOTCHEST_FACTIONCAMPAIGN_REWARD_CAERLEON_01'],
          seSilverPerFavor: 40,
          rows: [
            { id: 'UNIQUE_GVGTOKEN_GENERIC', category: 'se', favor: 150, factions: [], sellCity: 'Bridgewatch', salePrice: 6000, net: 5382, silverPerFavor: 35.88, missingPrice: false },
            { id: 'T5_FARM_DIREBOAR_FW_LYMHURST_BABY', category: 'mount', favor: 3000, factions: ['LYMHURST'], sellCity: 'Caerleon', salePrice: 160000, net: 143520, silverPerFavor: 47.84, missingPrice: false },
            { id: 'T4_CAPEITEM_FW_CAERLEON_BP', category: 'capa', favor: 400, factions: ['CAERLEON'], sellCity: 'Caerleon', salePrice: 12000, net: 10764, silverPerFavor: 26.91, missingPrice: false },
            { id: 'UNIQUE_LOOTCHEST_FACTIONCAMPAIGN_REWARD_CAERLEON_01', category: 'bau', favor: 9000, factions: ['CAERLEON'], sellCity: null, salePrice: null, net: null, silverPerFavor: null, missingPrice: true },
          ],
        },
      });
    }
    if (url.pathname.endsWith('/api/search')) {
      return Response.json({ results: [{ id: 'T5_FARM_DIREBOAR_FW_LYMHURST_BABY', en: 'Direboar Baby', pt: 'Javalina Filhote', tier: 5, ench: 0, cat: 'mount', craftable: 0 }] });
    }
    throw new Error('unexpected API request');
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  const response = await worker.fetch(signedRequest(undefined, {
    type: 2,
    data: { id: 'c-fac', name: 'faccao', options: [{ name: 'incluir_risco', value: true, type: 5 }] },
  }), env, ctx);
  const message = await response.json();

  assert.equal(message.type, 4);
  const fields = message.data.embeds[0].fields;
  // 1º do ranking (boar) com ✅, capa com ❌, referência SE e aviso de faltantes
  assert.match(fields[0].name, /✅ Javalina Filhote/);
  assert.match(fields[0].value, /47\.840/);
  assert.match(fields[1].name, /❌ /);
  assert.match(message.data.embeds[0].fields.at(-2).name, /Energia Engarrafada/);
  assert.match(message.data.embeds[0].fields.at(-1).name, /Sem preço/);
});

// ---------- /config (painel de idioma) ----------

function kvMock(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    binding: {
      get: async (key) => store.get(key),
      put: async (key, value) => { store.set(key, value); },
    },
  };
}

test('config mostra painel ephemeral com menu de idioma no idioma do Discord', async () => {
  const response = await worker.fetch(signedRequest(undefined, {
    type: 2,
    locale: 'en-US',
    member: { user: { id: 'u1' } },
    data: { id: 'c-cfg', name: 'config', options: [] },
  }), env, ctx);
  const message = await response.json();

  assert.equal(response.status, 200);
  assert.equal(message.type, 4);
  assert.equal(message.data.flags, 64); // ephemeral
  assert.equal(message.data.embeds[0].title, '⚙️ Settings');
  const select = message.data.components[0].components[0];
  assert.equal(select.custom_id, 'config:lang');
  assert.deepEqual(select.options.map((o) => o.value), ['pt', 'en']);
  assert.equal(select.options.find((o) => o.value === 'en').default, true);
});

test('escolher idioma no menu salva no KV e re-renderiza o painel', async () => {
  const kv = kvMock();
  const envWithKv = { ...env, USER_SETTINGS: kv.binding };

  const response = await worker.fetch(signedRequest(undefined, {
    type: 3,
    locale: 'pt-BR',
    member: { user: { id: 'u1' } },
    data: { id: 'comp-1', custom_id: 'config:lang', component_type: 3, values: ['en'] },
  }), envWithKv, ctx);
  const message = await response.json();

  assert.equal(response.status, 200);
  assert.equal(message.type, 7); // UPDATE_MESSAGE: o painel se re-renderiza
  assert.equal(kv.store.get('lang:u1'), 'en');
  assert.equal(message.data.embeds[0].title, '⚙️ Settings');
  assert.match(message.data.embeds[0].description, /Language changed to \*\*English \(US\)\*\*/);
  assert.equal(message.data.flags, 64);
  assert.equal(message.data.components[0].components[0].options.find((o) => o.value === 'en').default, true);
});

test('preferência salva vale para todos os comandos (/preco em inglês)', async (t) => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/api/search')) {
      return Response.json({ results: [{ id: 'T4_BAG', en: 'Bag', pt: 'Bolsa', tier: 4, ench: 0, cat: 'bag', craftable: 1 }] });
    }
    if (url.pathname.endsWith('/api/prices')) {
      return Response.json({ prices: [
        { item_id: 'T4_BAG', city: 'Thetford', quality: 1, sell_price_min: 1000, buy_price_max: 700 },
      ] });
    }
    if (url.pathname.endsWith('/api/flip')) {
      return Response.json({ best: null });
    }
    throw new Error('unexpected API request');
  };
  t.after(() => { globalThis.fetch = previousFetch; });
  const kv = kvMock({ 'lang:u1': 'en' });
  const envWithKv = { ...env, USER_SETTINGS: kv.binding };

  const response = await worker.fetch(signedRequest(undefined, {
    type: 2,
    member: { user: { id: 'u1' } },
    data: { id: 'c-preco-en', name: 'preco', options: [{ name: 'item', value: 'Bolsa', type: 3 }] },
  }), envWithKv, ctx);
  const message = await response.json();

  assert.equal(message.type, 4);
  assert.equal(message.data.embeds[0].title, 'Bag — prices');
  assert.match(message.data.embeds[0].footer.text, /Quality 1/);
  assert.match(message.data.embeds[0].fields[0].value, /1,000/); // formato en-US
});

test('sem preferência e sem KV, o comando cai no idioma do Discord', async (t) => {  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/api/search')) {
      return Response.json({ results: [{ id: 'T4_BAG', en: 'Bag', pt: 'Bolsa', tier: 4, ench: 0, cat: 'bag', craftable: 1 }] });
    }
    if (url.pathname.endsWith('/api/prices')) {
      return Response.json({ prices: [
        { item_id: 'T4_BAG', city: 'Thetford', quality: 1, sell_price_min: 1000, buy_price_max: 700 },
      ] });
    }
    if (url.pathname.endsWith('/api/flip')) {
      return Response.json({ best: null });
    }
    throw new Error('unexpected API request');
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  const response = await worker.fetch(signedRequest(undefined, {
    type: 2,
    locale: 'en-US',
    data: { id: 'c-preco-fb', name: 'preco', options: [{ name: 'item', value: 'Bolsa', type: 3 }] },
  }), env, ctx);
  const message = await response.json();

  assert.equal(message.type, 4);
  assert.equal(message.data.embeds[0].title, 'Bag — prices');
});

test('oportunidades responde com nomes de item em inglês quando o idioma salvo é en', async (t) => {
  const previousFetch = globalThis.fetch;
  let webhookBody = null;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/api/rank')) {
      return Response.json({
        universeSize: 11244,
        entries: [
          { itemId: 'T6_BEARPAW_MASTER', en: 'Bear Paws of the Master', pt: 'Patas de Urso do Mestre', tier: 6, ench: 0, buyCity: 'Thetford', buyPrice: 10000, sellCity: 'Black Market', salePrice: 20000, netPrice: 17874, profit: 7874, profitPct: 0.68 },
        ],
      });
    }
    if (url.pathname.includes('/webhooks/')) {
      webhookBody = JSON.parse(init.body);
      return Response.json({});
    }
    throw new Error('unexpected API request');
  };
  t.after(() => { globalThis.fetch = previousFetch; });
  const kv = kvMock({ 'lang:u1': 'en' });
  const envWithKv = { ...env, USER_SETTINGS: kv.binding };

  const response = await worker.fetch(signedRequest(undefined, {
    type: 2,
    member: { user: { id: 'u1' } },
    data: { id: 'c-oport-en', name: 'oportunidades', options: [] },
  }), envWithKv, ctx);
  const ack = await response.json();
  assert.equal(ack.type, 5); // deferred
  await new Promise((resolve) => setTimeout(resolve, 20)); // followup via waitUntil

  assert.equal(webhookBody.embeds[0].title, '🔎 Flip opportunities (Black Market)');
  assert.match(webhookBody.embeds[0].description, /Bear Paws of the Master/);
  assert.match(webhookBody.embeds[0].description, /Thetford → Black Market/);
  assert.doesNotMatch(webhookBody.embeds[0].description, /Patas de Urso/);
});

// ---------- região de mercado (/config row 2 + server nas chamadas) ----------

test('escolher região no menu salva no KV e re-renderiza o painel', async () => {
  const kv = kvMock({ 'lang:u1': 'en' });
  const envWithKv = { ...env, USER_SETTINGS: kv.binding };

  const response = await worker.fetch(signedRequest(undefined, {
    type: 3,
    locale: 'pt-BR',
    member: { user: { id: 'u1' } },
    data: { id: 'comp-2', custom_id: 'config:region', component_type: 3, values: ['europe'] },
  }), envWithKv, ctx);
  const message = await response.json();

  assert.equal(response.status, 200);
  assert.equal(message.type, 7); // UPDATE_MESSAGE: o painel se re-renderiza
  assert.equal(kv.store.get('region:u1'), 'europe');
  assert.equal(message.data.embeds[0].title, '⚙️ Settings');
  // confirmação no idioma efetivo (usuário já está em en)
  assert.match(message.data.embeds[0].description, /Region changed to \*\*🌍 Europe\*\*/);
  assert.equal(message.data.flags, 64);
  // 2 rows: idioma + região; a de região marca Europe como default
  assert.equal(message.data.components.length, 2);
  const regionRow = message.data.components[1].components[0];
  assert.equal(regionRow.custom_id, 'config:region');
  assert.equal(regionRow.options.find((o) => o.value === 'europe').default, true);
});

test('região salva vai para a API (/preco com region:europe manda server=europe)', async (t) => {
  const previousFetch = globalThis.fetch;
  const apiUrls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/api/search')) {
      return Response.json({ results: [{ id: 'T4_BAG', en: 'Bag', pt: 'Bolsa', tier: 4, ench: 0, cat: 'bag', craftable: 1 }] });
    }
    if (url.pathname.endsWith('/api/prices') || url.pathname.endsWith('/api/flip')) {
      apiUrls.push(url);
      if (url.pathname.endsWith('/api/prices')) {
        return Response.json({ prices: [
          { item_id: 'T4_BAG', city: 'Thetford', quality: 1, sell_price_min: 1000, buy_price_max: 700 },
        ] });
      }
      return Response.json({ best: null });
    }
    throw new Error('unexpected API request');
  };
  t.after(() => { globalThis.fetch = previousFetch; });
  const kv = kvMock({ 'region:u1': 'europe' });
  const envWithKv = { ...env, USER_SETTINGS: kv.binding };

  const response = await worker.fetch(signedRequest(undefined, {
    type: 2,
    member: { user: { id: 'u1' } },
    data: { id: 'c-preco-region', name: 'preco', options: [{ name: 'item', value: 'Bolsa', type: 3 }] },
  }), envWithKv, ctx);
  const message = await response.json();

  assert.equal(message.type, 4);
  assert.ok(apiUrls.length >= 1);
  for (const url of apiUrls) {
    assert.equal(url.searchParams.get('server'), 'europe');
  }
  // o card mostra de qual região veio o preço
  assert.match(message.data.embeds[0].footer.text, /🌍 Europa \(Europe\)/);
});

test('craft com cidade_compra=melhor manda buyCity=best e exibe a cidade resolvida', async (t) => {
  const previousFetch = globalThis.fetch;
  let craftUrl = null;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/api/search')) {
      return Response.json({ results: [{ id: 'T4_BAG', en: 'Bag', pt: 'Bolsa', tier: 4, ench: 0, cat: 'bag', craftable: 1 }] });
    }
    if (url.pathname.endsWith('/api/craft')) {
      craftUrl = url;
      return Response.json({
        buyCity: 'Bridgewatch', // cidade eleita pela API
        recipe: { resources: [{ id: 'T4_CLOTH', count: 2 }], amount: 1 },
        result: {
          ok: true, outputId: 'T4_BAG', amountPerCraft: 1,
          materials: [{ id: 'T4_CLOTH', countPerCraft: 2, effectiveCount: 1.7, unitPrice: 100, cost: 170, missingPrice: false }],
          materialCost: 170, totalCost: 170, salePrice: 500, revenue: 450,
          profit: 280, profitPctOfCost: 280 / 170, missingCities: [],
        },
        cheapest: [{ id: 'T4_CLOTH', city: 'Bridgewatch', unitPrice: 100 }],
      });
    }
    throw new Error('unexpected API request');
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  const response = await worker.fetch(signedRequest(undefined, {
    type: 2,
    data: {
      id: 'command-craft-best', name: 'craft',
      options: [
        { name: 'item', value: 'T4_BAG', type: 3 },
        { name: 'cidade_compra', value: 'best', type: 3 },
      ],
    },
  }), env, ctx);
  const message = await response.json();

  assert.equal(message.type, 4);
  assert.equal(craftUrl.searchParams.get('buyCity'), 'best');
  assert.equal(craftUrl.searchParams.get('risky'), null); // sem opt-in, eleição segura
  // o rodapé mostra a cidade que a API elegeu, não o marcador 'best'
  assert.match(message.data.embeds[0].footer.text, /Bridgewatch/);
  assert.doesNotMatch(message.data.embeds[0].footer.text, /best/);
});

test('craft com materiais mais baratos em cidades diferentes lista um por material', async (t) => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/api/search')) {
      return Response.json({ results: [
        { id: 'T6_BAG', en: 'Bag', pt: 'Bolsa', tier: 6, ench: 0, cat: 'bag', craftable: 1 },
        { id: 'T5_CLOTH', en: 'Cloth', pt: 'Tecido', tier: 5, ench: 0, cat: 'material', craftable: 0 },
        { id: 'T5_LEATHER', en: 'Leather', pt: 'Couro', tier: 5, ench: 0, cat: 'material', craftable: 0 },
      ] });
    }
    if (url.pathname.endsWith('/api/craft')) {
      return Response.json({
        buyCity: 'Caerleon',
        recipe: { resources: [{ id: 'T5_CLOTH', count: 8 }, { id: 'T5_LEATHER', count: 8 }], amount: 1 },
        result: {
          ok: true, outputId: 'T6_BAG', amountPerCraft: 1,
          materials: [
            { id: 'T5_CLOTH', countPerCraft: 8, effectiveCount: 6.8, unitPrice: 3000, cost: 20400, missingPrice: false },
            { id: 'T5_LEATHER', countPerCraft: 8, effectiveCount: 6.8, unitPrice: 6095, cost: 41246, missingPrice: false },
          ],
          materialCost: 61646, totalCost: 61646, salePrice: 50000, revenue: 46000,
          profit: -15646, profitPctOfCost: -0.25, missingCities: [],
        },
        // forma real da API: uma linha por material (cheapestCityFor)
        cheapest: [
          { id: 'T5_CLOTH', city: 'Lymhurst', unitPrice: 2500 },
          { id: 'T5_LEATHER', city: 'Fort Sterling', unitPrice: 5000 },
        ],
      });
    }
    throw new Error('unexpected API request');
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  const response = await worker.fetch(signedRequest(undefined, {
    type: 2,
    data: {
      id: 'command-craft-mixed', name: 'craft',
      options: [{ name: 'item', value: 'T6_BAG', type: 3 }],
    },
  }), env, ctx);
  const message = await response.json();

  const cheapestField = message.data.embeds[0].fields.at(-1);
  assert.match(cheapestField.name, /Cidade mais barata/);
  assert.match(cheapestField.value, /Tecido.*Lymhurst\*\* \(2\.500\)/);
  assert.match(cheapestField.value, /Couro.*Fort Sterling\*\* \(5\.000\)/);
  assert.doesNotMatch(cheapestField.value, /undefined|NaN/);
});
