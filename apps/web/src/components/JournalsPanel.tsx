import { useState } from 'react';
import {
  JOURNAL_TYPES, journalPriceIds, calcJournal, getJournalData, journalItemId, journalFullId,
  bestSellCity,
  displayName, type JournalCalcResult, type JournalCategory,
} from '@albion/core';
import { api } from '../api';
import { BEST_SELL_CITY } from '../bestSell';
import { usePersistedState } from '../usePersistedState';
import type { Locale } from '../i18n';
import { t } from '../i18n';
import { fmt } from './PriceTable';

const CITIES = ['Thetford', 'Fort Sterling', 'Lymhurst', 'Bridgewatch', 'Martlock', 'Caerleon', 'Brecilien'] as const;
const SELL_CITIES = [...CITIES, 'Black Market'] as const;
const CATEGORY_ORDER: JournalCategory[] = ['gathering', 'fishing', 'crafting', 'mercenary', 'trophy'];
const CATEGORY_LABEL: Record<JournalCategory, 'journalGroupGathering' | 'journalGroupFishing' | 'journalGroupCrafting' | 'journalGroupMercenary' | 'journalGroupTrophy'> = {
  gathering: 'journalGroupGathering',
  fishing: 'journalGroupFishing',
  crafting: 'journalGroupCrafting',
  mercenary: 'journalGroupMercenary',
  trophy: 'journalGroupTrophy',
};

export default function JournalsPanel({ locale, premium }: { locale: Locale; premium: boolean }) {
  const [typeKey, setTypeKey] = usePersistedState('journals.type', 'wood');
  const [tier, setTier] = usePersistedState('journals.tier', 4);
  const [yieldPct, setYieldPct] = usePersistedState('journals.yield', 100);
  const [buyCity, setBuyCity] = usePersistedState('journals.buyCity', 'Caerleon');
  const [sellCity, setSellCity] = usePersistedState('journals.sellCity', 'Caerleon');
  const [buyMode, setBuyMode] = usePersistedState<'instant' | 'order'>('journals.buyMode', 'instant');
  const [sellMode, setSellMode] = usePersistedState<'instant' | 'order'>('journals.sellMode', 'order');
  const [data, setData] = useState<JournalCalcResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [bestCity, setBestCity] = useState<string | null>(null);
  const [riskyCities, setRiskyCities] = usePersistedState('sell.riskyCities', false);

  const type = JOURNAL_TYPES.find((candidate) => candidate.key === typeKey) ?? JOURNAL_TYPES[0];
  const isMercenary = type.category === 'mercenary';
  const npcCost = getJournalData(journalItemId(type, tier))?.npcCost ?? 0;

  async function calculate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const { prices } = await api.prices(journalPriceIds(type, tier).join(','));
      setBestCity(null);
      let sell = sellCity;
      if (sellCity === BEST_SELL_CITY) {
        const fullId = journalFullId(type, tier);
        const best = bestSellCity(prices, [fullId], sellMode, { includeRisky: riskyCities });
        if (!best) throw new Error(t(locale, riskyCities ? 'sellBestEmpty' : 'sellBestEmptyRisky').replace('{item}', displayName(fullId, locale)));
        sell = best.city;
        setBestCity(best.city);
      }
      setData(calcJournal({
        typeKey, tier, yieldPct, buyCity, sellCity: sell, buyMode, sellMode,
        salesTaxPct: premium ? 4 : 8, setupFeePct: premium ? 1.5 : 2.5, prices,
      }));
    } catch (cause) {
      setData(null);
      setError(String((cause as Error)?.message ?? cause));
    } finally {
      setLoading(false);
    }
  }

  const selectClass = 'h-10 w-full min-w-0 rounded-md border border-zinc-300 bg-white px-2.5 text-sm dark:border-zinc-700 dark:bg-zinc-900';
  const labelClass = 'mb-1 block text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400';

  return (
    <div className="space-y-4">
      <form onSubmit={calculate} className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <label><span className={labelClass}>{t(locale, 'journalType')}</span>
            <select className={selectClass} value={typeKey} onChange={(event) => setTypeKey(event.target.value)}>
              {CATEGORY_ORDER.map((category) => (
                <optgroup key={category} label={t(locale, CATEGORY_LABEL[category])}>
                  {JOURNAL_TYPES.filter((candidate) => candidate.category === category).map((candidate) => (
                    <option key={candidate.key} value={candidate.key}>
                      {locale === 'pt' ? candidate.laborerPt : candidate.laborerEn}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label><span className={labelClass}>{t(locale, 'tier')}</span>
            <select className={selectClass} value={tier} onChange={(event) => setTier(Number(event.target.value))}>
              {[2, 3, 4, 5, 6, 7, 8].map((value) => <option key={value} value={value}>T{value}</option>)}
            </select>
          </label>
          <label><span className={labelClass}>{t(locale, 'journalYield')}</span>
            <input className={selectClass} type="number" min={50} max={150} step={5} value={yieldPct}
              onChange={(event) => setYieldPct(Math.max(50, Math.min(150, Number(event.target.value) || 100)))} />
          </label>
          <label><span className={labelClass}>{t(locale, 'journalBuyIn')}</span>
            <select className={selectClass} value={buyCity} onChange={(event) => setBuyCity(event.target.value)}>
              {CITIES.map((city) => <option key={city}>{city}</option>)}
            </select>
          </label>
          <label><span className={labelClass}>{t(locale, 'buyMode')}</span>
            <select className={selectClass} value={buyMode} onChange={(event) => setBuyMode(event.target.value as 'instant' | 'order')}>
              <option value="instant">{t(locale, 'instantBuy')}</option>
              <option value="order">{t(locale, 'buyOrders')}</option>
            </select>
          </label>
          {!isMercenary && (
            <>
              <label><span className={labelClass}>{t(locale, 'journalSellIn')}</span>
                <select className={selectClass} value={sellCity} onChange={(event) => setSellCity(event.target.value)}>
                  {SELL_CITIES.map((city) => <option key={city}>{city}</option>)}
                  <option value={BEST_SELL_CITY}>{t(locale, 'sellBestCity')}</option>
                </select>
                {sellCity === BEST_SELL_CITY && bestCity && (
                  <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">→ {bestCity}</p>
                )}
                {sellCity === BEST_SELL_CITY && (
                  <label className="mt-1 flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                    <input type="checkbox" checked={riskyCities} onChange={(event) => setRiskyCities(event.target.checked)} className="accent-amber-500" />
                    {t(locale, 'sellBestRisky')}
                  </label>
                )}
              </label>
              <label><span className={labelClass}>{t(locale, 'journalSellMode')}</span>
                <select className={selectClass} value={sellMode} onChange={(event) => setSellMode(event.target.value as 'instant' | 'order')}>
                  <option value="instant">{t(locale, 'journalSellInstant')}</option>
                  <option value="order">{t(locale, 'journalSellOrder')}</option>
                </select>
              </label>
            </>
          )}
        </div>
        <div className="mt-3 flex justify-end">
          <button type="submit" disabled={loading} className="rounded-md bg-amber-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
            {loading ? t(locale, 'loading') : t(locale, 'calculate')}
          </button>
        </div>
      </form>

      {error && <p className="text-sm text-red-600">{t(locale, 'error')}: {error}</p>}
      {data && (
        <>
          {data.reason === 'missing-price' && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              {t(locale, 'marketMissingWhere')}: {data.returns
                .filter((row) => row.missingPrice)
                .map((row) => `${displayName(row.id, locale)} — ${sellCity === BEST_SELL_CITY ? (bestCity ?? sellCity) : sellCity} (${t(locale, 'marketSideSell')})`)
                .join(' · ')}
            </p>
          )}

          {/* Diário cheio tem dois destinos: processar no trabalhador ou vender no mercado. */}
          <div className="grid gap-3 sm:grid-cols-2">
            <Card
              title={t(locale, 'journalRunJob')}
              value={fmt(data.profit)}
              tone={data.sellFullNet > 0 && data.sellFullNet > data.profit ? undefined : data.profit >= 0 ? 'good' : 'bad'}
              sub={`${t(locale, 'journalProfit')} — ${t(locale, 'journalNet')}: ${fmt(data.netValue)}`}
              sub2={`${t(locale, 'journalFirstCycle')}: ${fmt(data.firstCycleProfit)}`}
            />
            <Card
              title={t(locale, 'journalSellFullStrategy')}
              value={data.sellFullNet > 0 ? fmt(data.sellFullNet) : '—'}
              tone={data.sellFullNet > 0 && data.sellFullNet > data.profit ? 'good' : undefined}
              sub={data.sellFullNet > 0
                ? `${t(locale, 'journalFullMarket')}: ${fmt(data.fullJournalPrice)} · ${t(locale, 'journalNet')}`
                : t(locale, 'journalNoMarketPrice')}
            />
          </div>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">{t(locale, 'journalStrategyHelp')}</p>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card
              title={`${t(locale, 'journalMarketCost')} (${buyCity})`}
              value={data.journalCostSource === 'market' ? fmt(data.journalCost) : '—'}
              sub={data.journalCostSource === 'market'
                ? t(locale, 'journalEmptyJournal')
                : data.journalCostUnavailable === 'no-side-price'
                  ? t(locale, 'journalNoSidePrice')
                  : t(locale, 'journalNoMarketData')}
            />
            <Card
              title={t(locale, 'journalNpcCost')}
              value={fmt(npcCost)}
              sub={t(locale, 'journalNpcIslandShort')}
            />
            <Card title={t(locale, 'journalFillFame')} value={fmt(data.fillFame)} />
            {isMercenary ? (
              <Card
                title={t(locale, 'journalSilverReturn')}
                value={fmt(data.silverReturn ?? 0)}
                sub={`100%: ${fmt((getJournalData(journalItemId(type, tier))?.loot[0]?.silver ?? 0) * (yieldPct / 100))}`}
              />
            ) : (
              <Card title={t(locale, 'journalGross')} value={fmt(data.grossValue)} sub={t(locale, 'journalGrossAvg')} />
            )}
          </div>

          <p className="text-xs text-zinc-500 dark:text-zinc-400">{t(locale, 'journalNpcIslandNote')}</p>

          {isMercenary && <p className="text-sm text-zinc-500 dark:text-zinc-400">{t(locale, 'journalMercenaryNote')}</p>}
          {!isMercenary && <p className="text-sm text-zinc-500 dark:text-zinc-400">{t(locale, 'journalReusableNote')}</p>}

          {!isMercenary && data.returns.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="w-full min-w-[480px] text-sm">
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50 text-left text-xs uppercase text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60">
                    <th className="px-4 py-2.5">{t(locale, 'material')}</th>
                    <th className="px-4 py-2.5 text-right">{t(locale, 'qty')}</th>
                    <th className="px-4 py-2.5 text-right">{t(locale, 'journalUnitPrice')}</th>
                    <th className="px-4 py-2.5 text-right">{t(locale, 'cost')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.returns.map((row) => (
                    <tr key={row.id} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                      <td className="px-4 py-2.5">{displayName(row.id, locale)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{row.count.toLocaleString(locale === 'pt' ? 'pt-BR' : 'en-US', { maximumFractionDigits: 2 })}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{row.missingPrice ? '—' : fmt(row.unitPrice)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{row.missingPrice ? '—' : fmt(row.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {t(locale, 'journalReturnsHelp')} {t(locale, 'journalWikiNote')}
          </p>
        </>
      )}
    </div>
  );
}

function Card({ title, value, sub, sub2, tone }: { title: string; value: string; sub?: string; sub2?: string; tone?: 'good' | 'bad' }) {
  return <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
    <p className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{title}</p>
    <p className={`mt-1 text-lg font-bold tabular-nums ${tone === 'good' ? 'text-emerald-600 dark:text-emerald-400' : tone === 'bad' ? 'text-red-600 dark:text-red-400' : 'text-zinc-900 dark:text-zinc-100'}`}>{value}</p>
    {sub && <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{sub}</p>}
    {sub2 && <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{sub2}</p>}
  </div>;
}
