import { useEffect, useRef, useState } from 'react';
import { iconUrl, displayItemName } from '@albion/core/presentation';
import { craftingFamePerItem, fameNeededToTargetMastery, craftsForMasteryTarget, craftActionsForQuantity, getRecipe, resourceReturnRateWithFocus, minCraftMasteryLevel, bestSellCity } from '@albion/core';
import type { ItemIndexEntry, RecipeTreeIngredient, MarketPrice } from '@albion/core';
import { api, type CraftResponse } from '../api';
import { BEST_SELL_CITY, BEST_BUY_CITY } from '../bestSell';
import { usePersistedState } from '../usePersistedState';
import type { Locale } from '../i18n';
import { t } from '../i18n';
import { fmt } from '../format';

export const CITIES = ['Thetford', 'Fort Sterling', 'Lymhurst', 'Bridgewatch', 'Martlock', 'Caerleon', 'Brecilien', 'Black Market'];

// Chances da rolagem base de qualidade no craft (uma rolagem por item).
// Fonte: Albion Free Market, "How Crafting Quality Chances Work in Albion
// Online" (atualizado 2026-09) — Focus/especialização dão rolagens EXTRAS
// (a melhor rolagem vale); os números abaixo são por rolagem única.
const QUALITY_CHANCES = [68.9, 25, 5, 1, 0.1];
const QUALITY_LABELS: Parameters<typeof t>[1][] = ['qNormal', 'qGood', 'qOutstanding', 'qExcellent', 'qMasterpiece'];

interface Props {
  item: ItemIndexEntry;
  locale: Locale;
  premium: boolean;
}

export default function CraftPanel({ item, locale, premium }: Props) {
  const [buyCity, setBuyCity] = usePersistedState('craft.buyCity', 'Caerleon');
  const [sellCity, setSellCity] = usePersistedState('craft.sellCity', 'Black Market');
  const [rrrMode, setRrrMode] = usePersistedState<'base' | 'bonus' | 'caerleon' | 'custom'>('craft.rrrMode', 'base');
  const [rrr, setRrr] = usePersistedState('craft.rrr', 0.152);
  const [useFocus, setUseFocus] = usePersistedState('craft.useFocus', false);
  const [buyMode, setBuyMode] = usePersistedState<'instant' | 'order'>('craft.buyMode', 'instant');
  const [sellMode, setSellMode] = usePersistedState<'instant' | 'order'>('craft.sellMode', 'instant');
  const [plannedQuantity, setPlannedQuantity] = usePersistedState('craft.quantity', 1);
  const [masteryLevel, setMasteryLevel] = usePersistedState('craft.masteryLevel', 0);
  const [masteryProgress, setMasteryProgress] = usePersistedState('craft.masteryProgress', 0);
  const [targetMastery, setTargetMastery] = usePersistedState('craft.targetMastery', 1);
  // Bônus diário de cidade (rotação do jogo): soma pontos percentuais na RRR
  // efetiva, por cima do Focus — os painéis Refinaria e Encantamento usam o
  // mesmo modelo e as chaves são compartilhadas entre eles.
  const [daily20, setDaily20] = usePersistedState('rrr.daily20', false);
  const [daily10, setDaily10] = usePersistedState('rrr.daily10', false);
  const tax = premium ? 4 : 8;
  const fee = premium ? 1.5 : 2.5;
  const dailyBonusRrr = (daily20 ? 0.2 : 0) + (daily10 ? 0.1 : 0);
  const effectiveRrr = (useFocus ? resourceReturnRateWithFocus(rrr) : rrr) + dailyBonusRrr;
  const formatRrr = (value: number) => `${new Intl.NumberFormat(locale === 'pt' ? 'pt-BR' : 'en-US', { maximumFractionDigits: 1 }).format(value * 100)}%`;
  const rrrOption = (key: Parameters<typeof t>[1], value: number) => {
    const label = t(locale, key).replace(/\s*\([^()]*\)\s*$/, '');
    return `${label} (${formatRrr(useFocus ? resourceReturnRateWithFocus(value) : value)})`;
  };
  const [data, setData] = useState<CraftResponse | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [error, setError] = useState('');
  const [bestCity, setBestCity] = useState<string | null>(null);
  const [bestBuyCity, setBestBuyCity] = useState<string | null>(null);
  const [riskyCities, setRiskyCities] = usePersistedState('sell.riskyCities', false);
  const [qualityPrices, setQualityPrices] = useState<MarketPrice[] | null>(null);

  useEffect(() => {
    let alive = true;
    setState('loading');
    // "Melhor cidade": resolve a venda sobre preços de todas as cidades antes
    // do cálculo, no modo de venda escolhido. Busca as 5 qualidades — o item
    // pode ter preço vivo só em qualidade maior. Caerleon e Black Market
    // ficam fora por padrão (risco), salvo opt-in.
    const run = async () => {
      let sell = sellCity;
      if (sellCity === BEST_SELL_CITY) {
        const { prices } = await api.prices(item.id, '1,2,3,4,5');
        const best = bestSellCity(prices, [item.id], sellMode, { includeRisky: riskyCities });
        if (!alive) return;
        if (!best) throw new Error(t(locale, riskyCities ? 'sellBestEmpty' : 'sellBestEmptyRisky').replace('{item}', displayItemName(item, locale)));
        sell = best.city;
        setBestCity(best.city);
      } else {
        setBestCity(null);
      }
      // A compra 'best' o próprio /api/craft elege (menor custo total de
      // materiais, mesmo check de risco) e devolve a cidade resolvida.
      const d = await api.craft({ item: item.id, buyCity, sellCity: sell, rrr: effectiveRrr, buyMode, sellMode, salesTax: tax, setupFee: fee, risky: buyCity === BEST_BUY_CITY ? riskyCities : undefined });
      if (alive) { setData(d); setBestBuyCity(d.buyCity ?? null); setState('ok'); }
    };
    run().catch((e) => { if (alive) { setError(String(e.message ?? e)); setState('error'); } });
    return () => { alive = false; };
  }, [item.id, item, locale, buyCity, sellCity, effectiveRrr, buyMode, sellMode, tax, fee, riskyCities]);

  // Preços de venda do output em todas as qualidades (tabela lucro por qualidade).
  useEffect(() => {
    let alive = true;
    setQualityPrices(null);
    api.prices(item.id, '1,2,3,4,5')
      .then((d) => { if (alive) setQualityPrices(d.prices); })
      .catch(() => { if (alive) setQualityPrices(null); });
    return () => { alive = false; };
  }, [item.id]);

  // Seleção de item ajusta o mastery atual para o mínimo do destiny board do
  // tier (1→T4, 10→T5, 30→T6, 60→T7, 100→T8). Só em TROCA de item: a
  // montagem não sobrescreve o valor persistido do usuário.
  const lastItemId = useRef<string | null>(item.id);
  useEffect(() => {
    if (item.id === lastItemId.current) return;
    lastItemId.current = item.id;
    const min = minCraftMasteryLevel(item.tier);
    if (min === null) return;
    setMasteryLevel(min);
    setTargetMastery((target) => Math.max(target, min));
  }, [item.id, item.tier, setMasteryLevel, setTargetMastery]);

  const sel = 'h-10 rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm text-zinc-800 outline-none focus:border-amber-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200';
  const label = 'mb-1 flex h-9 items-end text-xs leading-4 font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400';

  if (!item.craftable) {
    return <p className="py-8 text-center text-sm text-zinc-500 dark:text-zinc-400">{t(locale, 'noRecipe')}</p>;
  }

  const r = data?.result;
  const profitable = (r?.profit ?? 0) > 0;
  const baseFame = craftingFamePerItem(item.id);
  const famePerItem = baseFame === null ? null : baseFame * (premium ? 1.5 : 1);
  const famePerCraftAction = famePerItem === null ? null : famePerItem * (data?.recipe?.amount ?? getRecipe(item.id)?.amount ?? 1);
  const plannedActions = craftActionsForQuantity(plannedQuantity, data?.recipe?.amount ?? getRecipe(item.id)?.amount ?? 1);
  const plannedMaterialsCost = r?.ok ? r.totalCost * plannedActions : null;
  const plannedFame = famePerCraftAction === null ? null : famePerCraftAction * plannedActions;
  const fameNeeded = fameNeededToTargetMastery(item.cat, masteryLevel, targetMastery, masteryProgress);
  const craftsNeeded = famePerCraftAction === null ? null : craftsForMasteryTarget(
    item.cat, masteryLevel, targetMastery, masteryProgress, famePerCraftAction,
  );

  // Cidade de compra efetiva (quando 'best', a que a API elegeu)
  const resolvedBuyCity = buyCity === BEST_BUY_CITY ? (bestBuyCity ?? buyCity) : buyCity;

  return (
    <div className="space-y-4">
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <div>
          <label className={label}>{t(locale, 'buyMaterialsIn')}</label>
          <select value={buyCity} onChange={(e) => setBuyCity(e.target.value)} className={`${sel} w-full min-w-0`}>
            {CITIES.filter((c) => c !== 'Black Market').map((c) => <option key={c}>{c}</option>)}
            <option value={BEST_BUY_CITY}>{t(locale, 'buyBestCity')}</option>
          </select>
          {buyCity === BEST_BUY_CITY && bestBuyCity && (
            <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">→ {bestBuyCity}</p>
          )}
          {buyCity === BEST_BUY_CITY && (
            <label className="mt-1 flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
              <input type="checkbox" checked={riskyCities} onChange={(e) => setRiskyCities(e.target.checked)} className="accent-amber-500" />
              {t(locale, 'sellBestRisky')}
            </label>
          )}
        </div>
        <div>
          <label className={label}>{t(locale, 'sellItemAt')}</label>
          <select value={sellCity} onChange={(e) => setSellCity(e.target.value)} className={`${sel} w-full min-w-0`}>
            {CITIES.map((c) => <option key={c}>{c}</option>)}
            <option value={BEST_SELL_CITY}>{t(locale, 'sellBestCity')}</option>
          </select>
          {sellCity === BEST_SELL_CITY && bestCity && (
            <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">→ {bestCity}</p>
          )}
          {sellCity === BEST_SELL_CITY && (
            <label className="mt-1 flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
              <input type="checkbox" checked={riskyCities} onChange={(e) => setRiskyCities(e.target.checked)} className="accent-amber-500" />
              {t(locale, 'sellBestRisky')}
            </label>
          )}
        </div>
        <div>
          <label className={label}>{t(locale, 'returnRate')}</label>
          <select
            value={rrrMode}
            onChange={(e) => {
              const v = e.target.value as any;
              setRrrMode(v);
              if (v === 'base') setRrr(0.152);
              if (v === 'bonus') setRrr(0.248);
              if (v === 'caerleon') setRrr(0.435);
            }}
            className={`${sel} w-full min-w-0`}
          >
            <option value="base">{rrrOption('rrrBase', 0.152)}</option>
            <option value="bonus">{rrrOption('rrrBonus', 0.248)}</option>
            <option value="caerleon">{rrrOption('rrrCaerleon', 0.435)}</option>
            <option value="custom">{rrrOption('custom', rrr)}</option>
          </select>
        </div>
        <div className="min-w-0">
          <label className={label}>{t(locale, 'buyMode')}</label>
          <select value={buyMode} onChange={(e) => setBuyMode(e.target.value as any)} className={`${sel} w-full min-w-0`}>
            <option value="instant">{t(locale, 'instantBuy')}</option>
            <option value="order">{t(locale, 'buyOrders')}</option>
          </select>
        </div>
        <div className="min-w-0">
          <label className={label}>{t(locale, 'sellMode')}</label>
          <select value={sellMode} onChange={(e) => setSellMode(e.target.value as any)} className={`${sel} w-full min-w-0`}>
            <option value="instant">{t(locale, 'journalSellInstant')}</option>
            <option value="order">{t(locale, 'journalSellOrder')}</option>
          </select>
        </div>
        <div className="min-w-0">
          <label className={label}>{t(locale, 'salesTax')}</label>
          <div className={`${sel} flex w-full min-w-0 items-center overflow-hidden whitespace-nowrap text-ellipsis text-zinc-500`}>
            {premium ? t(locale, 'premiumTax') : t(locale, 'baseTax')}
          </div>
        </div>
      </div>

      {rrrMode === 'custom' && (
        <input
          type="range" min={0} max={0.5} step={0.001} value={rrr}
          onChange={(e) => setRrr(Number(e.target.value))}
          className="w-full accent-amber-500"
        />
      )}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-zinc-700 dark:text-zinc-300">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={daily20} onChange={(e) => setDaily20(e.target.checked)} className="accent-amber-500" />
          {t(locale, 'rrrDaily20')}
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={daily10} onChange={(e) => setDaily10(e.target.checked)} className="accent-amber-500" />
          {t(locale, 'rrrDaily10')}
        </label>
      </div>

      {state === 'loading' && !data && <p className="py-6 text-center text-sm text-zinc-500">{t(locale, 'loading')}</p>}
      {state === 'error' && <p className="py-6 text-center text-sm text-red-600">{t(locale, 'error')}: {error}</p>}

      {data?.error === 'no-recipe' && (
        <p className="py-6 text-center text-sm text-zinc-500">{t(locale, 'noRecipe')}</p>
      )}

      {data && r && !r.ok && r.reason === 'missing-price' && (
        <p className="py-6 text-center text-sm text-amber-600 dark:text-amber-400">
          ⚠️ {t(locale, 'craftNoEstimate')}{' '}
          {[...r.missingCities.map((id) => {
            const resource = data?.recipe?.resources.find((entry) => entry.id === id);
            return resource ? displayItemName(resource, locale) : id;
          }), ...(r.missingSalePrice ? [sellCity === BEST_SELL_CITY ? (bestCity ?? sellCity) : sellCity] : [])].join(', ')}
        </p>
      )}

      {data && r?.ok && (
        <div className="grid gap-3 sm:grid-cols-4">
            <Card title={t(locale, 'materialCost')} value={fmt(r.totalCost)} sub={`≈ ${fmt(r.totalCost / r.amountPerCraft)} ${t(locale, 'perUnit')}`} />
            <Card title={t(locale, 'revenue')} value={fmt(r.revenue)} sub={`${fmt(r.salePrice)} × ${r.amountPerCraft}`} />
            <Card
              title={t(locale, 'profit')}
              value={fmt(r.profit)}
              tone={profitable ? 'good' : 'bad'}
            />
            <Card
              title={t(locale, 'profitPct')}
              value={`${(r.profitPctOfCost * 100).toFixed(1)}%`}
              tone={profitable ? 'good' : 'bad'}
            />
        </div>
      )}

      {/* Lucro por qualidade: a qualidade do craft sai de uma rolagem aleatória;
          a tabela mostra quanto vale vender em cada qualidade na cidade escolhida. */}
      {data && r?.ok && qualityPrices && (
        <section className="space-y-2 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <h3 className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">{t(locale, 'craftQualityTitle')}</h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">{t(locale, 'craftQualityHelp')}</p>
          <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full min-w-[420px] text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
                  <th className="px-3 py-2">{t(locale, 'quality')}</th>
                  <th className="px-3 py-2 text-right">{t(locale, 'revenue')} ({sellCity === BEST_SELL_CITY ? (bestCity ?? sellCity) : sellCity})</th>
                  <th className="px-3 py-2 text-right">{t(locale, 'profit')}</th>
                  <th className="px-3 py-2 text-right">{t(locale, 'craftQualityChance')}</th>
                </tr>
              </thead>
              <tbody>
                {[1, 2, 3, 4, 5].map((q, index) => {
                  const row = qualityPrices.find((p) => p.city === (sellCity === BEST_SELL_CITY ? (bestCity ?? sellCity) : sellCity) && p.quality === q);
                  const sale = sellMode === 'instant' ? (row?.buy_price_max ?? 0) : (row?.sell_price_min ?? 0);
                  const profit = sale * r.amountPerCraft * (1 - tax / 100) * (1 - fee / 100) - r.totalCost;
                  return (
                    <tr key={q} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                      <td className="px-3 py-2 font-medium text-zinc-800 dark:text-zinc-200">{q} · {t(locale, QUALITY_LABELS[index])}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-zinc-700 dark:text-zinc-300">
                        {sale > 0 ? fmt(sale) : <span className="text-zinc-400">—</span>}
                      </td>
                      <td className={`px-3 py-2 text-right tabular-nums font-medium ${sale > 0 ? (profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500') : 'text-zinc-400'}`}>
                        {sale > 0 ? fmt(profit) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-zinc-600 dark:text-zinc-400">{QUALITY_CHANCES[index].toLocaleString(locale === 'pt' ? 'pt-BR' : 'en-US', { maximumFractionDigits: 1 })}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">{t(locale, 'craftQualityNote')}</p>
        </section>
      )}

      {data?.recipe && (
        <section className="space-y-4 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">{t(locale, 'craftMaterialsFameTitle')}</h3>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{t(locale, 'craftFameHelp')}</p>
              {data.recipe.station?.length ? (
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  {t(locale, 'craftStation')}: {data.recipe.station.join(', ')}
                </p>
              ) : null}
            </div>
            <label className="flex shrink-0 items-center gap-2 rounded-md border border-zinc-200 px-3 py-2 text-sm font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-200">
              <input type="checkbox" checked={useFocus} onChange={(e) => setUseFocus(e.target.checked)} className="accent-amber-500" />
              {t(locale, 'useFocus')}
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <NumberField label={t(locale, 'craftFameQuantity')} value={plannedQuantity} min={1} max={100000} onChange={setPlannedQuantity} />
            <NumberField label={t(locale, 'craftMasteryCurrent')} help={t(locale, 'craftMasteryCurrentHelp')} value={masteryLevel} min={0} max={100} onChange={(v) => { setMasteryLevel(v); setTargetMastery((target) => Math.max(target, v)); }} />
            <NumberField label={t(locale, 'craftMasteryProgress')} help={t(locale, 'craftMasteryProgressHelp')} value={masteryProgress} min={0} max={100000000} onChange={setMasteryProgress} />
            <NumberField label={t(locale, 'craftMasteryTarget')} value={targetMastery} min={masteryLevel} max={100} onChange={setTargetMastery} />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card title={t(locale, 'craftPlannedCost')} value={plannedMaterialsCost === null ? '—' : fmt(plannedMaterialsCost)} sub={`${fmt(plannedActions)} ${t(locale, 'craftActionsForPlan')}`} />
            <Card title={t(locale, 'craftFamePerItem')} value={famePerItem === null ? '—' : fmt(famePerItem)} />
            <Card title={t(locale, 'craftFameForQuantity')} value={plannedFame === null ? '—' : fmt(plannedFame)} />
            <Card title={t(locale, 'craftFameRemaining')} value={fameNeeded === null ? '—' : fmt(fameNeeded)} sub={craftsNeeded === null ? undefined : `${fmt(craftsNeeded)} ${t(locale, 'craftActionsNeeded')}`} />
          </div>
          {baseFame === null && <p className="text-xs text-amber-600 dark:text-amber-400">{t(locale, 'craftFameUnsupported')}</p>}

          {r?.ok && (
            <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
                  <th className="px-4 py-2.5">{t(locale, 'material')}</th>
                  <th className="px-4 py-2.5 text-right">{t(locale, 'qty')}</th>
                  <th className="px-4 py-2.5 text-right">{t(locale, 'unit')}</th>
                  <th className="px-4 py-2.5 text-right">{t(locale, 'cost')}</th>
                </tr>
              </thead>
              <tbody>
                {r.materials.map((m) => {
                  const ch = data?.cheapest?.find((c) => c.id === m.id);
                  return (
                    <tr key={m.id} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                      <td className="px-4 py-2.5">
                        <span className="flex items-center gap-2">
                          <img src={iconUrl(m.id, 64)} alt="" className="h-[30px] w-[30px] shrink-0" loading="lazy" />
                          <span>
                            <span className="block font-medium text-zinc-800 dark:text-zinc-200">{displayItemName(data?.recipe?.resources.find((entry) => entry.id === m.id) ?? { en: m.id, pt: m.id, ench: 0 }, locale)}</span>
                            {m.fallbackCity && (
                              <span className="block text-xs text-red-500 dark:text-red-400">
                                {t(locale, 'fallback')} {resolvedBuyCity} — {m.fallbackCity}
                              </span>
                            )}
                            {!m.fallbackCity && ch && ch.city !== '—' && ch.city !== resolvedBuyCity && (
                              <span className="block text-xs text-amber-600 dark:text-amber-400">
                                {t(locale, 'cheapestIn')} {ch.city} ({fmt(ch.unitPrice)})
                              </span>
                            )}
                          </span>
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-zinc-700 dark:text-zinc-300">
                        {m.countPerCraft * plannedActions}
                        <span className="ml-1 text-xs text-zinc-400">→ {(m.effectiveCount * plannedActions).toFixed(1)}</span>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-zinc-700 dark:text-zinc-300">
                        {m.missingPrice ? <span className="text-red-500">?</span> : fmt(m.unitPrice)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-medium text-zinc-800 dark:text-zinc-200">
                        {m.missingPrice ? '—' : fmt(m.cost * plannedActions)}
                      </td>
                    </tr>
                  );
                })}
                {(data?.recipe?.silver ?? 0) > 0 && (
                  <tr key="recipe-silver" className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                    <td className="px-4 py-2.5 font-medium text-zinc-800 dark:text-zinc-200">{t(locale, 'recipeSilver')}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-zinc-700 dark:text-zinc-300">{plannedActions}</td>
                    <td className="px-4 py-2.5 text-right text-zinc-500">—</td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-medium text-zinc-800 dark:text-zinc-200">{fmt((data.recipe.silver ?? 0) * plannedActions)}</td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>
          )}

          {data.recipe.resources.some((resource) => resource.components.length > 0) && (
            <div className="space-y-2">
              <div>
                <h4 className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">{t(locale, 'craftRecipeTree')}</h4>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">{t(locale, 'craftRecipeTreeHelp')}</p>
              </div>
              <ul className="space-y-2 pt-1">
                {scaleRecipeTree(data.recipe.resources, plannedActions).map((resource) => (
                  <li key={resource.id} className="rounded-md bg-zinc-50 px-3 py-2 text-xs dark:bg-zinc-800/60">
                    <RecipeTree items={[resource]} locale={locale} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {r?.ok && r.missingCities.length > 0 && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              ⚠ sem preço recente: {r.missingCities.join(', ')} ({t(locale, 'noData')})
            </p>
          )}
        </section>
      )}
    </div>
  );
}

function NumberField({ label, help, value, min, max, onChange }: { label: string; help?: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  return (
    <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
      <span className="mb-1 block">{label}</span>
      <input
        type="number" min={min} max={max} step={1} value={value}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, Math.floor(next))));
        }}
        className="h-10 w-full rounded-md border border-zinc-300 bg-white px-2.5 text-sm text-zinc-800 outline-none focus:border-amber-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
      />
      {help && <span className="mt-1 block text-[11px] leading-4 font-normal normal-case tracking-normal text-zinc-400">{help}</span>}
    </label>
  );
}

function RecipeTree({ items, locale, depth = 0 }: { items: RecipeTreeIngredient[]; locale: Locale; depth?: number }) {
  return (
    <ul className={depth > 0 ? 'mt-1 space-y-1 border-l border-zinc-300 pl-3 dark:border-zinc-700' : 'space-y-1'}>
      {items.map((item) => (
        <li key={`${item.id}-${depth}`}>
          <span className="flex items-center gap-1.5 text-zinc-700 dark:text-zinc-200">
            <img src={iconUrl(item.id, 64)} alt="" className="h-6 w-6 shrink-0" loading="lazy" />
            <span>{item.count} × {displayItemName(item, locale)}</span>
          </span>
          {item.components.length > 0 && <RecipeTree items={item.components} locale={locale} depth={depth + 1} />}
        </li>
      ))}
    </ul>
  );
}

function scaleRecipeTree(items: RecipeTreeIngredient[], multiplier: number): RecipeTreeIngredient[] {
  return items.map((item) => ({
    ...item,
    count: item.count * multiplier,
    components: scaleRecipeTree(item.components, multiplier),
  }));
}

function Card({ title, value, sub, tone }: { title: string; value: string; sub?: string; tone?: 'good' | 'bad' }) {
  const color = tone === 'good' ? 'text-emerald-600 dark:text-emerald-400' : tone === 'bad' ? 'text-red-600 dark:text-red-400' : 'text-zinc-900 dark:text-zinc-100';
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{title}</div>
      <div className={`mt-1 text-xl font-bold tabular-nums ${color}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{sub}</div>}
    </div>
  );
}
