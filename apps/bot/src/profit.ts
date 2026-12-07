import type { Env, InteractionOption, MessageData, FlipResult, MarketPrice } from './types.ts';
import type { AodpRegion } from './settings.ts';
import { COLOR_OK, COLOR_BAD, SALES_TAX_PCT, SETUP_FEE_PCT, DF, iconUrl, entryName, pick } from './common.ts';
import type { Locale } from './i18n.ts';
import { t, regionSuffix } from './i18n.ts';
import { siteApi, resolveItem } from './site-api.ts';
export async function cmdLucro(env: Env, options: InteractionOption[] | undefined, locale: Locale, region: AodpRegion): Promise<MessageData> {
  const D = DF(locale);
  const text = pick(options, 'item');
  if (!text) return { content: t(locale, 'common.missingItem', { example: 'Fonte da Cidade' }) };

  const found = await resolveItem(env, text, locale);
  if (!found) {
    return {
      content: t(locale, 'common.notFound', { q: text, example: 'T4_BAG' }),
    };
  }
  const id = found.id;
  const name = entryName(found.entry, id, locale);

  const { prices } = await siteApi<{ prices: MarketPrice[]; best: FlipResult | null }>(
    env,
    'flip',
    { item: id, server: region },
    locale,
  );

  // Top 5 rotas: compra instantânea (menor oferta) → venda em ordem (menor oferta),
  // descontando impostos. Recalculamos a partir dos preços que a API já devolve.
  const byCity = new Map<string, { buy: number; sell: number }>();
  for (const p of prices) {
    if (p.item_id !== id || p.quality !== 1) continue;
    const cur = byCity.get(p.city) ?? { buy: 0, sell: 0 };
    cur.buy = Math.max(cur.buy, p.sell_price_min);
    cur.sell = Math.max(cur.sell, p.sell_price_min);
    byCity.set(p.city, cur);
  }
  const netFactor = (1 - SALES_TAX_PCT / 100) * (1 - SETUP_FEE_PCT / 100);
  const routes: Array<{ buyCity: string; sellCity: string; buy: number; sell: number; profit: number; pct: number }> = [];
  for (const [buyCity, b] of byCity) {
    if (b.buy <= 0) continue;
    for (const [sellCity, s] of byCity) {
      if (sellCity === buyCity || s.sell <= 0) continue;
      const profit = s.sell * netFactor - b.buy;
      routes.push({
        buyCity,
        sellCity,
        buy: b.buy,
        sell: s.sell,
        profit,
        pct: b.buy > 0 ? profit / b.buy : 0,
      });
    }
  }
  routes.sort((a, b) => b.profit - a.profit);
  const top = routes.slice(0, 5);

  if (!top.length) {
    return { content: t(locale, 'lucro.noData', { name }) };
  }

  const lines = top.map(
    (r, i) =>
      `${String(i + 1).padStart(2, ' ')}. ${r.buyCity.padEnd(14, ' ')} → ${r.sellCity.padEnd(14, ' ')} ` +
      t(locale, 'lucro.routeLine', {
        buy: D(r.buy),
        sell: D(r.sell),
        sign: r.profit >= 0 ? '+' : '',
        profit: D(r.profit),
        pct: D(r.pct * 100, 1),
      }),
  );
  const b = top[0];

  return {
    embeds: [
      {
        title: t(locale, 'lucro.title', { name }),
        description: t(locale, 'lucro.description'),
        color: top[0].profit > 0 ? COLOR_OK : COLOR_BAD,
        thumbnail: { url: iconUrl(id, 64) },
        fields: [
          { name: 'Top 5', value: `\`\`\`\n${lines.join('\n')}\n\`\`\`` },
          {
            name: t(locale, 'lucro.bestRoute'),
            value: t(locale, 'lucro.routeValue', {
              buy: b.buyCity,
              sell: b.sellCity,
              sign: b.profit >= 0 ? '+' : '',
              profit: D(b.profit),
              pct: D(b.pct * 100, 1),
            }),
          },
        ],
        footer: { text: t(locale, 'lucro.footer') + regionSuffix(locale, region) },
      },
    ],
  };
}

// ---------- /oportunidades (deferred: o scan em massa pode passar de 3s) ----------
