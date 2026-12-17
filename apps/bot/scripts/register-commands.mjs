#!/usr/bin/env node
// Registra os 10 slash commands do bot globalmente na API do Discord.
// Node puro (fetch), sem dependências — nada de @albion/core aqui.
//
// Localização da UI: o default é PT-BR e há name/description_localizations
// em en-US/en-GB — o Discord mostra o idioma do CLIENTE de quem olha
// (a preferência do /config não afeta a lista de comandos; a interação
// sempre chega com os nomes default, então o worker não muda).
//
// Credenciais: env DISCORD_BOT_TOKEN e DISCORD_APPLICATION_ID,
// ou o arquivo apps/bot/.dev.vars no formato KEY=VALUE.
//
// Uso: node scripts/register-commands.mjs

import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

function loadDevVars() {
  const file = resolve(here, '..', '.dev.vars');
  if (!existsSync(file)) return {};
  const vars = {};
  for (const rawLine of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key) vars[key] = value;
  }
  return vars;
}

const devVars = loadDevVars();
const TOKEN = process.env.DISCORD_BOT_TOKEN || devVars.DISCORD_BOT_TOKEN;
const APP_ID = process.env.DISCORD_APPLICATION_ID || devVars.DISCORD_APPLICATION_ID;

if (!TOKEN) {
  console.error('❌ DISCORD_BOT_TOKEN não definido (env ou apps/bot/.dev.vars).');
  console.error('   Pegue o token em: Discord Developer Portal → seu app → Bot → Reset Token.');
  process.exit(1);
}
if (!APP_ID) {
  console.error('❌ DISCORD_APPLICATION_ID não definido (env ou apps/bot/.dev.vars).');
  console.error('   Pegue o ID em: Discord Developer Portal → seu app → General Information.');
  process.exit(1);
}

// Helper: mesmo texto de EN para as duas variantes de inglês que o Discord
// reconhece (sem en-GB, quem usa cliente britânico veria o default em PT).
const EN = (name, description) => ({
  name_localizations: { 'en-US': name, 'en-GB': name },
  description_localizations: { 'en-US': description, 'en-GB': description },
});

// Helper para choices: value é o mesmo para todo mundo (o que a API recebe).
const choice = (name, value, enName) => ({
  name,
  value,
  name_localizations: enName ? { 'en-US': enName, 'en-GB': enName } : undefined,
});

const MAIN_CITIES = [
  'Thetford',
  'Fort Sterling',
  'Lymhurst',
  'Bridgewatch',
  'Martlock',
  'Caerleon',
  'Brecilien',
  'Black Market',
];

const BEST_CITY = { name: 'Melhor cidade (seguras)', value: 'best', enName: 'Best city (safe)' };

const ITEM_OPTION = {
  name: 'item',
  description: 'Nome do item (PT ou EN) ou id exato (ex.: T4_BAG)',
  type: 3, // STRING
  required: true,
  ...EN('item', 'Item name (PT or EN) or exact id (e.g. T4_BAG)'),
};

const RRR_OPTION = {
  name: 'rrr',
  description: 'Resource Return Rate (0–0.6; padrão 0.152 = base)',
  type: 10, // NUMBER
  required: false,
  min_value: 0,
  max_value: 0.6,
  ...EN('rrr', 'Resource Return Rate (0–0.6; default 0.152 = base)'),
};

const RISK_OPTION = {
  name: 'incluir_risco',
  description: 'Na melhor cidade: incluir Caerleon e Black Market (risco PvP)',
  type: 5, // BOOLEAN
  required: false,
  ...EN('include_risk', 'For best city: include Caerleon and Black Market (PvP risk)'),
};

const SELL_CITY_OPTION = (padrao) => ({
  name: 'cidade_venda',
  description: `Cidade onde vende (padrão: ${padrao})`,
  type: 3,
  required: false,
  choices: [...MAIN_CITIES.map((c) => choice(c, c)), choice(BEST_CITY.name, BEST_CITY.value, BEST_CITY.enName)],
  ...EN('sell_city', `City where you sell (default: ${padrao})`),
});

const commands = [
  {
    name: 'preco',
    description: 'Mostra preços de um item por cidade (vender por / comprar por) e a melhor rota.',
    ...EN('price', 'Item prices per city (buy now / sell now) and the best route.'),
    options: [
      ITEM_OPTION,
      {
        name: 'qualidade',
        description: 'Qualidade do item (padrão: 1 — Normal)',
        type: 4, // INTEGER
        required: false,
        min_value: 1,
        max_value: 5,
        ...EN('quality', 'Item quality (default: 1 — Normal)'),
      },
    ],
  },
  {
    name: 'craft',
    description: 'Calcula custo de fabricação, receita e lucro líquido de um item.',
    ...EN('craft', 'Computes crafting cost, revenue and net profit of an item.'),
    options: [
      ITEM_OPTION,
      {
        name: 'cidade_compra',
        description: 'Cidade onde compra os materiais (padrão: Caerleon)',
        type: 3,
        required: false,
        choices: [...MAIN_CITIES.map((c) => choice(c, c)), choice(BEST_CITY.name, BEST_CITY.value, BEST_CITY.enName)],
        ...EN('buy_city', 'City where you buy materials (default: Caerleon)'),
      },
      SELL_CITY_OPTION('Black Market'),
      RISK_OPTION,
      RRR_OPTION,
    ],
  },
  {
    name: 'lucro',
    description: 'Top 5 rotas de lucro comprando instantâneo e vendendo em ordem, com impostos.',
    ...EN('profit', 'Top 5 profit routes buying instantly and selling per order, with taxes.'),
    options: [ITEM_OPTION],
  },
  {
    name: 'encantamento',
    description: 'Compara comprar o item pronto vs. craftar em cada nível de encantamento (.0 a .3).',
    ...EN('enchantment', 'Compares buying the item vs. crafting at each enchantment level (.0 to .3).'),
    options: [ITEM_OPTION, RRR_OPTION],
  },
  {
    name: 'oportunidades',
    description: 'Top 10 itens mais lucrativos para craftar e vender no Black Market (scan em massa).',
    ...EN('opportunities', 'Top 10 most profitable items to craft and sell at the Black Market (bulk scan).'),
    options: [
      {
        name: 'tier_min',
        description: 'Tier inicial do scan (padrão: 4)',
        type: 4, // INTEGER
        required: false,
        min_value: 1,
        max_value: 8,
        ...EN('tier_min', 'Starting tier of the scan (default: 4)'),
      },
      {
        name: 'tier_max',
        description: 'Tier final do scan (padrão: 6)',
        type: 4,
        required: false,
        min_value: 1,
        max_value: 8,
        ...EN('tier_max', 'Ending tier of the scan (default: 6)'),
      },
      {
        name: 'encantamento',
        description: 'Filtra por nível de encantamento (padrão: sem filtro)',
        type: 4,
        required: false,
        min_value: 0,
        max_value: 3,
        ...EN('enchantment', 'Filters by enchantment level (default: no filter)'),
      },
      {
        name: 'ordenar',
        description: 'Ordenação do resultado (padrão: lucro líquido)',
        type: 3,
        required: false,
        choices: [
          choice('Lucro líquido', 'lucro', 'Net profit'),
          choice('Margem %', 'margem', 'Margin %'),
        ],
        ...EN('sort', 'Result ordering (default: net profit)'),
      },
    ],
  },
  {
    name: 'diarios',
    description: 'Lucro de diário de trabalhador: rodar o job vs. vender o journal cheio.',
    ...EN('journals', 'Laborer journal profit: running the job vs. selling the full journal.'),
    options: [
      {
        name: 'tipo',
        description: 'Tipo de diário (padrão: minério)',
        type: 3,
        required: false,
        choices: [
          choice('Madeira (Lenhador)', 'wood', 'Wood (Lumberjack)'),
          choice('Minério (Prospector)', 'ore', 'Ore (Prospector)'),
          choice('Fibra (Lavrador)', 'fiber', 'Fiber (Farmer)'),
          choice('Couro (Guarda-caça)', 'hide', 'Hide (Hunter)'),
          choice('Pedra (Canteiro)', 'stone', 'Stone (Quarrier)'),
          choice('Pesca (Pescador)', 'fishing', 'Fishing (Fisherman)'),
          choice('Guerreiro (Ferreiro)', 'warrior', 'Warrior (Blacksmith)'),
          choice('Caçador (Flecheiro)', 'hunter', 'Hunter (Fletcher)'),
          choice('Mago (Imbuidor)', 'mage', 'Mage (Infuser)'),
          choice('Funileiro (Tinker)', 'toolmaker', 'Tinkering (Tinker)'),
          choice('Mercenário', 'mercenary', 'Mercenary'),
        ],
        ...EN('type', 'Journal type (default: ore)'),
      },
      {
        name: 'tier',
        description: 'Tier do diário (2–8; padrão: 4)',
        type: 4,
        required: false,
        min_value: 2,
        max_value: 8,
        ...EN('tier', 'Journal tier (2–8; default: 4)'),
      },
      {
        name: 'rendimento',
        description: 'Rendimento do trabalhador em % (1–400; padrão: 100)',
        type: 4,
        required: false,
        min_value: 1,
        max_value: 400,
        ...EN('yield', 'Laborer yield in % (1–400; default: 100)'),
      },
      SELL_CITY_OPTION('melhor cidade'),
      RISK_OPTION,
    ],
  },
  {
    name: 'transmutar',
    description: 'Transmutação de recursos na foundry: caminho mais barato vs. comprar o destino pronto.',
    ...EN('transmute', 'Resource transmutation at the foundry: cheapest path vs. buying the target.'),
    options: [
      {
        name: 'recurso',
        description: 'Recurso (padrão: minério)',
        type: 3,
        required: false,
        choices: [
          choice('Madeira', 'wood', 'Wood'),
          choice('Fibra', 'fiber', 'Fiber'),
          choice('Couro', 'hide', 'Hide'),
          choice('Minério', 'ore', 'Ore'),
          choice('Pedra', 'stone', 'Stone'),
        ],
        ...EN('resource', 'Resource (default: ore)'),
      },
      {
        name: 'tier_de',
        description: 'Tier de origem (4–8; padrão: 5)',
        type: 4,
        required: false,
        min_value: 4,
        max_value: 8,
        ...EN('tier_from', 'Source tier (4–8; default: 5)'),
      },
      {
        name: 'tier_para',
        description: 'Tier de destino (4–8; padrão: 6)',
        type: 4,
        required: false,
        min_value: 4,
        max_value: 8,
        ...EN('tier_to', 'Target tier (4–8; default: 6)'),
      },
      {
        name: 'taxa_estacao',
        description: 'Taxa da estação do dono, prata por 100 de nutrição (padrão: 0)',
        type: 4,
        required: false,
        min_value: 0,
        max_value: 1000000,
        ...EN('station_fee', 'Owner station fee, silver per 100 nutrition (default: 0)'),
      },
      SELL_CITY_OPTION('melhor cidade'),
      RISK_OPTION,
    ],
  },
  {
    name: 'fundicao',
    description: 'Caminho mais barato na Artifact Foundry (runas, almas, relíquias, crests, mounts).',
    ...EN('foundry', 'Cheapest path at the Artifact Foundry (runes, souls, relics, crests, mounts).'),
    options: [
      {
        name: 'item',
        description: 'Nome do item (PT ou EN) ou id exato (ex.: T4_RUNE_BENEFACTOR)',
        type: 3,
        required: true,
        ...EN('item', 'Item name (PT or EN) or exact id (e.g. T4_RUNE_BENEFACTOR)'),
      },
      SELL_CITY_OPTION('Caerleon'),
      RISK_OPTION,
    ],
  },
  {
    name: 'faccao',
    description: 'Lojas de facção: quanto prata vale 1.000 Favor de cada item.',
    ...EN('faction', 'Faction shops: how much silver 1,000 Favor is worth per item.'),
    options: [
      {
        name: 'incluir_risco',
        description: 'Vender também em Caerleon e Black Market (risco PvP)',
        type: 5,
        required: false,
        ...EN('include_risk', 'Also sell in Caerleon and Black Market (PvP risk)'),
      },
    ],
  },
  {
    name: 'config',
    description: 'Painel de configurações: idioma e região de mercado das respostas do bot.',
    ...EN('config', 'Settings panel: language and market region for bot responses.'),
    options: [],
  },
];

const url = `https://discord.com/api/v10/applications/${APP_ID}/commands`;

let res;
try {
  res = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bot ${TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(commands),
  });
} catch (err) {
  console.error(`❌ Falha de rede ao chamar a API do Discord: ${err?.message ?? err}`);
  process.exit(1);
}

const text = await res.text();
if (res.status !== 200 && res.status !== 201) {
  console.error(`❌ Discord rejeitou o registro (HTTP ${res.status}):`);
  console.error(text);
  process.exit(1);
}

let list;
try {
  list = JSON.parse(text);
} catch {
  list = null;
}
console.log('✅ Comandos registrados globalmente no Discord:');
if (Array.isArray(list)) {
  for (const c of list) console.log(`   • /${c.name} — ${c.description}`);
} else {
  console.log(text);
}
