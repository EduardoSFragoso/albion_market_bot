import type { Env, InteractionOption, MessageData, EmbedField, TransmuteResponse } from './types.ts';
import { COLOR_OK, COLOR_BAD, SALES_TAX_PCT, SETUP_FEE_PCT, D, iconUrl, withEnchSuffix, pick, numOpt, clampInt } from './common.ts';
import { ApiError, siteApi, nameResolver } from './site-api.ts';

// Transmutação de recursos: caminho mais barato por Dijkstra (mesma regra da
// aba Transmutação do site), taxa da estação do dono em % por cima da base.
const RESOURCE_LABELS: Record<string, string> = {
  wood: 'Madeira',
  fiber: 'Fibra',
  hide: 'Couro',
  ore: 'Minério',
  stone: 'Pedra',
};

export async function cmdTransmutar(env: Env, options: InteractionOption[] | undefined): Promise<MessageData> {
  const resource = pick(options, 'recurso') ?? 'ore';
  const fromTier = clampInt(numOpt(options, 'tier_de'), 4, 8, 5);
  const toTier = clampInt(numOpt(options, 'tier_para'), 4, 8, 6);
  const fromEnch = clampInt(numOpt(options, 'enc_de'), 0, 4, 0);
  const toEnch = clampInt(numOpt(options, 'enc_para'), 0, 4, 0);
  const quantity = clampInt(numOpt(options, 'quantidade'), 1, 1_000_000, 100);
  const stationFeePct = Number(pick(options, 'taxa_estacao')) || 0;
  const buyCity = pick(options, 'cidade_compra') ?? 'Caerleon';
  const sellCityParam = pick(options, 'cidade_venda') ?? 'Bridgewatch';
  const sellCityIsBest = sellCityParam === 'best';
  const risky = pick(options, 'incluir_risco') === 'true';

  let data: TransmuteResponse;
  try {
    data = await siteApi<TransmuteResponse>(env, 'transmute', {
      resource,
      fromTier: String(fromTier),
      toTier: String(toTier),
      fromEnch: String(fromEnch),
      toEnch: String(toEnch),
      quantity: String(quantity),
      stationFee: String(stationFeePct),
      buyCity,
      sellCity: sellCityParam,
      ...(sellCityIsBest && risky ? { risky: '1' } : {}),
    });
  } catch (err) {
    if (err instanceof ApiError && err.message === 'no safe sell city with price') {
      return {
        content: '⚠️ Nenhuma cidade segura tem preço de venda para o recurso destino.' +
          (risky ? '' : ' Refaça com `incluir_risco` para considerar Caerleon e Black Market.'),
      };
    }
    throw err;
  }
  if (data.error) return { content: `⚠️ ${data.error}` };
  const r = data.result;
  const label = RESOURCE_LABELS[resource] ?? resource;
  const nameFor = nameResolver(env, 'pt');
  const sourceName = withEnchSuffix(await nameFor(r.sourceId), r.sourceId);
  const targetName = withEnchSuffix(await nameFor(r.targetId), r.targetId);

  if (!r.ok) {
    const missing = [
      ...(r.sourceMissing ? [`${sourceName} em ${data.buyCity}`] : []),
      ...(r.targetMissing ? [`${targetName} em ${data.sellCity}`] : []),
    ];
    return {
      content: `⚠️ Dados de mercado incompletos para **${sourceName} → ${targetName}**${missing.length ? `: sem preço para ${missing.join(' e ')}` : ''} — sem lucro calculado.`,
    };
  }

  const fields: EmbedField[] = [
    { name: '🔨 Transmutar', value: `${r.profit >= 0 ? '✅' : '❌'} ${D(r.profit)} de lucro\n${D(r.totalCost)} total (${D(r.unitCost)}/un) + taxa da estação ${D(r.totalFeeWithStation)}`, inline: true },
    { name: `📊 Vender destino (${data.sellCity})`, value: `${D(r.totalRevenue)} total (${D(r.targetUnitPrice)}/un)`, inline: true },
    { name: '🛒 Comprar destino pronto', value: r.directBuyMissing ? '— sem preço' : `${D(r.directBuyTotal)} total (${D(r.directBuyUnitPrice)}/un)`, inline: true },
  ];
  if (!r.directBuyMissing && r.directBuyTotal > 0) {
    const transmuteBetter = r.totalCost < r.directBuyTotal;
    fields.push({
      name: '⚖️ Vale a pena?',
      value: transmuteBetter
        ? `✅ Transmutar sai **${D(r.directBuyTotal - r.totalCost)}** mais barato que comprar o destino pronto.`
        : `❌ Comprar o destino pronto sai **${D(r.totalCost - r.directBuyTotal)}** mais barato.`,
    });
  }

  return {
    embeds: [
      {
        title: `${sourceName} → ${targetName} (${quantity}×)`,
        color: r.profit >= 0 ? COLOR_OK : COLOR_BAD,
        thumbnail: { url: iconUrl(r.targetId, 64) },
        fields,
        footer: {
          text: `Compra em ${data.buyCity} · Venda em ${data.sellCity} · Taxa da estação ${D(stationFeePct, 1)}% · Impostos base (${SALES_TAX_PCT}% + ${SETUP_FEE_PCT}%)`,
        },
      },
    ],
  };
}
