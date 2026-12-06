import type { Env, InteractionOption, MessageData, EmbedField, FactionResult } from './types.ts';
import { COLOR_OK, COLOR_BAD, iconUrl, pick, D } from './common.ts';
import { ApiError, siteApi, nameResolver } from './site-api.ts';

// Lojas de facção das cidades: a métrica é prata por 1.000 Favor. A Energia
// Engarrafada (150 Favor = 1 SE) é a referência de conversão — itens acima dela
// pagam melhor que virar energia. Top N direto da API (já ordenada).
const TOP_N = 5;

export async function cmdFaccao(env: Env, options: InteractionOption[] | undefined): Promise<MessageData> {
  const risky = pick(options, 'incluir_risco') === 'true';

  let data: { server: string; sellMode: string; result: FactionResult; error?: string };
  try {
    data = await siteApi<{ server: string; sellMode: string; result: FactionResult }>(env, 'faction', {
      ...(risky ? { risky: '1' } : {}),
    });
  } catch (err) {
    throw err;
  }
  if (data.error) return { content: `⚠️ ${data.error}` };
  const r = data.result;
  if (!r.ok) {
    return { content: '⚠️ Nenhum item do catálogo de facção tem preço vivo na AODP agora — depende dos scans da comunidade.' };
  }

  const name = nameResolver(env, 'pt');
  const seRow = r.rows.find((row) => row.category === 'se');
  const best = r.rows.filter((row) => row.category !== 'se' && !row.missingPrice).slice(0, TOP_N);
  const fields: EmbedField[] = [];
  for (const row of best) {
    const beats = seRow?.silverPerFavor != null && row.silverPerFavor != null && row.silverPerFavor > seRow.silverPerFavor;
    fields.push({
      name: `${beats ? '✅' : '❌'} ${await name(row.id)} — ${D(row.favor, 0)} Favor`,
      value: `💰 ${D(row.silverPerFavor! * 1000, 0)} prata / 1.000 Favor\n🛒 Vender em ${row.sellCity} · líquido ${D(row.net ?? 0)}`,
      inline: false,
    });
  }
  if (seRow?.silverPerFavor != null) {
    fields.push({
      name: `⚡ Energia Engarrafada — ${D(seRow.favor, 0)} Favor (referência)`,
      value: `💰 ${D(seRow.silverPerFavor * 1000, 0)} prata / 1.000 Favor\n🛒 Vender em ${seRow.sellCity} · ✅ paga acima = melhor que a energia`,
      inline: false,
    });
  }
  if (r.missingIds.length) {
    fields.push({
      name: '⚠️ Sem preço',
      value: `${r.missingIds.length} item(ns) sem preço vivo na AODP (não-tradeáveis ou sem scan) — ficam de fora do ranking.`,
      inline: false,
    });
  }

  return {
    embeds: [
      {
        title: `⚔️ Facção — prata por 1.000 Favor${risky ? ' (com risco)' : ''}`,
        color: best.length && seRow?.silverPerFavor != null && best[0].silverPerFavor! > seRow.silverPerFavor ? COLOR_OK : COLOR_BAD,
        thumbnail: { url: iconUrl(best[0]?.id ?? 'T1_FACTION_CAERLEON_TOKEN_1', 64) },
        description: `Venda na melhor cidade${risky ? ' (incluindo Caerleon/Black Market)' : ' segura'} · impostos base · top ${TOP_N} do catálogo`,
        fields: fields.slice(0, 10),
        footer: { text: 'Comparação com comprar itens direto no mercado: use /preco' },
      },
    ],
  };
}
