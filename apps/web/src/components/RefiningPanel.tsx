import { useState } from 'react';
import { displayName, resourceReturnRateWithFocus, bestSellCity } from '@albion/core';
import { api, type CraftResponse } from '../api';
import { usePersistedState } from '../usePersistedState';
import { BEST_SELL_CITY, BEST_BUY_CITY } from '../bestSell';

import type { Locale } from '../i18n';
import { t } from '../i18n';
import { fmt } from '../format';

const CITIES = ['Thetford', 'Fort Sterling', 'Lymhurst', 'Bridgewatch', 'Martlock', 'Caerleon', 'Brecilien'] as const;
const FAMILIES = [
  { key: 'planks', label: 'refineFamilyPlanks', output: 'PLANKS', bonusCity: 'Fort Sterling' },
  { key: 'cloth', label: 'refineFamilyCloth', output: 'CLOTH', bonusCity: 'Lymhurst' },
  { key: 'stone', label: 'refineFamilyStone', output: 'STONEBLOCK', bonusCity: 'Bridgewatch' },
  { key: 'leather', label: 'refineFamilyLeather', output: 'LEATHER', bonusCity: 'Martlock' },
  { key: 'metalBars', label: 'refineFamilyMetalBars', output: 'METALBAR', bonusCity: 'Thetford' },
] as const;

export default function RefiningPanel({ locale, premium }: { locale: Locale; premium: boolean }) {
  const [familyKey, setFamilyKey] = usePersistedState<(typeof FAMILIES)[number]['key']>('refining.family', 'planks');
  const [tier, setTier] = usePersistedState('refining.tier', 4);
  const [enchant, setEnchant] = usePersistedState('refining.enchant', 0);
  const [refineCity, setRefineCity] = usePersistedState('refining.refineCity', 'Fort Sterling');
  const [buyCity, setBuyCity] = usePersistedState('refining.buyCity', 'Caerleon');
  const [sellCity, setSellCity] = usePersistedState('refining.sellCity', 'Black Market');
  const [buyMode, setBuyMode] = usePersistedState<'instant' | 'order'>('refining.buyMode', 'instant');
  const [useFocus, setUseFocus] = usePersistedState('refining.useFocus', false);
  const [quantity, setQuantity] = usePersistedState('refining.quantity', 1);
  const [stationFee, setStationFee] = usePersistedState('refining.stationFee', 0);
  const [data, setData] = useState<CraftResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [bestCity, setBestCity] = useState<string | null>(null);
  const [bestBuyCity, setBestBuyCity] = useState<string | null>(null);
  const [riskyCities, setRiskyCities] = usePersistedState('sell.riskyCities', false);
  // Bônus diário de cidade (rotação do jogo): soma pontos percentuais na RRR,
  // por cima do Focus — mesmo modelo dos painéis Craft e Encantamento.
  const [daily20, setDaily20] = usePersistedState('rrr.daily20', false);
  const [daily10, setDaily10] = usePersistedState('rrr.daily10', false);

  const family = FAMILIES.find((candidate) => candidate.key === familyKey) ?? FAMILIES[0];
  const item = `T${tier}_${family.output}${family.key === 'stone' || enchant === 0 ? '' : `_LEVEL${enchant}@${enchant}`}`;
  const baseRrr = refineCity === family.bonusCity ? 0.367 : 0.152;
  const rrr = (useFocus ? resourceReturnRateWithFocus(baseRrr) : baseRrr) + (daily20 ? 0.2 : 0) + (daily10 ? 0.1 : 0);
  const tax = premium ? 4 : 8;
  const fee = premium ? 1.5 : 2.5;
  const actions = data?.result?.amountPerCraft ? Math.ceil(quantity / data.result.amountPerCraft) : 0;
  const outputQuantity = actions * (data?.result?.amountPerCraft ?? 0);
  const totalCost = (data?.result?.totalCost ?? 0) * actions;
  const totalRevenue = (data?.result?.revenue ?? 0) * actions;
  const totalProfit = (data?.result?.profit ?? 0) * actions;

  async function calculate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError('');
    setBestCity(null);
    try {
      // "Melhor cidade": resolve a venda sobre preços de todas as cidades
      // antes do cálculo (a venda da refinaria é instantânea para buy orders).
      // Caerleon e Black Market ficam fora por padrão (risco), salvo opt-in.
      let sell = sellCity;
      if (sellCity === BEST_SELL_CITY) {
        const { prices } = await api.prices(item);
        const best = bestSellCity(prices, [item], 'instant', { includeRisky: riskyCities });
        if (!best) throw new Error(t(locale, riskyCities ? 'sellBestEmpty' : 'sellBestEmptyRisky').replace('{item}', displayName(item, locale)));
        sell = best.city;
        setBestCity(best.city);
      }
      const next = await api.refine({
        item, buyCity, sellCity: sell, refineCity, rrr, buyMode,
        salesTax: tax, setupFee: fee, stationFee,
        risky: buyCity === BEST_BUY_CITY ? riskyCities : undefined,
      });
      setData(next);
      setBestBuyCity(next.buyCity ?? null);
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
          <label><span className={labelClass}>{t(locale, 'refineMaterial')}</span>
            <select className={selectClass} value={familyKey} onChange={(event) => {
              const next = FAMILIES.find((candidate) => candidate.key === event.target.value) ?? FAMILIES[0];
              setFamilyKey(next.key); setRefineCity(next.bonusCity);
            }}>
              {FAMILIES.map((entry) => <option key={entry.key} value={entry.key}>{t(locale, entry.label)}</option>)}
            </select>
          </label>
          <label><span className={labelClass}>{t(locale, 'tier')}</span>
            <select className={selectClass} value={tier} onChange={(event) => setTier(Number(event.target.value))}>
              {[2, 3, 4, 5, 6, 7, 8].map((value) => <option key={value} value={value}>T{value}</option>)}
            </select>
          </label>
          {family.key !== 'stone' && <label><span className={labelClass}>{t(locale, 'enchantment')}</span>
            <select className={selectClass} value={enchant} onChange={(event) => setEnchant(Number(event.target.value))}>
              {[0, 1, 2, 3, 4].map((value) => <option key={value} value={value}>{value === 0 ? '.0' : `.${value}`}</option>)}
            </select>
          </label>}
          <label><span className={labelClass}>{t(locale, 'refineAt')}</span>
            <select className={selectClass} value={refineCity} onChange={(event) => setRefineCity(event.target.value)}>
              {CITIES.map((city) => <option key={city}>{city}</option>)}
            </select>
          </label>
          <label><span className={labelClass}>{t(locale, 'buyMaterialsIn')}</span>
            <select className={selectClass} value={buyCity} onChange={(event) => setBuyCity(event.target.value)}>
              {CITIES.map((city) => <option key={city}>{city}</option>)}
              <option value={BEST_BUY_CITY}>{t(locale, 'buyBestCity')}</option>
            </select>
            {buyCity === BEST_BUY_CITY && bestBuyCity && (
              <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">→ {bestBuyCity}</p>
            )}
            {buyCity === BEST_BUY_CITY && (
              <label className="mt-1 flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                <input type="checkbox" checked={riskyCities} onChange={(event) => setRiskyCities(event.target.checked)} className="accent-amber-500" />
                {t(locale, 'sellBestRisky')}
              </label>
            )}
          </label>
          <label><span className={labelClass}>{t(locale, 'sellItemAt')}</span>
            <select className={selectClass} value={sellCity} onChange={(event) => setSellCity(event.target.value)}>
              {[...CITIES, 'Black Market'].map((city) => <option key={city}>{city}</option>)}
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
          <label><span className={labelClass}>{t(locale, 'buyMode')}</span>
            <select className={selectClass} value={buyMode} onChange={(event) => setBuyMode(event.target.value as 'instant' | 'order')}>
              <option value="instant">{t(locale, 'instantBuy')}</option>
              <option value="order">{t(locale, 'buyOrders')}</option>
            </select>
          </label>
          <label><span className={labelClass}>{t(locale, 'refineQuantity')}</span>
            <input className={selectClass} type="number" min={1} max={100000} value={quantity} onChange={(event) => setQuantity(Math.max(1, Math.min(100000, Number(event.target.value) || 1)))} />
          </label>
          <label><span className={labelClass}>{t(locale, 'refineStationFee')}</span>
            <input className={selectClass} type="number" min={0} max={1000000000} value={stationFee} onChange={(event) => setStationFee(Math.max(0, Math.min(1_000_000_000, Number(event.target.value) || 0)))} />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-zinc-700 dark:text-zinc-300">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={useFocus} onChange={(event) => setUseFocus(event.target.checked)} className="accent-amber-500" />
              {t(locale, 'useFocus')} · {t(locale, 'returnRate')}: {(rrr * 100).toLocaleString(locale === 'pt' ? 'pt-BR' : 'en-US', { maximumFractionDigits: 1 })}%
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={daily20} onChange={(event) => setDaily20(event.target.checked)} className="accent-amber-500" />
              {t(locale, 'rrrDaily20')}
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={daily10} onChange={(event) => setDaily10(event.target.checked)} className="accent-amber-500" />
              {t(locale, 'rrrDaily10')}
            </label>
          </div>
          <button type="submit" disabled={loading} className="rounded-md bg-amber-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
            {loading ? t(locale, 'loading') : t(locale, 'calculate')}
          </button>
        </div>
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">{t(locale, 'refineStationFeeHelp')}</p>
      </form>

      {error && <p className="text-sm text-red-600">{t(locale, 'error')}: {error}</p>}
      {data?.result && (
        <>
          {!data.result.ok && <p className="text-sm text-amber-700 dark:text-amber-400">{t(locale, 'craftNoEstimate')} {data.result.missingCities.join(', ')}</p>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card title={t(locale, 'refineTotalCost')} value={fmt(totalCost)} sub={`${actions} ${t(locale, 'refineActions')} · ${outputQuantity} ${t(locale, 'refineOutputUnits')}`} />
            <Card title={t(locale, 'revenue')} value={fmt(totalRevenue)} />
            <Card title={t(locale, 'profit')} value={fmt(totalProfit)} tone={totalProfit >= 0 ? 'good' : 'bad'} />
            <Card title={t(locale, 'refineProduct')} value={displayName(item, locale)} sub={`T${tier}${enchant && family.key !== 'stone' ? `.${enchant}` : ''}`} />
          </div>
          <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full min-w-[560px] text-sm">
              <thead><tr className="border-b border-zinc-200 bg-zinc-50 text-left text-xs uppercase text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60">
                <th className="px-4 py-2.5">{t(locale, 'material')}</th><th className="px-4 py-2.5 text-right">{t(locale, 'qty')}</th><th className="px-4 py-2.5 text-right">{t(locale, 'unit')}</th><th className="px-4 py-2.5 text-right">{t(locale, 'cost')}</th>
              </tr></thead>
              <tbody>{data.result.materials.map((material) => (
                <tr key={material.id} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                  <td className="px-4 py-2.5">{displayName(material.id, locale)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{material.effectiveCount * actions}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{fmt(material.unitPrice)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{fmt(material.cost * actions)}</td>
                </tr>
              ))}
              {stationFee > 0 && <tr className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60"><td className="px-4 py-2.5">{t(locale, 'refineStationFee')}</td><td className="px-4 py-2.5 text-right">{actions}</td><td className="px-4 py-2.5 text-right">{fmt(stationFee)}</td><td className="px-4 py-2.5 text-right">{fmt(stationFee * actions)}</td></tr>}
            </tbody></table>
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
