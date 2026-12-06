import { useState } from 'react';
import {
  calcFoundry, foundryItemId, foundryPriceIds, getFoundryItem, npcPrice, FOUNDRY_SPECIAL_IDS, SIPHONED_ENERGY_ID,
  bestSellCity,
  displayName, type FoundryFamily, type FoundryCalcResult,
} from '@albion/core';
import { api } from '../api';
import { BEST_SELL_CITY } from '../bestSell';
import { usePersistedState } from '../usePersistedState';
import type { Locale } from '../i18n';
import { t } from '../i18n';
import { fmt } from './PriceTable';

const CITIES = ['Thetford', 'Fort Sterling', 'Lymhurst', 'Bridgewatch', 'Martlock', 'Caerleon', 'Brecilien'] as const;
const SELL_CITIES = [...CITIES, 'Black Market'] as const;
const FAMILIES: { key: FoundryFamily; label: 'foundryRune' | 'foundrySoul' | 'foundryRelic' | 'foundryShard' | 'foundryCrestDemon' | 'foundryCrestAvalon' | 'foundryCrestBrecilien' | 'foundryCrestSmuggler' }[] = [
  { key: 'rune', label: 'foundryRune' },
  { key: 'soul', label: 'foundrySoul' },
  { key: 'relic', label: 'foundryRelic' },
  { key: 'shard', label: 'foundryShard' },
  { key: 'demon', label: 'foundryCrestDemon' },
  { key: 'avalon', label: 'foundryCrestAvalon' },
  { key: 'brecilien', label: 'foundryCrestBrecilien' },
  { key: 'smuggler', label: 'foundryCrestSmuggler' },
];

export default function FoundryPanel({ locale, premium }: { locale: Locale; premium: boolean }) {
  const [family, setFamily] = usePersistedState<FoundryFamily | 'special'>('foundry.family', 'soul');
  const [tier, setTier] = usePersistedState('foundry.tier', 4);
  const [specialId, setSpecialId] = usePersistedState('foundry.specialId', FOUNDRY_SPECIAL_IDS[0] ?? '');
  const [quantity, setQuantity] = usePersistedState('foundry.quantity', 100);
  const [buyCity, setBuyCity] = usePersistedState('foundry.buyCity', 'Caerleon');
  const [sellCity, setSellCity] = usePersistedState('foundry.sellCity', 'Caerleon');
  const [buyMode, setBuyMode] = usePersistedState<'instant' | 'order'>('foundry.buyMode', 'instant');
  const [sellMode, setSellMode] = usePersistedState<'instant' | 'order'>('foundry.sellMode', 'order');
  const [data, setData] = useState<FoundryCalcResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [bestCity, setBestCity] = useState<string | null>(null);
  const [riskyCities, setRiskyCities] = usePersistedState('sell.riskyCities', false);

  const targetId = family === 'special' ? specialId : foundryItemId(family, tier);

  async function calculate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError('');
    setData(null);
    try {
      const { prices } = await api.prices(foundryPriceIds(targetId).join(','));
      setBestCity(null);
      let sell = sellCity;
      if (sellCity === BEST_SELL_CITY) {
        const best = bestSellCity(prices, [targetId], sellMode, { includeRisky: riskyCities });
        if (!best) throw new Error(t(locale, riskyCities ? 'sellBestEmpty' : 'sellBestEmptyRisky').replace('{item}', displayName(targetId, locale)));
        sell = best.city;
        setBestCity(best.city);
      }
      setData(calcFoundry({
        targetId, quantity, buyCity, sellCity: sell, buyMode, sellMode,
        salesTaxPct: premium ? 4 : 8, setupFeePct: premium ? 1.5 : 2.5, prices,
      }));
    } catch (cause) {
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
          <label><span className={labelClass}>{t(locale, 'foundryFamily')}</span>
            <select className={selectClass} value={family} onChange={(event) => setFamily(event.target.value as FoundryFamily | 'special')}>
              {FAMILIES.map((entry) => <option key={entry.key} value={entry.key}>{t(locale, entry.label)}</option>)}
              <option value="special">{t(locale, 'foundrySpecial')}</option>
            </select>
          </label>
          {family === 'special' ? (
            <label><span className={labelClass}>{t(locale, 'foundrySpecial')}</span>
              <select className={selectClass} value={specialId} onChange={(event) => setSpecialId(event.target.value)}>
                {FOUNDRY_SPECIAL_IDS.map((id) => <option key={id} value={id}>{displayName(id, locale)}</option>)}
              </select>
            </label>
          ) : (
            <label><span className={labelClass}>{t(locale, 'tier')}</span>
              <select className={selectClass} value={tier} onChange={(event) => setTier(Number(event.target.value))}>
                {[4, 5, 6, 7, 8].map((value) => <option key={value} value={value}>T{value}</option>)}
              </select>
            </label>
          )}
          <label><span className={labelClass}>{t(locale, 'transmuteQuantity')}</span>
            <input className={selectClass} type="number" min={1} max={100000} value={quantity}
              onChange={(event) => setQuantity(Math.max(1, Math.min(100000, Number(event.target.value) || 1)))} />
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
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">{t(locale, 'foundryMarkupNote')}</p>
      </form>

      {error && <p className="text-sm text-red-600">{t(locale, 'error')}: {error}</p>}

      {data && (
        <>
          {data.reason === 'missing-price' && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              {t(locale, 'marketMissingWhere')}: {data.routes
                .filter((route) => route.missingPrice && route.missingId)
                .map((route) => `${displayName(route.missingId!, locale)} — ${buyCity} (${t(locale, 'marketSideBuy')})`)
                .join(' · ')}
            </p>
          )}

          {/* Uma card por rota da fundição; a mais barata completa fica em verde. */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.routes.map((route, index) => (
              <RouteCard key={index} route={route} data={data} index={index} locale={locale} buyCity={buyCity} />
            ))}
            {!data.directBuyMissing && (
              <Card
                title={t(locale, 'transmuteBuyDirect')}
                value={fmt(data.directBuyTotal)}
                tone={data.ok && data.directBuyTotal < data.bestCost ? 'good' : undefined}
                sub={`${t(locale, 'unit')}: ${fmt(data.directBuyUnitPrice)}`}
              />
            )}
          </div>

          {data.sellNetTotal > 0 && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Card
                title={t(locale, 'transmuteNet')}
                value={fmt(data.sellNetTotal)}
                sub={`${t(locale, 'unit')}: ${fmt(data.sellNetUnit)}`}
              />
              <Card
                title={t(locale, 'profit')}
                value={data.ok ? fmt(data.profit) : '—'}
                tone={data.ok ? (data.profit >= 0 ? 'good' : 'bad') : undefined}
                sub={data.ok
                  ? `${t(locale, 'profitTotal')} — ${t(locale, 'unit')}: ${fmt(data.profit / data.quantity)}`
                  : t(locale, 'profitUnavailable')}
              />
            </div>
          )}
          {data.sellMissing && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              {t(locale, 'marketMissingWhere')}: {displayName(data.targetId, locale)} — {sellCity === BEST_SELL_CITY ? (bestCity ?? sellCity) : sellCity} ({t(locale, 'marketSideSell')})
            </p>
          )}
        </>
      )}
    </div>
  );
}

function RouteCard({ route, data, index, locale, buyCity }: { route: FoundryCalcResult['routes'][number]; data: FoundryCalcResult; index: number; locale: Locale; buyCity: string }) {
  const itemData = getFoundryItem(data.targetId)!;
  const routeData = itemData.routes[index];
  const title = route.kind === 'combine'
    ? `${t(locale, 'foundryRouteCombine')} ${routeData.count} × ${displayName(routeData.combine!, locale)}`
    : route.kind === 'silver'
      ? `${t(locale, 'foundryRouteSilver')}: ${fmt(npcPrice(routeData.silver ?? 0))} + ${routeData.ingredientCount} ${displayName(routeData.ingredient!, locale)}`
      : route.kind === 'resources'
        ? t(locale, 'foundryRouteResources')
        : route.kind === 'favor'
          ? `${fmt(route.favor ?? 0)} ${t(locale, 'foundryFavor')}`
          : `${t(locale, 'foundryRouteSe')}: ${routeData.se} × ${displayName(SIPHONED_ENERGY_ID, locale)}`;
  // Favor vira prata pela energia sugada; resources têm breakdown do carrinho.
  const sub = route.kind === 'favor'
    ? `${t(locale, 'foundryFavorEquiv')}${routeData.standing ? ` · ${t(locale, 'foundryStanding')} ${routeData.standing.type} ${fmt(routeData.standing.min)}` : ''}`
    : route.kind === 'resources'
      ? (routeData.resources ?? []).map((r) => `${r.count} × ${displayName(r.id, locale)}`).join(' + ')
      : route.missingPrice
        ? `${t(locale, 'marketNoBuyPrice')} ${buyCity}`
        : `${route.crafts} ${t(locale, 'foundryCrafts')} (${route.yield} × ${t(locale, 'unit').toLowerCase()}/craft) · ${t(locale, 'unit')}: ${fmt(route.perUnit)}`;
  return (
    <Card
      title={title}
      value={route.missingPrice ? '—' : fmt(route.totalCost)}
      tone={index === data.bestRoute ? 'good' : undefined}
      sub={sub}
    />
  );
}

function Card({ title, value, sub, tone }: { title: string; value: string; sub?: string; tone?: 'good' | 'bad' }) {
  return <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
    <p className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{title}</p>
    <p className={`mt-1 text-lg font-bold tabular-nums ${tone === 'good' ? 'text-emerald-600 dark:text-emerald-400' : tone === 'bad' ? 'text-red-600 dark:text-red-400' : 'text-zinc-900 dark:text-zinc-100'}`}>{value}</p>
    {sub && <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{sub}</p>}
  </div>;
}
