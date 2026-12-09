// Dicionário do bot em PT-BR e EN. Espelha o espírito do i18n.ts do site,
// mas é independente (o worker não importa pacote do site).
// Placeholders usam {nome} e são substituídos por t().
// Textos com regras/formatos idênticos entre idiomas (emojis, nomes de cidade,
// nomes de opção do Discord) ficam fora daqui, montados nos handlers.

export type Locale = 'pt' | 'en';

type Entry = Record<Locale, string>;

const STRINGS: Record<string, Entry> = {
  // ---------- comum ----------
  'common.missingItem': {
    pt: '❌ Informe o item (ex.: `{example}`).',
    en: '❌ Tell me the item (e.g. `{example}`).',
  },
  'common.notFound': {
    pt: '❌ Nenhum item encontrado para **{q}**.\n💡 Tente outro termo (PT ou EN) ou o id exato, como `{example}`.',
    en: '❌ No item found for **{q}**.\n💡 Try another term (PT or EN) or the exact id, like `{example}`.',
  },
  'common.apiError': { pt: '⚠️ {detail}', en: '⚠️ {detail}' },
  'bot.unknownCommand': {
    pt: '❓ Comando desconhecido: `/{name}`.',
    en: '❓ Unknown command: `/{name}`.',
  },
  'bot.unexpectedError': {
    pt: 'Erro inesperado — tente novamente.',
    en: 'Unexpected error — try again.',
  },
  'site.serviceUnavailable': {
    pt: 'Serviço do site indisponível — tente novamente em instantes.',
    en: 'Site service unavailable — try again in a moment.',
  },
  'site.itemNotFound': {
    pt: 'Item não encontrado no serviço do site.',
    en: 'Item not found on the site service.',
  },
  'site.serviceError': {
    pt: 'Serviço do site respondeu com erro — tente novamente em instantes.',
    en: 'Site service returned an error — try again in a moment.',
  },
  'site.unexpectedResponse': {
    pt: 'Resposta inesperada do serviço do site.',
    en: 'Unexpected response from the site service.',
  },
  'common.noSafeSellCity': {
    pt: '⚠️ Nenhuma cidade segura tem preço de venda para {target}.',
    en: '⚠️ No safe city has a sell price for {target}.',
  },
  'common.riskyHint': {
    pt: ' Refaça com `incluir_risco` para considerar Caerleon e Black Market.',
    en: ' Run again with `incluir_risco` to include Caerleon and Black Market.',
  },
  'common.baseTaxes': {
    pt: 'Impostos base ({tax}% + {fee}%)',
    en: 'Base taxes ({tax}% + {fee}%)',
  },

  // ---------- /preco ----------
  'preco.title': { pt: '{name} — preços', en: '{name} — prices' },
  'preco.noMarket': {
    pt: '⚠️ Sem dados de mercado para **{name}** (qualidade {q}) no momento.',
    en: '⚠️ No market data for **{name}** (quality {q}) right now.',
  },
  'preco.header': {
    pt: 'Cidade       | Comprar agora | Vender agora',
    en: 'City          | Buy now       | Sell now',
  },
  'preco.summary': { pt: '⚡ Resumo', en: '⚡ Summary' },
  'preco.summaryBuy': {
    pt: '🛒 Comprar agora: **{city}** ({price})',
    en: '🛒 Buy now: **{city}** ({price})',
  },
  'preco.summarySell': {
    pt: '💰 Vender agora: **{city}** ({price})',
    en: '💰 Sell now: **{city}** ({price})',
  },
  'preco.perCity': { pt: 'Preços por cidade', en: 'Prices per city' },
  'preco.route': { pt: '🚚 Melhor rota', en: '🚚 Best route' },
  'preco.routeValue': {
    pt: 'Compre em **{buy}** (instantâneo), venda em **{sell}** (por ordem) ({sign}{profit} lucro/unid., {pct}%)',
    en: 'Buy in **{buy}** (instant), sell in **{sell}** (per order) ({sign}{profit} profit/unit, {pct}%)',
  },
  'preco.noRoute': { pt: 'Sem rota lucrativa detectada.', en: 'No profitable route detected.' },
  'preco.routeError': {
    pt: '⚠️ Não foi possível calcular a rota agora.',
    en: '⚠️ Could not compute the route right now.',
  },
  'preco.footer': {
    pt: 'Comprar agora = menor oferta (instantâneo) · Vender agora = maior lance (instantâneo) · Rota: compra instantânea → venda em ordem · Qualidade {q}',
    en: 'Buy now = lowest offer (instant) · Sell now = highest bid (instant) · Route: instant buy → order sell · Quality {q}',
  },

  // ---------- /craft ----------
  'craft.targetName': { pt: '**{name}**', en: '**{name}**' },
  'craft.noRecipe': {
    pt: '❌ **{name}** não tem receita de fabricação — posso calcular lucro apenas com /preco ou /lucro.',
    en: '❌ **{name}** has no crafting recipe — I can only compute profit with /preco or /lucro.',
  },
  'craft.missingPrice': {
    pt: '⚠️ Dados de mercado incompletos para **{name}**; sem lucro calculado.{extra}',
    en: '⚠️ Incomplete market data for **{name}**; no profit computed.{extra}',
  },
  'craft.missingList': { pt: ' Faltam preços para: {list}.', en: ' Missing prices for: {list}.' },
  'craft.productMissing': { pt: 'produto em {city}', en: 'product in {city}' },
  'craft.unexpected': {
    pt: '⚠️ Não consegui calcular a fabricação de **{name}**: {reason}.',
    en: '⚠️ Could not compute crafting for **{name}**: {reason}.',
  },
  'craft.materials': { pt: '🧱 Materiais', en: '🧱 Materials' },
  'craft.noMaterials': { pt: '(sem recursos)', en: '(no resources)' },
  'craft.noPriceWarn': { pt: ' ⚠️ sem preço', en: ' ⚠️ no price' },
  'craft.matCost': { pt: 'Custo dos materiais', en: 'Material cost' },
  'craft.revenue': { pt: 'Receita ({city})', en: 'Revenue ({city})' },
  'craft.netProfit': { pt: 'Lucro líquido / craft', en: 'Net profit / craft' },
  'craft.ofCost': { pt: '({pct} do custo)', en: '({pct} of cost)' },
  'craft.attention': { pt: '⚠️ Atenção', en: '⚠️ Attention' },
  'craft.missingAtCity': {
    pt: 'Sem preço em **{city}** para: {list}.',
    en: 'No price in **{city}** for: {list}.',
  },
  'craft.cheapestCity': {
    pt: '🎯 Cidade mais barata p/ comprar materiais',
    en: '🎯 Cheapest city to buy materials',
  },
  'craft.cheapestValue': {
    pt: '**{city}** ({price} de custo médio — você pediu **{asked}**)',
    en: '**{city}** ({price} average cost — you asked for **{asked}**)',
  },
  'craft.cheapestRow': {
    pt: '{name}: **{city}** ({price})',
    en: '{name}: **{city}** ({price})',
  },
  'craft.cheapestNone': { pt: '— (você pediu **{asked}**)', en: '— (you asked for **{asked}**)' },
  'craft.title': { pt: '{name} — fabricação', en: '{name} — crafting' },
  'craft.footer': {
    pt: 'Compra em {buy} · Venda em {sell} · RRR {rrr}% · {taxes}',
    en: 'Buy in {buy} · Sell in {sell} · RRR {rrr}% · {taxes}',
  },

  // ---------- /lucro ----------
  'lucro.noData': {
    pt: '⚠️ Sem dados de mercado suficientes para calcular rotas de **{name}**.',
    en: '⚠️ Not enough market data to compute routes for **{name}**.',
  },
  'lucro.title': { pt: '{name} — top rotas de lucro', en: '{name} — top profit routes' },
  'lucro.description': {
    pt: 'Compra instantânea → venda em ordem, com impostos já descontados.',
    en: 'Instant buy → order sell, taxes already deducted.',
  },
  'lucro.routeLine': {
    pt: 'compra {buy} → venda {sell} | lucro {sign}{profit} ({pct}%)',
    en: 'buy {buy} → sell {sell} | profit {sign}{profit} ({pct}%)',
  },
  'lucro.bestRoute': { pt: '🚚 Melhor rota', en: '🚚 Best route' },
  'lucro.routeValue': {
    pt: 'Compre em **{buy}**, venda em **{sell}** ({sign}{profit} lucro/unid., {pct}%)',
    en: 'Buy in **{buy}**, sell in **{sell}** ({sign}{profit} profit/unit, {pct}%)',
  },
  'lucro.footer': {
    pt: 'Impostos base: 8% (venda) + 2.5% (setup) · Preços qualidade 1',
    en: 'Base taxes: 8% (sale) + 2.5% (setup) · Quality 1 prices',
  },

  // ---------- /oportunidades ----------
  'oport.none': {
    pt: '⚠️ Nenhuma oportunidade encontrada para T{a}–T{b} agora.\n💡 Dados dependem de scans da comunidade — tente outra faixa de tier.',
    en: '⚠️ No opportunities found for T{a}–T{b} right now.\n💡 Data depends on community scans — try another tier range.',
  },
  'oport.title': {
    pt: '🔎 Oportunidades de flip (Black Market)',
    en: '🔎 Flip opportunities (Black Market)',
  },
  'oport.footer': {
    pt: 'Compra instantânea na cidade mais barata · Venda instantânea na Black Market · T{a}–T{b}{ench} · detalhe completo no site',
    en: 'Instant buy in the cheapest city · Instant sell at the Black Market · T{a}–T{b}{ench} · full detail on the website',
  },
  'oport.footerEnch': { pt: ' · encantamento {ench}', en: ' · enchantment {ench}' },

  // ---------- /encantamento ----------
  'ench.noData': { pt: '⚠️ Sem dados de encantamento para **{name}**.', en: '⚠️ No enchantment data for **{name}**.' },
  'ench.buyReady': { pt: '🛒 comprar pronto: {price} ({city})', en: '🛒 buy it: {price} ({city})' },
  'ench.buyNoOffer': { pt: '🛒 comprar pronto: sem oferta', en: '🛒 buy it: no offer' },
  'ench.craftCost': { pt: '🔨 craftar: {cost}', en: '🔨 craft: {cost}' },
  'ench.craftNoRecipe': { pt: '🔨 craftar: — (sem receita)', en: '🔨 craft: — (no recipe)' },
  'ench.craftNoPrice': { pt: '🔨 craftar: ⚠️ sem preço', en: '🔨 craft: ⚠️ no price' },
  'ench.verdictCraft': { pt: '→ ✅ **craftar** {pct}% mais barato', en: '→ ✅ **crafting** is {pct}% cheaper' },
  'ench.verdictBuy': { pt: '→ ✅ **comprar pronto** {pct}% mais barato', en: '→ ✅ **buying it** is {pct}% cheaper' },
  'ench.verdictTie': { pt: '→ ⚖️ empate', en: '→ ⚖️ tie' },
  'ench.verdictNoData': { pt: '→ ⚠️ sem dados suficientes', en: '→ ⚠️ not enough data' },
  'ench.missingData': { pt: '⚠️ Dado faltando', en: '⚠️ Missing data' },
  'ench.missingDataValue': {
    pt: 'Nível sem veredito = ingrediente sem preço recente no mercado.',
    en: 'Level without verdict = ingredient without a recent market price.',
  },
  'ench.biggestSaving': { pt: '🥇 Maior economia', en: '🥇 Biggest saving' },
  'ench.savingValue': { pt: '**{verb} .{ench}** — {pct}% ({silver} de prata).', en: '**{verb} .{ench}** — {pct}% ({silver} silver).' },
  'ench.verbBuy': { pt: 'Comprar pronto', en: 'Buy it' },
  'ench.verbCraft': { pt: 'Craftar', en: 'Craft' },
  'ench.level': { pt: 'Nível .{ench}', en: 'Level .{ench}' },
  'ench.title': { pt: '{name} — comprar pronto vs. craftar', en: '{name} — buy vs. craft' },
  'ench.footer': {
    pt: 'Comprar = menor oferta viva em qualquer cidade (incl. Black Market) · Craftar = materiais mais baratos, RRR {rrr}% · 📍 = o que comprar em cada cidade (RRR já descontado)',
    en: 'Buy = lowest live offer in any city (incl. Black Market) · Craft = cheapest materials, RRR {rrr}% · 📍 = what to buy in each city (RRR already applied)',
  },

  // ---------- /diarios ----------
  'journals.name': { pt: 'Diário de {label} T{tier}', en: '{label} Journal T{tier}' },
  'journals.noSafeSellCity': {
    pt: '⚠️ Nenhuma cidade segura tem preço de venda para o journal cheio.',
    en: '⚠️ No safe city has a sell price for the full journal.',
  },
  'journals.missingData': {
    pt: '⚠️ Dados de mercado incompletos para **{name}** (retorno sem preço em {city}) — sem lucro calculado.',
    en: '⚠️ Incomplete market data for **{name}** (return without price in {city}) — no profit computed.',
  },
  'journals.runJob': { pt: '🔨 Rodar o job (recorrente)', en: '🔨 Run the job (recurring)' },
  'journals.runJobValue': {
    pt: '{emoji} {profit} por diário\n1ª rodada (pagando o diário): {first}',
    en: '{emoji} {profit} per journal\n1st cycle (paying for the journal): {first}',
  },
  'journals.sellFull': { pt: '🛒 Vender cheio ({city})', en: '🛒 Sell full ({city})' },
  'journals.sellFullValue': { pt: '{emoji} {net} líquido\ncheio: {price}', en: '{emoji} {net} net\nfull: {price}' },
  'journals.sellFullNoPrice': {
    pt: '— sem preço do journal cheio',
    en: '— no price for the full journal',
  },
  'journals.emptyCost': { pt: 'Custo do diário vazio', en: 'Empty journal cost' },
  'journals.emptyCostMarket': {
    pt: '💰 {cost} (mercado em {city})',
    en: '💰 {cost} (market in {city})',
  },
  'journals.emptyCostNpc': {
    pt: '🏛 {cost} (NPC — sem preço no mercado)',
    en: '🏛 {cost} (NPC — no market price)',
  },
  'journals.fillFame': { pt: 'Fama para encher', en: 'Fame to fill' },
  'journals.grossReturn': { pt: 'Retorno bruto médio', en: 'Average gross return' },
  'journals.grossReturnValue': {
    pt: '📦 {gross} (lootlist — quantidades fracionadas)',
    en: '📦 {gross} (lootlist — fractional amounts)',
  },
  'journals.netReturn': { pt: 'Retorno líquido', en: 'Net return' },
  'journals.noPrice': { pt: '⚠️ Sem preço', en: '⚠️ No price' },
  'journals.noPriceValue': {
    pt: '{n} item(ns) do loot sem preço vivo em {city} — valores podem estar incompletos.',
    en: '{n} loot item(s) without a live price in {city} — values may be incomplete.',
  },
  'journals.title': { pt: '{name} — diário de trabalhador', en: '{name} — laborer journal' },
  'journals.footer': {
    pt: 'Compra em {buy} · Venda em {sell} · Rendimento {yield}% · {taxes} · O trabalhador devolve o diário vazio',
    en: 'Buy in {buy} · Sell in {sell} · Yield {yield}% · {taxes} · The laborer returns the empty journal',
  },

  // ---------- /transmutar ----------
  'transmute.noSafeSellCity': {
    pt: '⚠️ Nenhuma cidade segura tem preço de venda para o recurso destino.',
    en: '⚠️ No safe city has a sell price for the target resource.',
  },
  'transmute.missingData': {
    pt: '⚠️ Dados de mercado incompletos para **{from} → {to}**{extra} — sem lucro calculado.',
    en: '⚠️ Incomplete market data for **{from} → {to}**{extra} — no profit computed.',
  },
  'transmute.missingList': { pt: ': sem preço para {list}', en: ': no price for {list}' },
  'transmute.missingAt': { pt: '{name} em {city}', en: '{name} in {city}' },
  'transmute.listAnd': { pt: ' e ', en: ' and ' },
  'transmute.transmute': { pt: '🔨 Transmutar', en: '🔨 Transmute' },
  'transmute.transmuteValue': {
    pt: '{emoji} {profit} de lucro\n{total} total ({unit}/un) + taxa da estação {fee}',
    en: '{emoji} {profit} profit\n{total} total ({unit}/unit) + station fee {fee}',
  },
  'transmute.sellTarget': { pt: '📊 Vender destino ({city})', en: '📊 Sell target ({city})' },
  'transmute.sellValue': { pt: '{total} total ({unit}/un)', en: '{total} total ({unit}/unit)' },
  'transmute.buyTarget': { pt: '🛒 Comprar destino pronto', en: '🛒 Buy target ready-made' },
  'transmute.noPrice': { pt: '— sem preço', en: '— no price' },
  'transmute.worthIt': { pt: '⚖️ Vale a pena?', en: '⚖️ Worth it?' },
  'transmute.transmuteBetter': {
    pt: '✅ Transmutar sai **{x}** mais barato que comprar o destino pronto.',
    en: '✅ Transmuting is **{x}** cheaper than buying the target ready-made.',
  },
  'transmute.buyBetter': {
    pt: '❌ Comprar o destino pronto sai **{x}** mais barato.',
    en: '❌ Buying the target ready-made is **{x}** cheaper.',
  },
  'transmute.footer': {
    pt: 'Compra em {buy} · Venda em {sell} · Taxa da estação {fee}/100 nutrição · {taxes}',
    en: 'Buy in {buy} · Sell in {sell} · Station fee {fee}/100 nutrition · {taxes}',
  },

  // ---------- /fundicao ----------
  'foundry.unknownItem': {
    pt: '❌ **{name}** não está no catálogo da Foundry / Antiquarian\'s Den.',
    en: '❌ **{name}** is not in the Foundry / Antiquarian\'s Den catalog.',
  },
  'foundry.missingData': {
    pt: '⚠️ Dados de mercado incompletos para **{name}** — nenhuma rota com preço completo agora.',
    en: '⚠️ Incomplete market data for **{name}** — no route with complete prices right now.',
  },
  'foundry.cheapestRoute': { pt: '🔨 Rota mais barata', en: '🔨 Cheapest route' },
  'foundry.routeValue': {
    pt: '{kind}: {total} total ({per}/un, {n} craft{s})',
    en: '{kind}: {total} total ({per}/unit, {n} craft{s})',
  },
  'foundry.buyTarget': { pt: '🛒 Comprar destino pronto', en: '🛒 Buy target ready-made' },
  'foundry.sell': { pt: '📊 Vender ({city})', en: '📊 Sell ({city})' },
  'foundry.sellValue': { pt: '{emoji} {net} líquido', en: '{emoji} {net} net' },
  'foundry.sellNoPrice': { pt: '— sem preço de venda', en: '— no sell price' },
  'foundry.otherRoutes': { pt: '🔀 Outras rotas', en: '🔀 Other routes' },
  'foundry.worthIt': { pt: '⚖️ Vale a pena?', en: '⚖️ Worth it?' },
  'foundry.craftBetter': {
    pt: '✅ Craftar na foundry sai **{x}** mais barato que comprar pronto.',
    en: '✅ Crafting at the foundry is **{x}** cheaper than buying ready-made.',
  },
  'foundry.buyBetter': {
    pt: '❌ Comprar pronto sai **{x}** mais barato.',
    en: '❌ Buying ready-made is **{x}** cheaper.',
  },
  'foundry.title': { pt: '{name} — fundição ({q}×)', en: '{name} — foundry ({q}×)' },
  'foundry.footer': {
    pt: 'Compra em {buy} · Venda em {sell} · {taxes} · Mounts/crests não tradeam na AODP (só custo)',
    en: 'Buy in {buy} · Sell in {sell} · {taxes} · Mounts/crests are not traded on AODP (cost only)',
  },

  // ---------- /faccao ----------
  'faction.catalogEmpty': {
    pt: '⚠️ Nenhum item do catálogo de facção tem preço vivo na AODP agora — depende dos scans da comunidade.',
    en: '⚠️ No faction catalog item has a live AODP price right now — it depends on community scans.',
  },
  'faction.rowValue': {
    pt: '💰 {silver} prata / 1.000 Favor\n🛒 Vender em {city} · líquido {net}',
    en: '💰 {silver} silver / 1,000 Favor\n🛒 Sell in {city} · net {net}',
  },
  'faction.seName': {
    pt: '⚡ Energia Engarrafada — {favor} Favor (referência)',
    en: '⚡ Siphoned Energy — {favor} Favor (reference)',
  },
  'faction.seValue': {
    pt: '💰 {silver} prata / 1.000 Favor\n🛒 Vender em {city} · ✅ paga acima = melhor que a energia',
    en: '💰 {silver} silver / 1,000 Favor\n🛒 Sell in {city} · ✅ pays above = better than the energy',
  },
  'faction.noPrice': { pt: '⚠️ Sem preço', en: '⚠️ No price' },
  'faction.noPriceValue': {
    pt: '{n} item(ns) sem preço vivo na AODP (não-tradeáveis ou sem scan) — ficam de fora do ranking.',
    en: '{n} item(s) without a live AODP price (non-tradeable or unscanned) — left out of the ranking.',
  },
  'faction.title': { pt: '⚔️ Facção — prata por 1.000 Favor{risky}', en: '⚔️ Faction — silver per 1,000 Favor{risky}' },
  'faction.riskySuffix': { pt: ' (com risco)', en: ' (with risk)' },
  'faction.description': {
    pt: 'Venda na melhor cidade{mode} · impostos base · top {n} do catálogo',
    en: 'Sell in the best city{mode} · base taxes · top {n} of the catalog',
  },
  'faction.descSafe': { pt: ' segura', en: ' (safe)' },
  'faction.descRisky': {
    pt: ' (incluindo Caerleon/Black Market)',
    en: ' (including Caerleon/Black Market)',
  },
  'faction.footer': {
    pt: 'Comparação com comprar itens direto no mercado: use /preco',
    en: 'To compare with buying items on the market: use /preco',
  },

  // ---------- /config ----------
  'config.title': { pt: '⚙️ Configurações', en: '⚙️ Settings' },
  'config.description': {
    pt: 'Escolha o idioma das respostas do bot e a região do mercado (server do Albion). Fica salvo para você e vale para todos os comandos.\n\n💡 Os nomes dos comandos continuam os mesmos para todo mundo.',
    en: 'Choose the language of the bot responses and the market region (Albion server). It is saved for you and applies to every command.\n\n💡 Command names stay the same for everyone.',
  },
  'config.saved': { pt: '\n\n✅ Idioma alterado para **{lang}**.', en: '\n\n✅ Language changed to **{lang}**.' },
  'config.regionSaved': { pt: '\n\n✅ Região alterada para **{region}**.', en: '\n\n✅ Region changed to **{region}**.' },
  'config.notSaved': {
    pt: '\n\n⚠️ Armazenamento não configurado — a preferência não foi salva.',
    en: '\n\n⚠️ Storage not configured — the preference was not saved.',
  },
  'config.selectPlaceholder': { pt: 'Selecione o idioma…', en: 'Select a language…' },
  'config.langPt': { pt: 'Português (Brasil)', en: 'Português (Brasil)' },
  'config.langEn': { pt: 'English (US)', en: 'English (US)' },
  'config.regionPlaceholder': { pt: 'Selecione a região…', en: 'Select a region…' },
  'config.regionWest': { pt: '🌎 Américas (West)', en: '🌎 Americas (West)' },
  'config.regionEurope': { pt: '🌍 Europa (Europe)', en: '🌍 Europe' },
  'config.regionEast': { pt: '🌏 Ásia (East)', en: '🌏 Asia (East)' },
};

export function t(
  locale: Locale,
  key: string,
  vars?: Record<string, string | number | null | undefined>,
): string {
  const entry = STRINGS[key];
  const template = entry ? entry[locale] ?? entry.pt : key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, k: string) =>
    k in vars ? String(vars[k]) : match,
  );
}

// Sufixo do rodapé dos cards de preço: mostra de qual região (server AODP)
// veio o dado — preços de Europe/East diferem de West e sem isso a fonte fica
// invisível para quem trocou de região.
const REGION_SUFFIX_KEYS: Record<string, string> = {
  west: 'config.regionWest',
  europe: 'config.regionEurope',
  east: 'config.regionEast',
};

export function regionSuffix(locale: Locale, region: string): string {
  const key = REGION_SUFFIX_KEYS[region] ?? 'config.regionWest';
  return ` · ${t(locale, key)}`;
}

// ---------- Rótulos de domínio (chaves da API → texto por idioma) ----------

export const JOURNAL_TYPE_LABELS: Record<string, Entry> = {
  wood: { pt: 'Madeira (Lenhador)', en: 'Wood (Lumberjack)' },
  ore: { pt: 'Minério (Prospector)', en: 'Ore (Prospector)' },
  fiber: { pt: 'Fibra (Lavrador)', en: 'Fiber (Farmer)' },
  hide: { pt: 'Couro (Guarda-caça)', en: 'Hide (Hunter)' },
  stone: { pt: 'Pedra (Canteiro)', en: 'Stone (Quarrier)' },
  fishing: { pt: 'Pesca (Pescador)', en: 'Fishing (Fisherman)' },
  warrior: { pt: 'Guerreiro (Ferreiro)', en: 'Warrior (Blacksmith)' },
  hunter: { pt: 'Caçador (Flecheiro)', en: 'Hunter (Fletcher)' },
  mage: { pt: 'Mago (Imbuidor)', en: 'Mage (Infuser)' },
  toolmaker: { pt: 'Funileiro (Tinker)', en: 'Tinkering (Tinker)' },
  mercenary: { pt: 'Mercenário', en: 'Mercenary' },
};

export const RESOURCE_LABELS: Record<string, Entry> = {
  wood: { pt: 'Madeira', en: 'Wood' },
  fiber: { pt: 'Fibra', en: 'Fiber' },
  hide: { pt: 'Couro', en: 'Hide' },
  ore: { pt: 'Minério', en: 'Ore' },
  stone: { pt: 'Pedra', en: 'Stone' },
};

export const FOUNDRY_KIND_LABELS: Record<string, Entry> = {
  combine: { pt: 'combinar 5× do tier anterior', en: 'combine 5× of previous tier' },
  silver: { pt: 'prata + insumo', en: 'silver + material' },
  se: { pt: 'Energia Sugada', en: 'Siphoned Energy' },
  resources: { pt: 'recursos fixos', en: 'fixed resources' },
  favor: { pt: 'Favor (Den)', en: 'Favor (Den)' },
};

export function labelFor(
  table: Record<string, Entry>,
  key: string,
  locale: Locale,
): string {
  return table[key]?.[locale] ?? key;
}
