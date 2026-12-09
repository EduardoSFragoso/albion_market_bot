import { useState } from 'react';
import {
  planTransmute, calcTransmute, bestSellCity,
  displayName, type TransmuteResource, type TransmuteCalcResult,
} from '@albion/core';
import { api } from '../api';
import { BEST_SELL_CITY } from '../bestSell';
import { usePersistedState } from '../usePersistedState';
import type { Locale } from '../i18n';
import { t } from '../i18n';
import { fmt } from '../format';

const CITIES = ['Thetford', 'Fort Sterling', 'Lymhurst', 'Bridgewatch', 'Martlock', 'Caerleon', 'Brecilien'] as const;
const SELL_CITIES = [...CITIES, 'Black Market'] as const;
const RESOURCES: { key: TransmuteResource; label: 'transmuteFiber' | 'transmuteWood' | 'transmuteHide' | 'transmuteOre' | 'transmuteStone' }[] = [
  { key: 'fiber', label: 'transmuteFiber' },
  { key: 'wood', label: 'transmuteWood' },
  { key: 'hide', label: 'transmuteHide' },
  { key: 'ore', label: 'transmuteOre' },
  { key: 'stone', label: 'transmuteStone' },
];
const ENCHANTS = [0, 1, 2, 3, 4] as const;

export default function TransmutePanel({ locale, premium }: { locale: Locale; premium: boolean }) {
  const [resource, setResource] = usePersistedState<TransmuteResource>('transmute.resource', 'ore');
  const [fromTier, setFromTier] = usePersistedState('transmute.fromTier', 5);
  const [fromEnchant, setFromEnchant] = usePersistedState('transmute.fromEnchant', 0);
  const [toTier, setToTier] = usePersistedState('transmute.toTier', 6);
  const [toEnchant, setToEnchant] = usePersistedState('transmute.toEnchant', 0);
  const [quantity, setQuantity] = usePersistedState('transmute.quantity', 100);
  const [stationFee, setStationFee] = usePersistedState('transmute.stationFeeNutrition', 0);
  const [buyCity, setBuyCity] = usePersistedState('transmute.buyCity', 'Caerleon');
  const [sellCity, setSellCity] = usePersistedState('transmute.sellCity', 'Bridgewatch');
  const [buyMode, setBuyMode] = usePersistedState<'instant' | 'order'>('transmute.buyMode', 'instant');
  const [sellMode, setSellMode] = usePersistedState<'instant' | 'order'>('transmute.sellMode', 'order');
  const [data, setData] = useState<TransmuteCalcResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [bestCity, setBestCity] = useState<string | null>(null);
  const [riskyCities, setRiskyCities] = usePersistedState('sell.riskyCities', false);

  const isStone = resource === 'stone';
  const maxEnch = isStone ? 3 : 4;
  const fromEnch = Math.min(fromEnchant, maxEnch);
  const toEnch = Math.min(toEnchant, maxEnch);

  async function calculate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError('');
    setData(null);
    try {
      const plan = planTransmute(resource, fromTier, fromEnch, toTier, toEnch);
      const { prices } = await api.prices([plan.sourceId, plan.targetId].join(','));
      setBestCity(null);
      let sell = sellCity;
      if (sellCity === BEST_SELL_CITY) {
        const best = bestSellCity(prices, [plan.targetId], sellMode, { includeRisky: riskyCities });
        if (!best) throw new Error(t(locale, riskyCities ? 'sellBestEmpty' : 'sellBestEmptyRisky').replace('{item}', displayName(plan.targetId, locale)));
        sell = best.city;
        setBestCity(best.city);
      }
      setData(calcTransmute({
        plan, quantity, buyCity, sellCity: sell, buyMode, sellMode,
        salesTaxPct: premium ? 4 : 8, setupFeePct: premium ? 1.5 : 2.5, stationFeePer100Nutrition: stationFee, prices,
      }));
    } catch (cause) {
      setError(String((cause as Error)?.message ?? cause));
    } finally {
      setLoading(false);
    }
  }

  const selectClass = 'h-10 w-full min-w-0 rounded-md border border-zinc-300 bg-white px-2.5 text-sm dark:border-zinc-700 dark:bg-zinc-900';
  const labelClass = 'mb-1 block text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400';
  const enchOptions = ENCHANTS.filter((value) => value <= maxEnch);

  return (
    <div className="space-y-4">
      <form onSubmit={calculate} className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <label><span className={labelClass}>{t(locale, 'transmuteResource')}</span>
            <select className={selectClass} value={resource} onChange={(event) => setResource(event.target.value as TransmuteResource)}>
              {RESOURCES.map((entry) => <option key={entry.key} value={entry.key}>{t(locale, entry.label)}</option>)}
            </select>
          </label>
          <label><span className={labelClass}>{t(locale, 'transmuteOrigin')}</span>
            <div className="flex gap-2">
              <select className={selectClass} value={fromTier} onChange={(event) => setFromTier(Number(event.target.value))} aria-label={t(locale, 'tier')}>
                {[4, 5, 6, 7, 8].map((value) => <option key={value} value={value}>T{value}</option>)}
              </select>
              {!isStone && (
                <select className={selectClass} value={fromEnch} onChange={(event) => setFromEnchant(Number(event.target.value))} aria-label={t(locale, 'enchantment')}>
                  {enchOptions.map((value) => <option key={value} value={value}>{value === 0 ? '.0' : `.${value}`}</option>)}
                </select>
              )}
            </div>
          </label>
          <label><span className={labelClass}>{t(locale, 'transmuteTarget')}</span>
            <div className="flex gap-2">
              <select className={selectClass} value={toTier} onChange={(event) => setToTier(Number(event.target.value))} aria-label={t(locale, 'tier')}>
                {[4, 5, 6, 7, 8].map((value) => <option key={value} value={value}>T{value}</option>)}
              </select>
              {!isStone && (
                <select className={selectClass} value={toEnch} onChange={(event) => setToEnchant(Number(event.target.value))} aria-label={t(locale, 'enchantment')}>
                  {enchOptions.map((value) => <option key={value} value={value}>{value === 0 ? '.0' : `.${value}`}</option>)}
                </select>
              )}
            </div>
          </label>
          <label><span className={labelClass}>{t(locale, 'transmuteQuantity')}</span>
            <input className={selectClass} type="number" min={1} max={100000} value={quantity}
              onChange={(event) => setQuantity(Math.max(1, Math.min(100000, Number(event.target.value) || 1)))} />
          </label>
          <label><span className={labelClass}>{t(locale, 'transmuteStationFee')}</span>
            <input className={selectClass} type="number" min={0} max={1000000} step={10} value={stationFee}
              onChange={(event) => setStationFee(Math.max(0, Math.min(1_000_000, Number(event.target.value) || 0)))} />
          </label>
          <label><span className={labelClass}>{t(locale, 'transmuteBuyIn')}</span>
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
          <label><span className={labelClass}>{t(locale, 'transmuteSellIn')}</span>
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
          <label><span className={labelClass}>{t(locale, 'transmuteSellMode')}</span>
            <select className={selectClass} value={sellMode} onChange={(event) => setSellMode(event.target.value as 'instant' | 'order')}>
              <option value="instant">{t(locale, 'journalSellInstant')}</option>
              <option value="order">{t(locale, 'journalSellOrder')}</option>
            </select>
          </label>
        </div>
        <div className="mt-3 flex justify-end">
          <button type="submit" disabled={loading} className="rounded-md bg-amber-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
            {loading ? t(locale, 'loading') : t(locale, 'calculate')}
          </button>
        </div>
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">{t(locale, 'transmuteNote')}</p>
      </form>

      {error && <p className="text-sm text-red-600">{t(locale, 'error')}: {t(locale, 'transmuteNoPath')}</p>}

      {data && (
        <>
          {data.reason === 'missing-price' && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              {t(locale, 'marketMissingWhere')}: {[
                ...(data.sourceMissing ? [`${displayName(data.sourceId, locale)} — ${buyCity} (${t(locale, 'marketSideBuy')})`] : []),
                ...(data.targetMissing ? [`${displayName(data.targetId, locale)} — ${sellCity === BEST_SELL_CITY ? (bestCity ?? sellCity) : sellCity} (${t(locale, 'marketSideSell')})`] : []),
              ].join(' · ')}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card
              title={t(locale, 'transmuteUnitCost')}
              value={fmt(data.unitCost)}
              sub={`${displayName(data.sourceId, locale)} ${data.sourceMissing ? `(${t(locale, 'marketNoBuyPrice')} ${buyCity})` : fmt(data.sourceUnitPrice)} + ${t(locale, 'transmuteFee')} ${fmt(data.totalFeeWithStation)}${stationFee > 0 ? ` (${t(locale, 'transmuteFeeBase')} ${fmt(data.totalFee)})` : ''}`}
            />
            <Card title={t(locale, 'transmuteTotalCost')} value={fmt(data.totalCost)} sub={`${data.quantity} × ${displayName(data.targetId, locale)}`} />
            <Card
              title={t(locale, 'transmuteNet')}
              value={fmt(data.totalRevenue)}
              sub={data.targetMissing ? t(locale, 'marketNoSellPrice') : `${t(locale, 'unit')}: ${fmt(data.targetUnitPrice)}`}
            />
            {/* Sem preço completo o lucro não existe: mostrar — em vez de custo negado. */}
            <Card
              title={t(locale, 'profit')}
              value={data.ok ? fmt(data.profit) : '—'}
              tone={data.ok ? (data.profit >= 0 ? 'good' : 'bad') : undefined}
              sub={data.ok
                ? `${t(locale, 'profitTotal')} — ${t(locale, 'unit')}: ${fmt(data.profit / data.quantity)}`
                : t(locale, 'profitUnavailable')}
            />
            {!data.directBuyMissing && (
              <Card
                title={t(locale, 'transmuteBuyDirect')}
                value={fmt(data.directBuyTotal)}
                tone={data.directBuyTotal < data.totalCost ? 'good' : undefined}
                sub={t(locale, 'transmuteBuyDirectHelp')}
              />
            )}
          </div>

          <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 text-left text-xs uppercase text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60">
                  <th className="px-4 py-2.5">{t(locale, 'transmuteStep')}</th>
                  <th className="px-4 py-2.5">{t(locale, 'transmuteStepType')}</th>
                  <th className="px-4 py-2.5 text-right">{t(locale, 'transmuteFee')}</th>
                </tr>
              </thead>
              <tbody>
                {data.steps.map((step, index) => (
                  <tr key={index} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                    <td className="px-4 py-2.5">
                      {displayName(step.itemId, locale)} → {displayName(step.targetItemId, locale)}
                      <span className="ml-1 text-xs text-zinc-400">({step.itemId} → {step.targetItemId})</span>
                    </td>
                    <td className="px-4 py-2.5">{step.kind === 'tier' ? t(locale, 'transmuteStepTier') : t(locale, 'transmuteStepEnchant')}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{fmt(step.fee)}</td>
                  </tr>
                ))}
                <tr className="bg-zinc-50 font-semibold dark:bg-zinc-900/60">
                  <td className="px-4 py-2.5" colSpan={2}>{t(locale, 'transmuteFee')}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{fmt(data.totalFee)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function Card({ title, value, sub, tone }: { title: string; value: string; sub?: string; tone?: 'good' | 'bad' }) {
  return <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
    <p className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{title}</p>
    <p className={`mt-1 text-lg font-bold tabular-nums ${tone === 'good' ? 'text-emerald-600 dark:text-emerald-400' : tone === 'bad' ? 'text-red-600 dark:text-red-400' : 'text-zinc-900 dark:text-zinc-100'}`}>{value}</p>
    {sub && <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{sub}</p>}
  </div>;
}
