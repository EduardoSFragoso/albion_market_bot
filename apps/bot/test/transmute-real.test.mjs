// Contrato real do /transmutar: a chamada da API do site é atendida pela
// Pages Function REAL (apps/web/functions/api/[[route]].ts) com o core REAL
// — só o AODP é stubado. O loader tsx (script test:bot-contract na raiz)
// resolve os imports sem extensão do core e da Function. Prova o caso
// 2026-12-16 ("Station fee NaN%"): mock com o contrato antigo deixava o bot
// mostrar NaN sem nenhum teste falhar.
//
// Nada sai da máquina: qualquer fetch fora de site.example e do host AODP
// stubado derruba o teste.
import assert from 'node:assert/strict';
import test from 'node:test';

const { default: worker } = await import('../src/worker.ts');
const { onRequest } = await import('../../web/functions/api/[[route]].ts');

const env = {
  SITE_URL: 'https://site.example',
  DISCORD_PUBLIC_KEY: 'unused',
  DISCORD_APPLICATION_ID: '1234567890',
};
const ctx = { waitUntil() {} };

const { generateKeyPairSync, sign } = await import('node:crypto');
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const publicKeyHex = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');
env.DISCORD_PUBLIC_KEY = publicKeyHex;

function signedRequest(interaction) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify(interaction);
  const signature = sign(null, Buffer.from(`${timestamp}${body}`), privateKey).toString('hex');
  return new Request('https://bot.example/interactions', {
    method: 'POST',
    headers: { 'x-signature-ed25519': signature, 'x-signature-timestamp': timestamp },
    body,
  });
}

// Preços fictícios: T5_ORE tem ofertas de venda (lado da compra) e T6_ORE
// tem buy orders (lado da venda instantânea). Datas sem 'Z': o core concatena
// 'Z' antes de parsear (livePrice).
function aodpPrices(ids) {
  const now = new Date().toISOString().slice(0, 19);
  return ids.flatMap((id) =>
    ['Thetford', 'Fort Sterling', 'Lymhurst', 'Bridgewatch', 'Martlock', 'Caerleon'].map((city) => ({
      item_id: id, city, quality: 1,
      sell_price_min: id === 'T5_ORE' ? 1000 : 2400,
      sell_price_min_date: now, sell_price_max: 0, sell_price_max_date: '',
      buy_price_min: 0, buy_price_min_date: '', buy_price_max: id === 'T5_ORE' ? 900 : 2500,
      buy_price_max_date: now,
    })),
  );
}

async function runTransmutar(t, options) {
  const previousFetch = globalThis.fetch;
  const siteCalls = [];
  let lastTransmuteResponse = null;
  let realRequestLeak = null;
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    const parsed = new URL(url);
    const isAodp = ['west.albion-online-data.com', 'east.albion-online-data.com', 'europe.albion-online-data.com']
      .includes(parsed.hostname);
    if (isAodp) {
      const ids = parsed.pathname.split('/prices/')[1].split('?')[0].split(',');
      return Response.json(aodpPrices(ids));
    }
    if (url.startsWith('https://site.example/api/')) {
      const path = url.slice('https://site.example'.length);
      siteCalls.push(new URL(url));
      const res = await onRequest({
        request: new Request(`https://site.example${path}`, {
          headers: { 'CF-Connecting-IP': '203.0.113.7' },
        }),
        env: { AODP_SERVER: 'west', API_LIMITER: { fetch: async () => new Response(null, { status: 204 }) } },
      });
      // Toda /api/* recebe o corpo e o status REAIS da Function — o JSON do
      // /api/transmute é guardado à parte só para as asserções de custo.
      const text = await res.text();
      if (path.includes('/api/transmute')) {
        lastTransmuteResponse = JSON.parse(text);
      }
      return new Response(text, {
        status: res.status,
        headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' },
      });
    }
    realRequestLeak = url;
    throw new Error(`REQUISIÇÃO REAL BLOQUEADA no teste: ${url}`);
  };
  t.after(() => { globalThis.fetch = previousFetch; });

  const response = await worker.fetch(signedRequest({
    type: 2,
    data: { id: 'c-transm-real', name: 'transmutar', options },
  }), env, ctx);
  const message = await response.json();
  assert.equal(message.type, 4, 'interação responde com mensagem');
  assert.equal(realRequestLeak, null, 'nenhuma requisição saiu da máquina');
  return { message, siteCalls, lastTransmuteResponse };
}

test('transmutar com taxa_estacao 500 contra a Function real: rodapé 500/100, custo maior, sem NaN', async (t) => {
  const withFee = await runTransmutar(t, [{ name: 'taxa_estacao', type: 4, value: 500 }]);
  const withoutFee = await runTransmutar(t, []);

  for (const run of [withFee, withoutFee]) {
    const text = JSON.stringify(run.message.data);
    assert.doesNotMatch(text, /NaN|undefined/, 'nenhum NaN/undefined no embed nem no rodapé');
  }

  assert.equal(withFee.siteCalls[0].searchParams.get('stationFee'), '500');
  assert.equal(withoutFee.siteCalls[0].searchParams.has('stationFee'), false,
    'sem a opção o parâmetro não existe na URL (mesma chave de cache do padrão)');

  assert.match(withFee.message.data.embeds[0].footer.text, /Taxa da estação 500\/100 nutrição/);
  assert.match(withoutFee.message.data.embeds[0].footer.text, /Taxa da estação 0\/100 nutrição/);

  const costWithFee = withFee.lastTransmuteResponse.result.totalCost;
  const costWithoutFee = withoutFee.lastTransmuteResponse.result.totalCost;
  assert.ok(costWithFee > costWithoutFee,
    `a taxa entra no cálculo: com 500 (${costWithFee}) > sem taxa (${costWithoutFee})`);

  // O /api/search REAL (mesmo contrato da Function) resolveu o nome do item:
  // o título mostra "Minério de Titânio" (entry que a Function devolve para
  // T5_ORE), não o id cru — prova que o bot consumiu o array results.
  for (const run of [withFee, withoutFee]) {
    assert.match(run.message.data.embeds[0].title, /Minério de Titânio/,
      `nome resolvido via /api/search no título (recebido: ${run.message.data.embeds[0].title})`);
    assert.ok(run.siteCalls.some((u) => u.pathname.endsWith('/api/search') && u.searchParams.get('q') === 'T5_ORE'),
      'o bot consultou /api/search para resolver o nome');
  }
});

test('transmutar com taxa_estacao 1000000: valores grandes sem notação científica nem NaN', async (t) => {
  const run = await runTransmutar(t, [{ name: 'taxa_estacao', type: 4, value: 1000000 }]);
  const text = JSON.stringify(run.message.data);
  assert.doesNotMatch(text, /NaN|undefined/);
  assert.doesNotMatch(text, /\d[eE][+-]\d/, 'sem notação científica');
  assert.match(run.message.data.embeds[0].footer.text, /Taxa da estação 1\.000\.000\/100 nutrição/);
});
