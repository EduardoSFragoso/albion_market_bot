export interface ItemIndexEntry {
  id: string;
  en: string;
  pt: string;
  tier: number;
  ench: number;
  cat: string;
  craftable: 0 | 1;
}

export interface MarketPrice {
  item_id: string;
  city: string;
  quality: number;
  sell_price_min: number;
  sell_price_min_date: string;
  sell_price_max: number;
  buy_price_min: number;
  buy_price_min_date: string;
  buy_price_max: number;
  buy_price_max_date: string;
}

export interface FlipResult {
  buyCity: string;
  sellCity: string;
  buyMode: 'instant' | 'order';
  sellMode: 'instant' | 'order';
  buyPrice: number;
  sellPrice: number;
  netPrice: number;
  profitPerUnit: number;
  profitPct: number;
  stale: boolean;
}

export interface CraftResult {
  ok: boolean;
  reason?: string;
  outputId: string;
  amountPerCraft: number;
  materials: Array<{
    id: string;
    countPerCraft: number;
    effectiveCount: number;
    unitPrice: number;
    cost: number;
    missingPrice: boolean;
  }>;
  materialCost: number;
  totalCost: number;
  salePrice: number;
  revenue: number;
  profit: number;
  profitPctOfCost: number;
  missingCities: string[];
  missingSalePrice?: boolean;
}

export interface RankEntry {
  itemId: string;
  en: string;
  pt: string;
  tier: number;
  ench: number;
  buyCity: string;
  buyPrice: number;
  sellCity: string;
  salePrice: number;
  netPrice: number;
  profit: number;
  profitPct: number;
}

export interface RankResponse {
  universeSize: number;
  entries: RankEntry[];
  error?: string;
}

export interface EnchantRow {
  ench: number;
  outputId: string;
  en: string;
  pt: string;
  hasRecipe: boolean;
  buyPrice: number | null;
  buyCity: string | null;
  craftCost: number | null;
  craftCities: string;
  buyPlan: Array<{
    city: string;
    total: number;
    items: Array<{ id: string; en: string; pt: string; count: number; unitPrice: number; subtotal: number }>;
  }>;
  missing: string[];
  cheaper: 'buy' | 'craft' | null;
  savings: number | null;
  savingsPct: number | null;
}

export interface EnchantResponse {
  server: string;
  baseId: string;
  rows: EnchantRow[];
  error?: string;
}
export interface InteractionOption {
  name: string;
  value: string | number | boolean;
  type: number;
}

export interface Interaction {
  type: number; // 1 = PING, 2 = APPLICATION_COMMAND, 3 = MESSAGE_COMPONENT
  application_id?: string;
  token?: string; // interaction token — basta para followup, sem bot token
  locale?: string; // idioma do cliente de quem chamou (ex.: "pt-BR", "en-US")
  user?: { id: string }; // presente quando a interação vem de DM
  member?: { user?: { id: string } }; // presente em servidores
  data?: {
    id?: string;
    name?: string;
    options?: InteractionOption[];
    // ---- só em interações de componente (type 3) ----
    custom_id?: string;
    component_type?: number;
    values?: string[];
  };
}
export interface EmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface Embed {
  title?: string;
  description?: string;
  color?: number;
  fields?: EmbedField[];
  thumbnail?: { url: string };
  footer?: { text: string };
}

export interface SelectOption {
  label: string;
  value: string;
  emoji?: { name: string };
  default?: boolean;
}

export interface SelectMenuComponent {
  type: 3; // STRING_SELECT
  custom_id: string;
  options: SelectOption[];
  placeholder?: string;
}

export interface ActionRow {
  type: 1;
  components: Array<SelectMenuComponent>;
}

export interface MessageData {
  content?: string;
  embeds?: Embed[];
  components?: ActionRow[];
  flags?: number; // 64 = ephemeral (só quem chamou vê)
}

export interface Env {
  SITE_URL: string;
  DISCORD_PUBLIC_KEY: string;
  DISCORD_APPLICATION_ID: string;
  /** Preferências por usuário (idioma). Criar com `wrangler kv namespace create`. */
  USER_SETTINGS?: KVNamespace;
}

// ---------- Respostas novas da API (diários, transmutação, fundição) ----------

export interface JournalReturnRow {
  id: string;
  count: number;
  unitPrice: number;
  value: number;
  missingPrice: boolean;
}

export interface JournalResult {
  ok: boolean;
  reason?: 'missing-price';
  journalId: string;
  fillFame: number;
  journalCost: number;
  journalCostSource: 'market' | 'npc';
  journalCostUnavailable?: 'no-data' | 'no-side-price';
  silverReturn?: number;
  fullJournalPrice: number;
  sellFullNet: number;
  returns: JournalReturnRow[];
  grossValue: number;
  netValue: number;
  profit: number;
  firstCycleProfit: number;
  missingPrice: boolean;
}

export interface JournalResponse {
  server: string;
  type: string;
  tier: number;
  buyCity: string;
  sellCity: string;
  result: JournalResult;
  error?: string;
}

export interface TransmuteResult {
  ok: boolean;
  reason?: 'missing-price';
  sourceId: string;
  targetId: string;
  quantity: number;
  totalFeeWithStation: number;
  stationFeePer100Nutrition: number;
  sourceUnitPrice: number;
  sourceMissing: boolean;
  unitCost: number;
  totalCost: number;
  targetUnitPrice: number;
  targetMissing: boolean;
  totalRevenue: number;
  profit: number;
  directBuyUnitPrice: number;
  directBuyTotal: number;
  directBuyMissing: boolean;
}

export interface TransmuteResponse {
  server: string;
  buyCity: string;
  sellCity: string;
  result: TransmuteResult;
  error?: string;
}

export interface FoundryRoute {
  kind: 'combine' | 'silver' | 'se' | 'resources' | 'favor';
  craftCost: number;
  yield: number;
  crafts: number;
  totalCost: number;
  perUnit: number;
  missingPrice: boolean;
  missingId?: string;
}

export interface FoundryResult {
  ok: boolean;
  reason?: 'missing-price';
  targetId: string;
  quantity: number;
  routes: FoundryRoute[];
  bestRoute: number;
  bestCost: number;
  directBuyUnitPrice: number;
  directBuyTotal: number;
  directBuyMissing: boolean;
  sellNetUnit: number;
  sellNetTotal: number;
  sellMissing?: boolean;
}

export interface FoundryResponse {
  server: string;
  item: string;
  buyCity: string;
  sellCity: string;
  result: FoundryResult;
  error?: string;
}

export interface FactionRow {
  id: string;
  category: 'capa' | 'token' | 'mount' | 'bau' | 'vanity' | 'se';
  favor: number;
  factions: string[];
  sellCity: string | null;
  salePrice: number | null;
  net: number | null;
  silverPerFavor: number | null;
  missingPrice: boolean;
}

export interface FactionResult {
  ok: boolean;
  reason?: 'missing-price';
  missingIds: string[];
  rows: FactionRow[];
  seSilverPerFavor: number | null;
}

export interface FactionResponse {
  server: string;
  sellMode: string;
  result: FactionResult;
  error?: string;
}
