import { useEffect, useState } from 'react';
import { iconUrl } from '@albion/core/presentation';
import type { MarketPrice } from '@albion/core';
import { api } from '../api';
import { usePersistedState } from '../usePersistedState';
import type { Locale } from '../i18n';
import { t } from '../i18n';
import { fmt, ageFromMs } from '../format';
import HistoryPanel from './HistoryPanel';

interface Props { itemId: string; locale: Locale; premium: boolean }

interface Flip {
  buyPrice: number; // instant buy na cidade de origem
  sellCity: string;
  sellPrice: number; // buy order no destino
  profit: number;
  pct: number;
}

function priceMs(raw: string | undefined): number | null {
  if (!raw || raw.startsWith('0001-01-01')) return null;
  const ms = Date.parse(raw + 'Z') || Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

// Aba Preços: UMA tabela com todas as cidades (seletor de qualidade 1–5) e o
// lucro integrado — a coluna "Melhor flip" mostra, para cada cidade de compra,
// o melhor destino de venda com lucro líquido e margem. O card acima destaca a
// melhor rota geral e o histórico de 14 dias fica por último.
export default function PricesPanel({ itemId, locale, premium }: Props) {
  // null = nenhuma qualidade selecionada: a tabela mostra todas.
  const [quality, setQuality] = usePersistedState<number | null>('prices.quality', null);
  const [prices, setPrices] = useState<MarketPrice[] | null>(null);
  const [err, setErr] = useState('');
  const tax = premium ? 4 : 8;
  const fee = premium ? 1.5 : 2.5;

  useEffect(() => {
    let alive = true;
    setPrices(null); setErr('');
    api.prices(itemId, '1,2,3,4,5')
      .then((d) => { if (alive) setPrices(d.prices); })
      .catch((e) => { if (alive) setErr(String(e.message ?? e)); });
    return () => { alive = false; };
  }, [itemId]);

  if (err) return <p className="py-6 text-center text-sm text-red-600">{t(locale, 'error')}: {err}</p>;
  if (!prices) return <p className="py-6 text-center text-sm text-zinc-500">{t(locale, 'loading')}</p>;

  // quality === null = nenhuma selecionada: mostra todas as qualidades.
  const live = prices.filter((p) => (quality === null || p.quality === quality) && (p.sell_price_min > 0 || p.buy_price_max > 0));
  if (!live.length) return <p className="py-6 text-center text-sm text-zinc-500">{t(locale, 'noData')}</p>;
  const showQualityColumn = quality === null;
  const rows = showQualityColumn
    ? [...live].sort((a, b) => a.city.localeCompare(b.city) || a.quality - b.quality)
    : live;

  const netFactor = (1 - tax / 100) * (1 - fee / 100);

  // Melhor flip saindo de cada cidade (compra no instant da cidade, vende no
  // buy order do destino) e a melhor rota geral — sempre DENTRO da mesma
  // qualidade (comprar q1 e vender q3 não é flip do mesmo item).
  const flips = new Map<string, Flip>();
  let best: { buyCity: string; flip: Flip } | null = null;
  const byQuality = new Map<number, MarketPrice[]>();
  for (const p of rows) {
    const group = byQuality.get(p.quality);
    if (group) group.push(p);
    else byQuality.set(p.quality, [p]);
  }
  for (const group of byQuality.values()) {
    const byCity = new Map(group.map((p) => [p.city, p]));
    for (const [buyCity, bp] of byCity) {
      if (bp.sell_price_min <= 0) continue;
      let cityBest: Flip | null = null;
      for (const [sellCity, sp] of byCity) {
        if (sellCity === buyCity || sp.buy_price_max <= 0) continue;
        const profit = sp.buy_price_max * netFactor - bp.sell_price_min;
        if (!cityBest || profit > cityBest.profit) {
          cityBest = { buyPrice: bp.sell_price_min, sellCity, sellPrice: sp.buy_price_max, profit, pct: profit / bp.sell_price_min };
        }
      }
      if (cityBest) {
        flips.set(`${buyCity}@${group[0].quality}`, cityBest);
        if (!best || cityBest.profit > best.flip.profit) best = { buyCity, flip: cityBest };
      }
    }
  }

  const bestBuy = Math.min(...rows.map((r) => (r.sell_price_min > 0 ? r.sell_price_min : Infinity)));
  const bestSell = Math.max(0, ...rows.map((r) => r.buy_price_max || 0));

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-sm">
        <span className="text-xs font-medium uppercase tracking-wide text-zinc-500">{t(locale, 'quality')}</span>
        {[1, 2, 3, 4, 5].map((q) => (
          <button
            key={q}
            onClick={() => setQuality(quality === q ? null : q)}
            aria-pressed={quality === q}
            className={`h-7 w-7 rounded-md text-xs font-semibold ring-1 transition ${
              quality === q
                ? premium
                  ? 'bg-amber-500 text-white ring-amber-500'
                  : 'bg-zinc-800 text-white ring-zinc-800 dark:bg-amber-500 dark:ring-amber-500'
                : 'bg-white text-zinc-500 ring-zinc-300 hover:bg-zinc-100 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-700 dark:hover:bg-zinc-800'
            }`}
          >
            {q}
          </button>
        ))}
      </div>

      {best && (
        <div className="flex items-center gap-4 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <img src={iconUrl(itemId, 64)} alt="" className="h-12 w-12" />
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{t(locale, 'bestFlip')}</div>
            <div className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
              {best.buyCity} → {best.flip.sellCity}{' '}
              <span className={`ml-2 rounded-md px-2 py-0.5 text-sm font-bold ${best.flip.profit > 0 ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400' : 'bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-400'}`}>
                {best.flip.profit > 0 ? '+' : ''}{fmt(best.flip.profit)} {(best.flip.pct * 100).toFixed(0)}%
              </span>
            </div>
            <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              {fmt(best.flip.buyPrice)} → {fmt(best.flip.sellPrice * netFactor)} {t(locale, 'netPrice')} ({t(locale, 'perUnit')})
            </div>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
              <th className="w-[22%] px-4 py-2.5">{t(locale, 'city')}</th>
              {showQualityColumn && <th className="w-[8%] px-4 py-2.5 text-right">{t(locale, 'quality')}</th>}
              <th className="w-[16%] px-4 py-2.5 text-right">{t(locale, 'sellInstant')} 💸</th>
              <th className="w-[16%] px-4 py-2.5 text-right">{t(locale, 'buyOrder')} 📈</th>
              <th className="w-[30%] px-4 py-2.5 text-right">{t(locale, 'bestFlip')}</th>
              <th className="w-[16%] px-4 py-2.5 text-right">{t(locale, 'rankUpdated')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const flip = flips.get(`${p.city}@${p.quality}`);
              const scanRaw = p.sell_price_min > 0 ? p.sell_price_min_date : p.buy_price_max_date;
              const scanMs = priceMs(scanRaw);
              return (
                <tr key={`${p.city}-${p.quality}`} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                  <td className="whitespace-nowrap px-4 py-2.5 font-medium text-zinc-800 dark:text-zinc-200">
                    {p.city === 'Black Market' ? '🛒 ' : ''}{p.city}
                  </td>
                  {showQualityColumn && (
                    <td className="px-4 py-2.5 text-right tabular-nums text-zinc-500 dark:text-zinc-400">{p.quality}</td>
                  )}
                  <td className={`whitespace-nowrap px-4 py-2.5 text-right tabular-nums ${p.sell_price_min === bestBuy && p.sell_price_min > 0 ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'text-zinc-700 dark:text-zinc-300'}`}>
                    {p.sell_price_min > 0 ? fmt(p.sell_price_min) : <span className="text-zinc-400">—</span>}
                  </td>
                  <td className={`whitespace-nowrap px-4 py-2.5 text-right tabular-nums ${p.buy_price_max === bestSell && p.buy_price_max > 0 ? 'font-semibold text-amber-600 dark:text-amber-400' : 'text-zinc-700 dark:text-zinc-300'}`}>
                    {p.buy_price_max > 0 ? fmt(p.buy_price_max) : <span className="text-zinc-400">—</span>}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {flip ? (
                      <>
                        <span className={`font-medium ${flip.profit > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                          {flip.profit > 0 ? '+' : ''}{fmt(flip.profit)} ({(flip.pct * 100).toFixed(1)}%)
                        </span>
                        <span className="block text-xs text-zinc-500 dark:text-zinc-400">→ {flip.sellCity} @ {fmt(flip.sellPrice)}</span>
                      </>
                    ) : (
                      <span className="text-zinc-400">—</span>
                    )}
                  </td>
                  <td
                    className="whitespace-nowrap px-4 py-2.5 text-right text-xs text-zinc-500 dark:text-zinc-500"
                    title={scanMs !== null ? new Date(scanMs).toLocaleString(locale === 'pt' ? 'pt-BR' : 'en-US') : undefined}
                  >
                    {ageFromMs(scanMs === null ? null : Date.now() - scanMs)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <HistoryPanel itemId={itemId} locale={locale} />
    </div>
  );
}
