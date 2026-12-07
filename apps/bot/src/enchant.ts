import type { Env, InteractionOption, MessageData, EmbedField, EnchantResponse } from './types.ts';
import type { AodpRegion } from './settings.ts';
import { COLOR_INFO, DF, iconUrl, withEnchSuffix, entryName, pick, clamp } from './common.ts';
import type { Locale } from './i18n.ts';
import { t, regionSuffix } from './i18n.ts';
import { siteApi, resolveItem } from './site-api.ts';
export async function cmdEncantamento(env: Env, options: InteractionOption[] | undefined, locale: Locale, region: AodpRegion): Promise<MessageData> {
  const D = DF(locale);
  const text = pick(options, 'item');
  if (!text) return { content: t(locale, 'common.missingItem', { example: 'Bolsa do Adepto' }) };
  const rrrRaw = Number(pick(options, 'rrr'));
  const rrr = Number.isFinite(rrrRaw) ? clamp(rrrRaw, 0, 0.6) : 0.152;

  const found = await resolveItem(env, text, locale);
  if (!found) {
    return {
      content: t(locale, 'common.notFound', { q: text, example: 'T4_BAG' }),
    };
  }
  const name = entryName(found.entry, found.id, locale);

  const data = await siteApi<EnchantResponse>(env, 'enchant', {
    item: found.id,
    rrr: String(rrr),
    buyMode: 'instant',
    server: region,
  });
  if (data.error) return { content: `⚠️ ${data.error}` };
  const rows = data.rows ?? [];
  if (!rows.length) return { content: t(locale, 'ench.noData', { name }) };

  // Um bloco por nível (inline=false, empilhado) — em vez do grid de
  // quadradinhos que ficava difícil de comparar e ler.
  const fields: EmbedField[] = rows.map((r) => {
    const buyLine = r.buyPrice !== null
      ? t(locale, 'ench.buyReady', { price: D(r.buyPrice), city: r.buyCity })
      : t(locale, 'ench.buyNoOffer');
    const craftLine = !r.hasRecipe
      ? t(locale, 'ench.craftNoRecipe')
      : r.craftCost !== null ? t(locale, 'ench.craftCost', { cost: D(r.craftCost) }) : t(locale, 'ench.craftNoPrice');
    let verdict: string;
    if (r.cheaper === 'craft') verdict = t(locale, 'ench.verdictCraft', { pct: D((r.savingsPct ?? 0) * 100, 1) });
    else if (r.cheaper === 'buy') verdict = t(locale, 'ench.verdictBuy', { pct: D((r.savingsPct ?? 0) * 100, 1) });
    else if (r.buyPrice !== null && r.craftCost !== null) verdict = t(locale, 'ench.verdictTie');
    else verdict = t(locale, 'ench.verdictNoData');
    // O que comprar em cada cidade (mesma regra do card da UI; RRR já aplicado).
    const planLine = r.buyPlan?.length
      ? `\n📍 ${r.buyPlan.map((c) => `${c.city}: ${c.items.map((i) => `${D(i.count, 2)}× ${locale === 'en' ? (i.en || i.pt) : (i.pt || i.en)}`).join(', ')}`).join(' · ')}`.slice(0, 900)
      : '';
    return { name: t(locale, 'ench.level', { ench: r.ench }), value: `${buyLine}\n${craftLine}\n${verdict}${planLine}`, inline: false };
  });

  if (rows.some((r) => r.missing.length > 0 && r.craftCost === null)) {
    fields.push({
      name: t(locale, 'ench.missingData'),
      value: t(locale, 'ench.missingDataValue'),
    });
  }
  const priced = rows.filter((r) => r.cheaper !== null);
  if (priced.length) {
    const best = priced.reduce((a, b) => ((b.savingsPct ?? 0) > (a.savingsPct ?? 0) ? b : a));
    const verb = t(locale, best.cheaper === 'buy' ? 'ench.verbBuy' : 'ench.verbCraft');
    fields.push({
      name: t(locale, 'ench.biggestSaving'),
      value: t(locale, 'ench.savingValue', {
        verb,
        ench: best.ench,
        pct: D((best.savingsPct ?? 0) * 100, 1),
        silver: D(Math.abs(best.savings ?? 0)),
      }),
    });
  }

  return {
    embeds: [
      {
        title: t(locale, 'ench.title', { name: withEnchSuffix(name, data.baseId) }),
        color: COLOR_INFO,
        thumbnail: { url: iconUrl(data.baseId, 64) },
        fields,
        footer: {
          text: t(locale, 'ench.footer', { rrr: D(rrr * 100, 1) }) + regionSuffix(locale, region),
        },
      },
    ],
  };
}
