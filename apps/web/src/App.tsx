import { useEffect, useState } from 'react';
import { iconUrl, displayItemName } from '@albion/core/presentation';
import type { ItemIndexEntry } from '@albion/core';
import { rankGroupPredicate } from '@albion/core';
import type { Locale } from './i18n';
import { t } from './i18n';
import { getRegion, setRegion, type Region } from './api';
import { usePersistedState } from './usePersistedState';
import SearchBar from './components/SearchBar';
import PricesPanel from './components/PricesPanel';
import CraftPanel from './components/CraftPanel';
import OpportunitiesPanel from './components/OpportunitiesPanel';
import EnchantPanel from './components/EnchantPanel';
import RefiningPanel from './components/RefiningPanel';
import GoldWidget from './components/GoldWidget';
import IslandGuide from './components/IslandGuide';
import GuidesPanel from './components/GuidesPanel';
import JournalsPanel from './components/JournalsPanel';
import TransmutePanel from './components/TransmutePanel';
import FoundryPanel from './components/FoundryPanel';
import FactionPanel from './components/FactionPanel';

type Tab = 'rank' | 'prices' | 'craft' | 'production' | 'faction' | 'islands' | 'guides';

type CraftSub = 'equip' | 'consumable' | 'enchant';
type ProductionSub = 'refine' | 'transmute' | 'foundry' | 'journals';

// Filtro de busca da aba Craft: Equipamentos exclui recursos e consumíveis;
// Food + Poção usa o grupo 'consumable' do mesmo predicate do ranking.
const EQUIP_GROUPS = ['weapons', 'armor', 'accessory', 'tool', 'artefact', 'mount', 'magical', 'other'];

// Sub-abas das abas fundidas (mesmo estilo da barra principal, menor).
function SubBar<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Array<{ id: T; label: string }> }) {
  return (
    <div className="mb-4 flex flex-wrap gap-1 rounded-lg bg-zinc-200/60 p-1 text-xs font-medium dark:bg-zinc-900">
      {options.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          className={`rounded-md px-2.5 py-1 transition ${
            value === o.id
              ? 'bg-white text-zinc-900 shadow dark:bg-zinc-800 dark:text-amber-400'
              : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function readPreference(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function savePreference(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Preferences are optional; the site remains usable when storage is blocked.
  }
}

function readSavedItem(): ItemIndexEntry | null {
  try {
    const value: unknown = JSON.parse(readPreference('lastItem') ?? 'null');
    if (!value || typeof value !== 'object' || !('id' in value) || typeof value.id !== 'string') return null;
    if (!('en' in value) || typeof value.en !== 'string' || !('pt' in value) || typeof value.pt !== 'string') return null;
    if (!('tier' in value) || typeof value.tier !== 'number' || !('ench' in value) || typeof value.ench !== 'number') return null;
    if (!('cat' in value) || typeof value.cat !== 'string' || !('craftable' in value) || (value.craftable !== 0 && value.craftable !== 1)) return null;
    return value as ItemIndexEntry;
  } catch {
    return null;
  }
}

export default function App() {
  const [locale, setLocale] = useState<Locale>(() => readPreference('locale') === 'en' ? 'en' : 'pt');
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const [item, setItem] = useState<ItemIndexEntry | null>(readSavedItem);
  const [tab, setTab] = useState<Tab>('rank');
  const [craftSubStored, setCraftSub] = usePersistedState<CraftSub | 'craft'>('tab.craftSub', 'equip');
  // Migração: 'craft' era o valor da sub-aba antiga (Craft | Encantamento).
  const craftSub: CraftSub = craftSubStored === 'craft' ? 'equip' : craftSubStored;
  const [productionSub, setProductionSub] = usePersistedState<ProductionSub>('tab.productionSub', 'refine');
  const [premium, setPremium] = useState(readPreference('premium') !== '0');
  const [region, setRegionState] = useState<Region>(getRegion);

  useEffect(() => { savePreference('locale', locale); }, [locale]);
  useEffect(() => { savePreference('premium', premium ? '1' : '0'); }, [premium]);
  const changeRegion = (r: Region) => {
    setRegion(r);
    setRegionState(r);
  };
  useEffect(() => {
    if (item) savePreference('lastItem', JSON.stringify(item));
  }, [item]);
  useEffect(() => { document.documentElement.classList.toggle('dark', dark); savePreference('theme', dark ? 'dark' : 'light'); }, [dark]);

  const tabs: { id: Tab; label: string }[] = [
    { id: 'rank', label: t(locale, 'tabRank') },
    { id: 'prices', label: t(locale, 'tabPrices') },
    { id: 'craft', label: t(locale, 'tabCraft') },
    { id: 'production', label: t(locale, 'tabProduction') },
    { id: 'faction', label: t(locale, 'tabFaction') },
    { id: 'islands', label: t(locale, 'tabIslands') },
    { id: 'guides', label: t(locale, 'tabGuides') },
  ];

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/95">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <img src={iconUrl('T4_BAG', 64)} alt="" className="h-8 w-8" />
            <div>
              <h1 className="text-base font-bold text-zinc-900 dark:text-zinc-50">{t(locale, 'title')}</h1>
              <p className="hidden text-xs text-zinc-500 sm:block dark:text-zinc-400">{t(locale, 'subtitle')}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <GoldWidget locale={locale} key={region} />
            <select
              value={region}
              onChange={(e) => changeRegion(e.target.value as Region)}
              title={t(locale, 'regionLabel')}
              aria-label={t(locale, 'regionLabel')}
              className="rounded-md bg-transparent px-1.5 py-1.5 text-xs font-semibold text-zinc-600 ring-1 ring-zinc-300 hover:bg-zinc-100 dark:text-zinc-300 dark:ring-zinc-700 dark:hover:bg-zinc-800"
            >
              <option value="west">{t(locale, 'regionWest')}</option>
              <option value="europe">{t(locale, 'regionEurope')}</option>
              <option value="east">{t(locale, 'regionEast')}</option>
            </select>
            <button
              onClick={() => setPremium((p) => !p)}
              title={t(locale, 'premiumMode')}
              aria-pressed={premium}
              className={`rounded-md px-2.5 py-1.5 text-xs font-semibold ring-1 transition ${
                premium
                  ? 'bg-amber-500 text-white ring-amber-500'
                  : 'bg-transparent text-zinc-600 ring-zinc-300 hover:bg-zinc-100 dark:text-zinc-300 dark:ring-zinc-700 dark:hover:bg-zinc-800'
              }`}
            >
              {premium ? 'Premium' : t(locale, 'normalMode')}
            </button>
            <button
              onClick={() => setLocale((l) => (l === 'pt' ? 'en' : 'pt'))}
              className="rounded-md px-2.5 py-1.5 text-xs font-semibold text-zinc-600 ring-1 ring-zinc-300 hover:bg-zinc-100 dark:text-zinc-300 dark:ring-zinc-700 dark:hover:bg-zinc-800"
            >
              {locale.toUpperCase()}
            </button>
            <button
              onClick={() => setDark((d) => !d)}
              aria-label={t(locale, 'themeLabel')}
              className="rounded-md px-2.5 py-1.5 text-xs font-semibold text-zinc-600 ring-1 ring-zinc-300 hover:bg-zinc-100 dark:text-zinc-300 dark:ring-zinc-700 dark:hover:bg-zinc-800"
            >
              {dark ? '☀️' : '🌙'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-6">
        <SearchBar
          onSelect={(i) => { setItem(i); setTab('prices'); }}
          locale={locale}
          filter={tab === 'craft' && craftSub !== 'enchant' ? rankGroupPredicate(craftSub === 'equip' ? EQUIP_GROUPS : ['consumable']) : undefined}
        />

        {item && (
          <div className="mt-6 flex items-center gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
            <img src={iconUrl(item.id, 64)} alt="" className="h-14 w-14" />
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold text-zinc-900 dark:text-zinc-50">
                {displayItemName(item, locale)}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                T{item.tier}{item.ench ? `.${item.ench}` : ''} · {item.id}{item.craftable ? ` · ⚒ ${t(locale, 'craftable')}` : ''}
              </p>
            </div>
          </div>
        )}

        <div className={`flex gap-1 rounded-lg bg-zinc-200/60 p-1 text-sm font-medium dark:bg-zinc-900 ${item ? 'mt-4 mb-4' : 'mt-4'}`}>
          {tabs.map((tb) => (
            <button
              key={tb.id}
              onClick={() => setTab(tb.id)}
              className={`flex-1 rounded-md px-3 py-1.5 transition ${
                tab === tb.id
                  ? 'bg-white text-zinc-900 shadow dark:bg-zinc-800 dark:text-amber-400'
                  : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              {tb.label}
            </button>
          ))}
        </div>

        {/* key={region}: trocar a região remonta os painéis — os fetches regridem
            com o server novo e os filtros sobrevivem (vivem em localStorage). */}
        <div className="min-h-[200px]" key={region}>
          {tab === 'rank' && (
            <OpportunitiesPanel
              locale={locale}
              premium={premium}
              onOpen={(entry) => {
                setItem({ id: entry.itemId, en: entry.en, pt: entry.pt, tier: entry.tier, ench: entry.ench, cat: entry.cat, craftable: 1 });
                setTab('prices');
              }}
            />
          )}
          {tab !== 'rank' && tab !== 'islands' && tab !== 'guides' && tab !== 'production' && tab !== 'faction' && !item && (
            <div className="mt-10 text-center">
              <img src={iconUrl('T8_MAIN_SWORD', 128)} alt="" className="mx-auto h-20 w-20 opacity-80" />
              <p className="mt-4 text-sm text-zinc-500 dark:text-zinc-400">{t(locale, 'search')}</p>
            </div>
          )}
          {tab === 'prices' && item && (
            <PricesPanel itemId={item.id} locale={locale} premium={premium} />
          )}
          {tab === 'craft' && item && (
            <>
              <SubBar value={craftSub} onChange={setCraftSub} options={[
                { id: 'equip', label: t(locale, 'craftSubEquip') },
                { id: 'consumable', label: t(locale, 'craftSubConsumable') },
                { id: 'enchant', label: t(locale, 'tabEnchant') },
              ]} />
              {craftSub === 'enchant'
                ? <EnchantPanel itemId={item.id} locale={locale} />
                : <CraftPanel item={item} locale={locale} premium={premium} />}
            </>
          )}
          {tab === 'production' && (
            <>
              <SubBar value={productionSub} onChange={setProductionSub} options={[
                { id: 'refine', label: t(locale, 'tabRefine') },
                { id: 'transmute', label: t(locale, 'tabTransmute') },
                { id: 'foundry', label: t(locale, 'tabFoundry') },
                { id: 'journals', label: t(locale, 'tabJournals') },
              ]} />
              {productionSub === 'refine' && <RefiningPanel locale={locale} premium={premium} />}
              {productionSub === 'transmute' && <TransmutePanel locale={locale} premium={premium} />}
              {productionSub === 'foundry' && <FoundryPanel locale={locale} premium={premium} />}
              {productionSub === 'journals' && <JournalsPanel locale={locale} premium={premium} />}
            </>
          )}
          {tab === 'faction' && <FactionPanel locale={locale} premium={premium} />}
          {tab === 'islands' && <IslandGuide locale={locale} />}
          {tab === 'guides' && <GuidesPanel locale={locale} />}
        </div>
      </main>

      <footer className="mx-auto max-w-4xl px-4 pb-8 pt-4 text-center text-xs text-zinc-400 dark:text-zinc-600">
        {t(locale, 'footer')}
      </footer>
    </div>
  );
}
