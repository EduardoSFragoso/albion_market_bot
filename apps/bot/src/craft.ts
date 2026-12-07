import type { Env, InteractionOption, MessageData, EmbedField, ItemIndexEntry, CraftResult } from './types.ts';
import type { AodpRegion } from './settings.ts';
import { COLOR_OK, COLOR_BAD, SALES_TAX_PCT, SETUP_FEE_PCT, DF, iconUrl, withEnchSuffix, entryName, pick, clamp } from './common.ts';
import type { Locale } from './i18n.ts';
import { t, regionSuffix } from './i18n.ts';
import { ApiError, siteApi, resolveItem, nameResolver } from './site-api.ts';
export async function cmdCraft(env: Env, options: InteractionOption[] | undefined, locale: Locale, region: AodpRegion): Promise<MessageData> {
  const D = DF(locale);
  const text = pick(options, 'item');
  if (!text) return { content: t(locale, 'common.missingItem', { example: 'Fonte da Cidade' }) };
  const buyCityParam = pick(options, 'cidade_compra') ?? 'Caerleon';
  const sellCityParam = pick(options, 'cidade_venda') ?? 'Black Market';
  // 'best' = API resolve a melhor cidade (compra: menor custo total de
  // materiais; venda: Caerleon/Black Market fora salvo incluir_risco —
  // mesmo comportamento das abas do site).
  const risky = pick(options, 'incluir_risco') === 'true';
  const rrrRaw = Number(pick(options, 'rrr'));
  const rrr = Number.isFinite(rrrRaw) ? clamp(rrrRaw, 0, 0.6) : 0.152;

  const found = await resolveItem(env, text, locale);
  if (!found) {
    return {
      content: t(locale, 'common.notFound', { q: text, example: 'T4_BAG' }),
    };
  }
  const id = found.id;
  const name = entryName(found.entry, id, locale);

  let data;
  try {
    data = await siteApi<{
      item?: ItemIndexEntry | null;
      recipe?: unknown;
      result?: CraftResult;
      buyCity?: string;
      sellCity?: string;
      cheapest?: Array<{ id: string; city: string; unitPrice: number }> | null;
      error?: string;
    }>(env, 'craft', {
      item: id,
      buyCity: buyCityParam,
      sellCity: sellCityParam,
      server: region,
      ...(risky ? { risky: '1' } : {}),
      rrr: String(rrr),
    }, locale);
  } catch (err) {
    if (err instanceof ApiError && err.message === 'no safe sell city with price') {
      return {
        content: t(locale, 'common.noSafeSellCity', { target: `**${name}**` }) +
          (risky ? '' : t(locale, 'common.riskyHint')),
      };
    }
    throw err;
  }
  const sellCity = data.sellCity ?? sellCityParam;
  // a API devolve a cidade de compra resolvida (eleição quando 'best')
  const buyCity = data.buyCity ?? buyCityParam;

  if (data.error === 'no-recipe' || (!data.result && !data.recipe)) {
    return { content: t(locale, 'craft.noRecipe', { name }) };
  }
  const result = data.result;
  if (!result) {
    throw new ApiError(t(locale, 'site.unexpectedResponse'), 502);
  }
  if (!result.ok) {
    if (result.reason === 'no-recipe') {
      return { content: t(locale, 'craft.noRecipe', { name }) };
    }
    if (result.reason === 'missing-price') {
      const missing = [
        ...result.missingCities,
        ...(result.missingSalePrice ? [t(locale, 'craft.productMissing', { city: sellCity })] : []),
      ];
      return {
        content: t(locale, 'craft.missingPrice', {
          name,
          extra: missing.length ? t(locale, 'craft.missingList', { list: missing.join(', ') }) : '',
        }),
      };
    }
    return {
      content: t(locale, 'craft.unexpected', { name, reason: result.reason ?? '?' }),
    };
  }

  const nameFor = nameResolver(env, locale);
  const matLines: string[] = [];
  const missing: string[] = [];
  const nameById = new Map<string, string>();
  const matPromises = result.materials.map(async (m, i) => {
    const matName = await nameFor(m.id);
    nameById.set(m.id, matName);
    const warn = m.missingPrice ? t(locale, 'craft.noPriceWarn') : '';
    if (m.missingPrice) missing.push(matName);
    return `${withEnchSuffix(String(i + 1).padStart(2, ' ') + '.', m.id)} ${matName} ×${m.countPerCraft} @ ${D(m.unitPrice)} = ${D(m.cost)}${warn}`;
  });
  for (const line of await Promise.all(matPromises)) matLines.push(line);

  const lucro = result.profit;
  const fields: EmbedField[] = [
    {
      name: t(locale, 'craft.materials'),
      value: `\`\`\`\n${matLines.join('\n') || t(locale, 'craft.noMaterials')}\n\`\`\``,
    },
    { name: t(locale, 'craft.matCost'), value: `💰 ${D(result.materialCost)}`, inline: true },
    { name: t(locale, 'craft.revenue', { city: sellCity }), value: `📊 ${D(result.revenue)}`, inline: true },
    {
      name: t(locale, 'craft.netProfit'),
      value: `${lucro >= 0 ? '✅' : '❌'} ${D(lucro)} ${t(locale, 'craft.ofCost', { pct: `${D(result.profitPctOfCost * 100, 1)}%` })}`,
      inline: true,
    },
  ];
  if (missing.length) {
    fields.push({
      name: t(locale, 'craft.attention'),
      value: t(locale, 'craft.missingAtCity', { city: buyCity, list: missing.join(', ') }),
    });
  }
  // A API devolve o mais barato POR material (cheapestCityFor — mesma lista
  // que a tabela do site consome). Todas as eleições na mesma cidade → resume
  // numa linha com o custo médio; cidades diferentes → uma linha por material.
  const cheapestRows = (data.cheapest ?? []).filter((c) => c.city && c.city !== '—');
  const cheapestCities = new Set(cheapestRows.map((c) => c.city));
  let cheapestValue: string;
  if (!cheapestRows.length) {
    cheapestValue = t(locale, 'craft.cheapestNone', { asked: buyCity });
  } else if (cheapestCities.size === 1) {
    const avg = cheapestRows.reduce((s, c) => s + c.unitPrice, 0) / cheapestRows.length;
    cheapestValue = t(locale, 'craft.cheapestValue', {
      city: cheapestRows[0].city,
      price: D(avg),
      asked: buyCity,
    });
  } else {
    cheapestValue = cheapestRows
      .map((c) => t(locale, 'craft.cheapestRow', {
        name: nameById.get(c.id) ?? c.id,
        city: c.city,
        price: D(c.unitPrice),
      }))
      .join('\n');
  }
  fields.push({
    name: t(locale, 'craft.cheapestCity'),
    value: cheapestValue,
  });

  return {
    embeds: [
      {
        title: t(locale, 'craft.title', { name }),
        color: lucro >= 0 ? COLOR_OK : COLOR_BAD,
        thumbnail: { url: iconUrl(id, 64) },
        fields,
        footer: {
          text: t(locale, 'craft.footer', {
            buy: buyCity,
            sell: sellCity,
            rrr: D(rrr * 100, 1),
            taxes: t(locale, 'common.baseTaxes', { tax: SALES_TAX_PCT, fee: SETUP_FEE_PCT }),
          }) + regionSuffix(locale, region),
        },
      },
    ],
  };
}
