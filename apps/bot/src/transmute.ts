import type { Env, InteractionOption, MessageData, EmbedField, TransmuteResponse } from './types.ts';
import type { AodpRegion } from './settings.ts';
import { COLOR_OK, COLOR_BAD, SALES_TAX_PCT, SETUP_FEE_PCT, DF, iconUrl, withEnchSuffix, pick, numOpt, clampInt } from './common.ts';
import type { Locale } from './i18n.ts';
import { t, labelFor, RESOURCE_LABELS, regionSuffix } from './i18n.ts';
import { ApiError, siteApi, nameResolver } from './site-api.ts';

// Transmutação de recursos: caminho mais barato por Dijkstra (mesma regra da
// aba Transmutação do site); a taxa da estação do dono (prata/100 nutrição)
// vem como opção do Discord e só viaja à API quando > 0.

export async function cmdTransmutar(env: Env, options: InteractionOption[] | undefined, locale: Locale, region: AodpRegion): Promise<MessageData> {
  const D = DF(locale);
  const resource = pick(options, 'recurso') ?? 'ore';
  const fromTier = clampInt(numOpt(options, 'tier_de'), 4, 8, 5);
  const toTier = clampInt(numOpt(options, 'tier_para'), 4, 8, 6);
  // Opções de nicho (encantamento, quantidade, cidade de compra) ficam no
  // site; aqui os defaults da API resolvem. A taxa da estação é a exceção:
  // prata/100 nutrição (o número que o jogo mostra), com o mesmo clamp 0–1M
  // da API. Ausente/0 não entra nos params — o caso padrão mantém a mesma
  // chave de cache de hoje.
  const stationFee = clampInt(numOpt(options, 'taxa_estacao'), 0, 1_000_000, 0);
  const sellCityParam = pick(options, 'cidade_venda') ?? 'best';
  const risky = pick(options, 'incluir_risco') === 'true';

  let data: TransmuteResponse;
  try {
    data = await siteApi<TransmuteResponse>(env, 'transmute', {
      resource,
      fromTier: String(fromTier),
      toTier: String(toTier),
      sellCity: sellCityParam,
      server: region,
      ...(stationFee > 0 ? { stationFee: String(stationFee) } : {}),
      // risky vale para as duas eleições (compra e venda)
      ...(risky ? { risky: '1' } : {}),
    }, locale);
  } catch (err) {
    if (err instanceof ApiError && err.message === 'no safe sell city with price') {
      return {
        content: t(locale, 'transmute.noSafeSellCity') +
          (risky ? '' : t(locale, 'common.riskyHint')),
      };
    }
    throw err;
  }
  if (data.error) return { content: `⚠️ ${data.error}` };
  const r = data.result;
  const label = labelFor(RESOURCE_LABELS, resource, locale);
  const nameFor = nameResolver(env, locale);
  const sourceName = withEnchSuffix(await nameFor(r.sourceId), r.sourceId);
  const targetName = withEnchSuffix(await nameFor(r.targetId), r.targetId);

  if (!r.ok) {
    const missing = [
      ...(r.sourceMissing ? [t(locale, 'transmute.missingAt', { name: sourceName, city: data.buyCity })] : []),
      ...(r.targetMissing ? [t(locale, 'transmute.missingAt', { name: targetName, city: data.sellCity })] : []),
    ];
    return {
      content: t(locale, 'transmute.missingData', {
        from: sourceName,
        to: targetName,
        extra: missing.length ? t(locale, 'transmute.missingList', { list: missing.join(t(locale, 'transmute.listAnd')) }) : '',
      }),
    };
  }

  const fields: EmbedField[] = [
    {
      name: t(locale, 'transmute.transmute'),
      value: t(locale, 'transmute.transmuteValue', {
        emoji: r.profit >= 0 ? '✅' : '❌',
        profit: D(r.profit),
        total: D(r.totalCost),
        unit: D(r.unitCost),
        fee: D(r.totalFeeWithStation),
      }),
      inline: true,
    },
    {
      name: t(locale, 'transmute.sellTarget', { city: data.sellCity }),
      value: t(locale, 'transmute.sellValue', { total: D(r.totalRevenue), unit: D(r.targetUnitPrice) }),
      inline: true,
    },
    {
      name: t(locale, 'transmute.buyTarget'),
      value: r.directBuyMissing
        ? t(locale, 'transmute.noPrice')
        : t(locale, 'transmute.sellValue', { total: D(r.directBuyTotal), unit: D(r.directBuyUnitPrice) }),
      inline: true,
    },
  ];
  if (!r.directBuyMissing && r.directBuyTotal > 0) {
    const transmuteBetter = r.totalCost < r.directBuyTotal;
    fields.push({
      name: t(locale, 'transmute.worthIt'),
      value: transmuteBetter
        ? t(locale, 'transmute.transmuteBetter', { x: D(r.directBuyTotal - r.totalCost) })
        : t(locale, 'transmute.buyBetter', { x: D(r.totalCost - r.directBuyTotal) }),
    });
  }

  return {
    embeds: [
      {
        title: `${sourceName} → ${targetName} (${r.quantity}×)`,
        color: r.profit >= 0 ? COLOR_OK : COLOR_BAD,
        thumbnail: { url: iconUrl(r.targetId, 64) },
        fields,
        footer: {
          text: t(locale, 'transmute.footer', {
            buy: data.buyCity,
            sell: data.sellCity,
            fee: D(r.stationFeePer100Nutrition, 0),
            taxes: t(locale, 'common.baseTaxes', { tax: SALES_TAX_PCT, fee: SETUP_FEE_PCT }),
          }) + regionSuffix(locale, region),
        },
      },
    ],
  };
}
