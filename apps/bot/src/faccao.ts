import type { Env, InteractionOption, MessageData, EmbedField, FactionResult } from './types.ts';
import type { AodpRegion } from './settings.ts';
import { COLOR_OK, COLOR_BAD, iconUrl, pick, DF } from './common.ts';
import type { Locale } from './i18n.ts';
import { t, regionSuffix } from './i18n.ts';
import { siteApi, nameResolver } from './site-api.ts';

// Lojas de facção das cidades: a métrica é prata por 1.000 Favor. A Energia
// Engarrafada (150 Favor = 1 SE) é a referência de conversão — itens acima dela
// pagam melhor que virar energia. Top N direto da API (já ordenada).
const TOP_N = 5;

export async function cmdFaccao(env: Env, options: InteractionOption[] | undefined, locale: Locale, region: AodpRegion): Promise<MessageData> {
  const D = DF(locale);
  const risky = pick(options, 'incluir_risco') === 'true';

  let data: { server: string; sellMode: string; result: FactionResult; error?: string };
  data = await siteApi<{ server: string; sellMode: string; result: FactionResult }>(env, 'faction', {
    server: region,
    ...(risky ? { risky: '1' } : {}),
  }, locale);
  if (data.error) return { content: `⚠️ ${data.error}` };
  const r = data.result;
  if (!r.ok) {
    return { content: t(locale, 'faction.catalogEmpty') };
  }

  const name = nameResolver(env, locale);
  const seRow = r.rows.find((row) => row.category === 'se');
  const best = r.rows.filter((row) => row.category !== 'se' && !row.missingPrice).slice(0, TOP_N);
  const fields: EmbedField[] = [];
  for (const row of best) {
    const beats = seRow?.silverPerFavor != null && row.silverPerFavor != null && row.silverPerFavor > seRow.silverPerFavor;
    fields.push({
      name: `${beats ? '✅' : '❌'} ${await name(row.id)} — ${D(row.favor, 0)} Favor`,
      value: t(locale, 'faction.rowValue', {
        silver: D(row.silverPerFavor! * 1000, 0),
        city: row.sellCity,
        net: D(row.net ?? 0),
      }),
      inline: false,
    });
  }
  if (seRow?.silverPerFavor != null) {
    fields.push({
      name: t(locale, 'faction.seName', { favor: D(seRow.favor, 0) }),
      value: t(locale, 'faction.seValue', { silver: D(seRow.silverPerFavor * 1000, 0), city: seRow.sellCity }),
      inline: false,
    });
  }
  if (r.missingIds.length) {
    fields.push({
      name: t(locale, 'faction.noPrice'),
      value: t(locale, 'faction.noPriceValue', { n: r.missingIds.length }),
      inline: false,
    });
  }

  return {
    embeds: [
      {
        title: t(locale, 'faction.title', { risky: risky ? t(locale, 'faction.riskySuffix') : '' }),
        color: best.length && seRow?.silverPerFavor != null && best[0].silverPerFavor! > seRow.silverPerFavor ? COLOR_OK : COLOR_BAD,
        thumbnail: { url: iconUrl(best[0]?.id ?? 'T1_FACTION_CAERLEON_TOKEN_1', 64) },
        description: t(locale, 'faction.description', {
          mode: risky ? t(locale, 'faction.descRisky') : t(locale, 'faction.descSafe'),
          n: TOP_N,
        }),
        fields: fields.slice(0, 10),
        footer: { text: t(locale, 'faction.footer') + regionSuffix(locale, region) },
      },
    ],
  };
}
