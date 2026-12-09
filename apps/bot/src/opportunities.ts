import type { Env, InteractionOption, MessageData, RankResponse } from './types.ts';
import type { AodpRegion } from './settings.ts';
import { COLOR_OK, COLOR_BAD, SALES_TAX_PCT, SETUP_FEE_PCT, DF, iconUrl, numOpt, clampInt, pick } from './common.ts';
import type { Locale } from './i18n.ts';
import { t, regionSuffix } from './i18n.ts';
import { siteApi } from './site-api.ts';
export async function cmdOportunidades(env: Env, options: InteractionOption[] | undefined, locale: Locale, region: AodpRegion): Promise<MessageData> {
  const D = DF(locale);
  const tierMin = clampInt(numOpt(options, 'tier_min'), 1, 8, 4);
  const tierMax = clampInt(numOpt(options, 'tier_max'), tierMin, 8, 6);
  const ench = numOpt(options, 'encantamento');
  // Padrão alinhado com a aba Oportunidades do site: lucro líquido absoluto
  // (margem % esconde lucros altos de material caro).
  const sort = pick(options, 'ordenar') === 'margem' ? 'profitPct' : 'profit';

  const params: Record<string, string> = {
    tierMin: String(tierMin),
    tierMax: String(tierMax),
    sellCity: 'Black Market',
    salesTax: String(SALES_TAX_PCT),
    setupFee: String(SETUP_FEE_PCT),
    topN: '5',
    sort,
  };
  if (ench !== undefined) params.enchants = String(clampInt(ench, 0, 3, 0));

  const data = await siteApi<RankResponse>(env, 'rank', { ...params, server: region });
  if (data.error) return { content: `⚠️ ${data.error}` };
  const entries = data.entries ?? [];
  if (!entries.length) {
    return {
      content: t(locale, 'oport.none', { a: tierMin, b: tierMax }),
    };
  }

  // Compacto: top 5, uma linha por item (rota + lucro) — o detalhado (histórico,
  // gráfico) está no site; aqui o usuário quer o resumo seco.
  const description = entries
    .map((e, i) => {
      const sinal = e.profit >= 0 ? '+' : '';
      const name = locale === 'en' ? (e.en || e.pt) : (e.pt || e.en);
      return `**${i + 1}.** ${name.slice(0, 40)}${e.ench ? ` .${e.ench}` : ''} (T${e.tier}) — ${e.buyCity} → ${e.sellCity}: ${e.profit >= 0 ? '✅' : '❌'} ${sinal}${D(e.profit)} (${D(e.profitPct * 100, 0)}%)`;
    })
    .join('\n');

  return {
    embeds: [
      {
        title: t(locale, 'oport.title'),
        description,
        color: entries[0].profit > 0 ? COLOR_OK : COLOR_BAD,
        thumbnail: { url: iconUrl(entries[0].itemId, 64) },
        footer: {
          text: t(locale, 'oport.footer', {
            a: tierMin,
            b: tierMax,
            ench: ench !== undefined ? t(locale, 'oport.footerEnch', { ench }) : '',
          }) + regionSuffix(locale, region),
        },
      },
    ],
  };
}
