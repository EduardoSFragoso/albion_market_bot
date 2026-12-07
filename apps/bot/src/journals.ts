import type { Env, InteractionOption, MessageData, EmbedField, JournalResponse } from './types.ts';
import type { AodpRegion } from './settings.ts';
import { COLOR_OK, COLOR_BAD, SALES_TAX_PCT, SETUP_FEE_PCT, DF, iconUrl, pick, numOpt, clampInt } from './common.ts';
import type { Locale } from './i18n.ts';
import { t, labelFor, JOURNAL_TYPE_LABELS, regionSuffix } from './i18n.ts';
import { ApiError, siteApi } from './site-api.ts';

// Diário de trabalhador: mesmo modelo da aba Diários do site — o lucro é
// RECURRENTE (o trabalhador devolve o diário vazio) e vender o journal cheio
// é a alternativa a rodar o job.

export async function cmdDiarios(env: Env, options: InteractionOption[] | undefined, locale: Locale, region: AodpRegion): Promise<MessageData> {
  const D = DF(locale);
  const typeKey = pick(options, 'tipo') ?? 'wood';
  const tier = clampInt(numOpt(options, 'tier'), 2, 8, 4);
  const yieldPct = clampInt(numOpt(options, 'rendimento'), 1, 400, 100);
  // buyCity não é opção aqui: sem a cidade, a API elege a mais barata do vazio.
  const sellCityParam = pick(options, 'cidade_venda') ?? 'best';
  const sellCityIsBest = sellCityParam === 'best';
  const risky = pick(options, 'incluir_risco') === 'true';

  let data: JournalResponse;
  try {
    data = await siteApi<JournalResponse>(env, 'journals', {
      type: typeKey,
      tier: String(tier),
      yield: String(yieldPct),
      sellCity: sellCityParam,
      server: region,
      ...(sellCityIsBest && risky ? { risky: '1' } : {}),
    }, locale);
  } catch (err) {
    if (err instanceof ApiError && err.message === 'no safe sell city with price') {
      return {
        content: t(locale, 'journals.noSafeSellCity') +
          (risky ? '' : t(locale, 'common.riskyHint')),
      };
    }
    throw err;
  }
  if (data.error) return { content: `⚠️ ${data.error}` };
  const r = data.result;
  const label = labelFor(JOURNAL_TYPE_LABELS, typeKey, locale);
  const name = t(locale, 'journals.name', { label, tier });

  if (!r.ok) {
    return {
      content: t(locale, 'journals.missingData', { name, city: data.sellCity }),
    };
  }

  const sellFullBetter = r.sellFullNet > 0 && r.sellFullNet > r.profit;
  const fields: EmbedField[] = [
    {
      name: t(locale, 'journals.runJob'),
      value: t(locale, 'journals.runJobValue', {
        emoji: r.profit >= 0 ? '✅' : '❌',
        profit: D(r.profit),
        first: D(r.firstCycleProfit),
      }),
      inline: true,
    },
    {
      name: t(locale, 'journals.sellFull', { city: data.sellCity }),
      value: r.sellFullNet > 0
        ? t(locale, 'journals.sellFullValue', {
            emoji: sellFullBetter ? '✅' : '❌',
            net: D(r.sellFullNet),
            price: D(r.fullJournalPrice),
          })
        : t(locale, 'journals.sellFullNoPrice'),
      inline: true,
    },
    {
      name: t(locale, 'journals.emptyCost'),
      value: r.journalCostSource === 'market'
        ? t(locale, 'journals.emptyCostMarket', { cost: D(r.journalCost), city: data.buyCity })
        : t(locale, 'journals.emptyCostNpc', { cost: D(r.journalCost) }),
      inline: true,
    },
    { name: t(locale, 'journals.fillFame'), value: `⭐ ${D(r.fillFame)}`, inline: true },
    {
      name: t(locale, 'journals.grossReturn'),
      value: t(locale, 'journals.grossReturnValue', { gross: D(r.grossValue) }),
      inline: true,
    },
    { name: t(locale, 'journals.netReturn'), value: `📊 ${D(r.netValue)}`, inline: true },
  ];
  const missing = r.returns.filter((row) => row.missingPrice);
  if (missing.length) {
    fields.push({
      name: t(locale, 'journals.noPrice'),
      value: t(locale, 'journals.noPriceValue', { n: missing.length, city: data.sellCity }),
    });
  }

  return {
    embeds: [
      {
        title: t(locale, 'journals.title', { name }),
        color: sellFullBetter ? COLOR_OK : r.profit >= 0 ? COLOR_OK : COLOR_BAD,
        thumbnail: { url: iconUrl(r.journalId, 64) },
        fields,
        footer: {
          text: t(locale, 'journals.footer', {
            buy: data.buyCity,
            sell: data.sellCity,
            yield: yieldPct,
            taxes: t(locale, 'common.baseTaxes', { tax: SALES_TAX_PCT, fee: SETUP_FEE_PCT }),
          }) + regionSuffix(locale, region),
        },
      },
    ],
  };
}
