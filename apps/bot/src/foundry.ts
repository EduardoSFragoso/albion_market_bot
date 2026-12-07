import type { Env, InteractionOption, MessageData, EmbedField, FoundryResponse } from './types.ts';
import type { AodpRegion } from './settings.ts';
import { COLOR_OK, COLOR_BAD, SALES_TAX_PCT, SETUP_FEE_PCT, DF, iconUrl, withEnchSuffix, entryName, pick, numOpt, clampInt } from './common.ts';
import type { Locale } from './i18n.ts';
import { t, labelFor, FOUNDRY_KIND_LABELS, regionSuffix } from './i18n.ts';
import { ApiError, siteApi, resolveItem } from './site-api.ts';

// Artifact Foundry / Antiquarian's Den / mounts de guerra: mesma regra da aba
// Fundição do site — rotas da foundry.json, compara com comprar o destino direto.

export async function cmdFundicao(env: Env, options: InteractionOption[] | undefined, locale: Locale, region: AodpRegion): Promise<MessageData> {
  const D = DF(locale);
  const text = pick(options, 'item');
  if (!text) return { content: t(locale, 'common.missingItem', { example: 'Runa de Déblio' }) };
  // Cidade de compra e quantidade ficam de fora: a API elege a cidade mais
  // barata e a quantidade padrão é 1. Quem quiser controle fino usa o site.
  const sellCityParam = pick(options, 'cidade_venda') ?? 'Caerleon';
  const sellCityIsBest = sellCityParam === 'best';
  const risky = pick(options, 'incluir_risco') === 'true';

  const found = await resolveItem(env, text, locale);
  if (!found) {
    return {
      content: t(locale, 'common.notFound', { q: text, example: 'T4_RUNE_BENEFACTOR' }),
    };
  }
  const id = found.id;
  const name = entryName(found.entry, id, locale);

  let data: FoundryResponse;
  try {
    data = await siteApi<FoundryResponse>(env, 'foundry', {
      item: id,
      sellCity: sellCityParam,
      server: region,
      ...(sellCityIsBest && risky ? { risky: '1' } : {}),
    }, locale);
  } catch (err) {
    if (err instanceof ApiError) {
      if (err.message === 'unknown foundry item') {
        return { content: t(locale, 'foundry.unknownItem', { name }) };
      }
      if (err.message === 'no safe sell city with price') {
        return {
          content: t(locale, 'common.noSafeSellCity', { target: `**${name}**` }) +
            (risky ? '' : t(locale, 'common.riskyHint')),
        };
      }
    }
    throw err;
  }
  if (data.error) return { content: `⚠️ ${data.error}` };
  const r = data.result;

  const bestRoute = r.routes[r.bestRoute];
  if (!bestRoute || bestRoute.missingPrice || r.bestCost <= 0) {
    return {
      content: t(locale, 'foundry.missingData', { name }),
    };
  }

  const fields: EmbedField[] = [
    {
      name: t(locale, 'foundry.cheapestRoute'),
      value: t(locale, 'foundry.routeValue', {
        kind: labelFor(FOUNDRY_KIND_LABELS, bestRoute.kind, locale),
        total: D(r.bestCost),
        per: D(bestRoute.perUnit),
        n: bestRoute.crafts,
        s: bestRoute.crafts > 1 ? 's' : '',
      }),
      inline: true,
    },
    {
      name: t(locale, 'foundry.buyTarget'),
      value: r.directBuyMissing
        ? t(locale, 'transmute.noPrice')
        : t(locale, 'transmute.sellValue', { total: D(r.directBuyTotal), unit: D(r.directBuyUnitPrice) }),
      inline: true,
    },
    {
      name: t(locale, 'foundry.sell', { city: data.sellCity }),
      value: r.sellNetTotal > 0
        ? t(locale, 'foundry.sellValue', { emoji: r.sellNetTotal >= r.bestCost ? '✅' : '❌', net: D(r.sellNetTotal) })
        : t(locale, 'foundry.sellNoPrice'),
      inline: true,
    },
  ];
  // Alternativas (até 3 rotas com preço completo, fora a melhor).
  const others = r.routes
    .map((route, i) => ({ route, i }))
    .filter(({ route, i }) => i !== r.bestRoute && !route.missingPrice && route.craftCost > 0)
    .slice(0, 3);
  if (others.length) {
    const altNames = await Promise.all(others.map(async ({ route }) =>
      t(locale, 'foundry.routeValue', {
        kind: labelFor(FOUNDRY_KIND_LABELS, route.kind, locale),
        total: D(route.totalCost),
        per: D(route.perUnit),
        n: route.crafts,
        s: route.crafts > 1 ? 's' : '',
      })));
    fields.push({ name: t(locale, 'foundry.otherRoutes'), value: altNames.join('\n') });
  }
  if (!r.directBuyMissing && r.directBuyTotal > 0) {
    fields.push({
      name: t(locale, 'foundry.worthIt'),
      value: r.bestCost < r.directBuyTotal
        ? t(locale, 'foundry.craftBetter', { x: D(r.directBuyTotal - r.bestCost) })
        : t(locale, 'foundry.buyBetter', { x: D(r.bestCost - r.directBuyTotal) }),
    });
  }

  return {
    embeds: [
      {
        title: t(locale, 'foundry.title', { name: withEnchSuffix(name, id), q: r.quantity }),
        color: r.bestCost <= r.directBuyTotal || r.directBuyMissing ? COLOR_OK : COLOR_BAD,
        thumbnail: { url: iconUrl(id, 64) },
        fields,
        footer: {
          text: t(locale, 'foundry.footer', {
            buy: data.buyCity,
            sell: data.sellCity,
            taxes: t(locale, 'common.baseTaxes', { tax: SALES_TAX_PCT, fee: SETUP_FEE_PCT }),
          }) + regionSuffix(locale, region),
        },
      },
    ],
  };
}
