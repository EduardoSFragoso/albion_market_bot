import type { Env, InteractionOption, MessageData, EmbedField, FoundryResponse } from './types.ts';
import { COLOR_OK, COLOR_BAD, SALES_TAX_PCT, SETUP_FEE_PCT, D, iconUrl, withEnchSuffix, entryName, pick, numOpt, clampInt } from './common.ts';
import { ApiError, siteApi, resolveItem } from './site-api.ts';

// Artifact Foundry / Antiquarian's Den / mounts de guerra: mesma regra da aba
// Fundição do site — rotas da foundry.json, compara com comprar o destino direto.
const KIND_LABELS: Record<string, string> = {
  combine: 'combinar 5× do tier anterior',
  silver: 'prata + insumo',
  se: 'Energia Sugada',
  resources: 'recursos fixos',
  favor: 'Favor (Den)',
};

export async function cmdFundicao(env: Env, options: InteractionOption[] | undefined): Promise<MessageData> {
  const text = pick(options, 'item');
  if (!text) return { content: '❌ Informe o item (ex.: `Runa de Déblio` ou `T4_RUNE_BENEFACTOR`).' };
  const quantity = clampInt(numOpt(options, 'quantidade'), 1, 1_000_000, 1);
  const buyCity = pick(options, 'cidade_compra') ?? 'Caerleon';
  const sellCityParam = pick(options, 'cidade_venda') ?? 'Caerleon';
  const sellCityIsBest = sellCityParam === 'best';
  const risky = pick(options, 'incluir_risco') === 'true';

  const found = await resolveItem(env, text);
  if (!found) {
    return {
      content: `❌ Nenhum item encontrado para **${text}**.\n💡 Tente outro termo (PT ou EN) ou o id exato, como \`T4_RUNE_BENEFACTOR\`.`,
    };
  }
  const id = found.id;
  const name = entryName(found.entry, id);

  let data: FoundryResponse;
  try {
    data = await siteApi<FoundryResponse>(env, 'foundry', {
      item: id,
      quantity: String(quantity),
      buyCity,
      sellCity: sellCityParam,
      ...(sellCityIsBest && risky ? { risky: '1' } : {}),
    });
  } catch (err) {
    if (err instanceof ApiError) {
      if (err.message === 'unknown foundry item') {
        return { content: `❌ **${name}** não está no catálogo da Foundry / Antiquarian's Den.` };
      }
      if (err.message === 'no safe sell city with price') {
        return {
          content: `⚠️ Nenhuma cidade segura tem preço de venda para **${name}**.` +
            (risky ? '' : ' Refaça com `incluir_risco` para considerar Caerleon e Black Market.'),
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
      content: `⚠️ Dados de mercado incompletos para **${name}** — nenhuma rota com preço completo agora.`,
    };
  }

  const fields: EmbedField[] = [
    { name: '🔨 Rota mais barata', value: `${KIND_LABELS[bestRoute.kind] ?? bestRoute.kind}: ${D(r.bestCost)} total (${D(bestRoute.perUnit)}/un, ${bestRoute.crafts} craft${bestRoute.crafts > 1 ? 's' : ''})`, inline: true },
    { name: '🛒 Comprar destino pronto', value: r.directBuyMissing ? '— sem preço' : `${D(r.directBuyTotal)} total (${D(r.directBuyUnitPrice)}/un)`, inline: true },
    { name: `📊 Vender (${data.sellCity})`, value: r.sellNetTotal > 0 ? `${r.sellNetTotal >= r.bestCost ? '✅' : '❌'} ${D(r.sellNetTotal)} líquido` : '— sem preço de venda', inline: true },
  ];
  // Alternativas (até 3 rotas com preço completo, fora a melhor).
  const others = r.routes
    .map((route, i) => ({ route, i }))
    .filter(({ route, i }) => i !== r.bestRoute && !route.missingPrice && route.craftCost > 0)
    .slice(0, 3);
  if (others.length) {
    const altNames = await Promise.all(others.map(async ({ route }) =>
      `${KIND_LABELS[route.kind] ?? route.kind}: ${D(route.totalCost)}`));
    fields.push({ name: '🔀 Outras rotas', value: altNames.join('\n') });
  }
  if (!r.directBuyMissing && r.directBuyTotal > 0) {
    fields.push({
      name: '⚖️ Vale a pena?',
      value: r.bestCost < r.directBuyTotal
        ? `✅ Craftar na foundry sai **${D(r.directBuyTotal - r.bestCost)}** mais barato que comprar pronto.`
        : `❌ Comprar pronto sai **${D(r.bestCost - r.directBuyTotal)}** mais barato.`,
    });
  }

  return {
    embeds: [
      {
        title: `${withEnchSuffix(name, id)} — fundição (${quantity}×)`,
        color: r.bestCost <= r.directBuyTotal || r.directBuyMissing ? COLOR_OK : COLOR_BAD,
        thumbnail: { url: iconUrl(id, 64) },
        fields,
        footer: {
          text: `Compra em ${data.buyCity} · Venda em ${data.sellCity} · Impostos base (${SALES_TAX_PCT}% + ${SETUP_FEE_PCT}%) · Mounts/crests não tradeam na AODP (só custo)`,
        },
      },
    ],
  };
}
