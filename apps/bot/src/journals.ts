import type { Env, InteractionOption, MessageData, EmbedField, JournalResponse } from './types.ts';
import { COLOR_OK, COLOR_BAD, SALES_TAX_PCT, SETUP_FEE_PCT, D, iconUrl, pick, numOpt, clampInt } from './common.ts';
import { ApiError, siteApi } from './site-api.ts';

// Diário de trabalhador: mesmo modelo da aba Diários do site — o lucro é
// RECURRENTE (o trabalhador devolve o diário vazio) e vender o journal cheio
// é a alternativa a rodar o job.
const TYPE_LABELS: Record<string, string> = {
  wood: 'Madeira (Lenhador)',
  ore: 'Minério (Prospector)',
  fiber: 'Fibra (Lavrador)',
  hide: 'Couro (Guarda-caça)',
  stone: 'Pedra (Canteiro)',
  fishing: 'Pesca (Pescador)',
  warrior: 'Guerreiro (Ferreiro)',
  hunter: 'Caçador (Flecheiro)',
  mage: 'Mago (Imbuidor)',
  toolmaker: 'Funileiro (Tinker)',
  mercenary: 'Mercenário',
};

export async function cmdDiarios(env: Env, options: InteractionOption[] | undefined): Promise<MessageData> {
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
      ...(sellCityIsBest && risky ? { risky: '1' } : {}),
    });
  } catch (err) {
    if (err instanceof ApiError && err.message === 'no safe sell city with price') {
      return {
        content: '⚠️ Nenhuma cidade segura tem preço de venda para o journal cheio.' +
          (risky ? '' : ' Refaça com `incluir_risco` para considerar Caerleon e Black Market.'),
      };
    }
    throw err;
  }
  if (data.error) return { content: `⚠️ ${data.error}` };
  const r = data.result;
  const label = TYPE_LABELS[typeKey] ?? typeKey;
  const name = `Diário de ${label} T${tier}`;

  if (!r.ok) {
    return {
      content: `⚠️ Dados de mercado incompletos para **${name}** (retorno sem preço em ${data.sellCity}) — sem lucro calculado.`,
    };
  }

  const sellFullBetter = r.sellFullNet > 0 && r.sellFullNet > r.profit;
  const fields: EmbedField[] = [
    { name: '🔨 Rodar o job (recorrente)', value: `${r.profit >= 0 ? '✅' : '❌'} ${D(r.profit)} por diário\n1ª rodada (pagando o diário): ${D(r.firstCycleProfit)}`, inline: true },
    { name: `🛒 Vender cheio (${data.sellCity})`, value: r.sellFullNet > 0 ? `${sellFullBetter ? '✅' : '❌'} ${D(r.sellFullNet)} líquido\ncheio: ${D(r.fullJournalPrice)}` : '— sem preço do journal cheio', inline: true },
    { name: 'Custo do diário vazio', value: r.journalCostSource === 'market' ? `💰 ${D(r.journalCost)} (mercado em ${data.buyCity})` : `🏛 ${D(r.journalCost)} (NPC — sem preço no mercado)`, inline: true },
    { name: 'Fama para encher', value: `⭐ ${D(r.fillFame)}`, inline: true },
    { name: 'Retorno bruto médio', value: `📦 ${D(r.grossValue)} (lootlist — quantidades fracionadas)`, inline: true },
    { name: 'Retorno líquido', value: `📊 ${D(r.netValue)}`, inline: true },
  ];
  const missing = r.returns.filter((row) => row.missingPrice);
  if (missing.length) {
    fields.push({
      name: '⚠️ Sem preço',
      value: `${missing.length} item(ns) do loot sem preço vivo em ${data.sellCity} — valores podem estar incompletos.`,
    });
  }

  return {
    embeds: [
      {
        title: `${name} — diário de trabalhador`,
        color: sellFullBetter ? COLOR_OK : r.profit >= 0 ? COLOR_OK : COLOR_BAD,
        thumbnail: { url: iconUrl(r.journalId, 64) },
        fields,
        footer: {
          text: `Compra em ${data.buyCity} · Venda em ${data.sellCity} · Rendimento ${yieldPct}% · Impostos base (${SALES_TAX_PCT}% + ${SETUP_FEE_PCT}%) · O trabalhador devolve o diário vazio`,
        },
      },
    ],
  };
}
