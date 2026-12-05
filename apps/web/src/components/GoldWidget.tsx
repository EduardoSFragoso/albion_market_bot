import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { Locale } from '../i18n';
import { t } from '../i18n';

const DAY_MS = 86_400_000;

type GoldPoint = { time: number; price: number };

/** Variação vs. o fechamento mais próximo antes de `windowDays` atrás do último ponto. */
function changeOver(points: GoldPoint[], windowDays: number) {
  const latest = points.at(-1);
  if (!latest) return null;
  const cutoff = latest.time - windowDays * DAY_MS;
  const reference = points.filter((entry) => entry.time <= cutoff).at(-1);
  if (!reference) return null;
  // dados sinceros: se a referência ficou mais nova que a janela (buraco no scan), não inventa
  const ageDays = (cutoff - reference.time) / DAY_MS;
  if (ageDays > windowDays) return null;
  const pct = ((latest.price - reference.price) / reference.price) * 100;
  return { reference: reference.price, pct, latest: latest.price };
}

/** Último preço de cada dia (fechamento diário). */
function dailyCloses(points: GoldPoint[]) {
  const byDay = new Map<string, GoldPoint>();
  for (const entry of points) {
    const day = new Date(entry.time).toISOString().slice(0, 10);
    byDay.set(day, entry);
  }
  return [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, entry]) => ({ day, ...entry }));
}

const formatters = (locale: Locale) => ({
  price: new Intl.NumberFormat(locale === 'pt' ? 'pt-BR' : 'en-US', { maximumFractionDigits: 0 }),
  pct: new Intl.NumberFormat(locale === 'pt' ? 'pt-BR' : 'en-US', { maximumFractionDigits: 2 }),
  date: new Intl.DateTimeFormat(locale === 'pt' ? 'pt-BR' : 'en-US', { day: '2-digit', month: 'short' }),
});

function ChangeRow({ label, change, locale }: { label: string; change: { pct: number } | null; locale: Locale }) {
  const { pct: pctFormatter } = formatters(locale);
  return (
    <div className="flex items-center justify-between rounded-md border border-zinc-200 px-2.5 py-1.5 dark:border-zinc-700">
      <span className="text-xs text-zinc-500 dark:text-zinc-400">{label}</span>
      {change === null ? (
        <span className="text-xs text-zinc-400 dark:text-zinc-500">{t(locale, 'goldNoWindow')}</span>
      ) : (
        <span className={`text-sm font-semibold tabular-nums ${change.pct > 0 ? 'text-emerald-600 dark:text-emerald-400' : change.pct < 0 ? 'text-red-600 dark:text-red-400' : 'text-zinc-700 dark:text-zinc-300'}`}>
          {change.pct > 0 ? '+' : ''}{pctFormatter.format(change.pct)}%
        </span>
      )}
    </div>
  );
}

/** Resumo do ouro no cabeçalho: preço atual + variação 24h; o clique abre o histórico. */
export default function GoldWidget({ locale }: { locale: Locale }) {
  const [points, setPoints] = useState<GoldPoint[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let active = true;
    api.gold(31)
      .then((result) => {
        if (!active) return;
        setPoints(
          result.prices
            .map((entry) => ({ time: Date.parse(entry.timestamp), price: entry.price }))
            .filter((entry) => Number.isFinite(entry.time) && entry.price > 0)
            .sort((a, b) => a.time - b.time),
        );
      })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

  const daily = useMemo(() => dailyCloses(points ?? []), [points]);
  const { price: priceFormatter, pct: pctFormatter, date: dateFormatter } = formatters(locale);
  const latest = points?.at(-1);
  const change24h = points ? changeOver(points, 1) : null;
  const emptyText = failed ? t(locale, 'error') : points === null ? t(locale, 'loading') : t(locale, 'goldUnavailable');
  const pctClass = change24h === null ? 'text-zinc-500 dark:text-zinc-400' : change24h.pct > 0 ? 'text-emerald-600 dark:text-emerald-400' : change24h.pct < 0 ? 'text-red-600 dark:text-red-400' : 'text-zinc-700 dark:text-zinc-300';

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title={t(locale, 'goldPrice')}
        className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold text-zinc-600 ring-1 ring-zinc-300 hover:bg-zinc-100 dark:text-zinc-300 dark:ring-zinc-700 dark:hover:bg-zinc-800"
      >
        <span className="uppercase text-zinc-400 dark:text-zinc-500">{t(locale, 'goldTicker')}</span>
        {latest ? (
          <>
            <span className="tabular-nums text-zinc-800 dark:text-zinc-100">{priceFormatter.format(latest.price)}</span>
            {change24h && (
              <span className={`tabular-nums ${pctClass}`}>
                {change24h.pct > 0 ? '▲' : change24h.pct < 0 ? '▼' : ''}{pctFormatter.format(Math.abs(change24h.pct))}%
              </span>
            )}
          </>
        ) : (
          <span className="text-zinc-400 dark:text-zinc-500">…</span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-40 mt-2 w-[min(92vw,380px)] space-y-3 rounded-lg border border-zinc-200 bg-white p-3 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t(locale, 'goldHistoryTitle')}</h3>
            <button onClick={() => setOpen(false)} aria-label="close" className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300">✕</button>
          </div>

          <p className="text-2xl font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
            {latest ? `${priceFormatter.format(latest.price)} ${t(locale, 'silver')}` : emptyText}
          </p>

          <div className="grid grid-cols-2 gap-2">
            <ChangeRow label={t(locale, 'goldChange24h')} change={change24h} locale={locale} />
            <ChangeRow label={t(locale, 'goldChange7d')} change={points ? changeOver(points, 7) : null} locale={locale} />
          </div>

          {daily.length > 1 ? (
            <div className="max-h-64 overflow-y-auto rounded-md border border-zinc-200 dark:border-zinc-700">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-zinc-50 dark:bg-zinc-900/90">
                  <tr className="border-b border-zinc-200 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
                    <th className="px-2.5 py-1.5">{t(locale, 'goldDay')}</th>
                    <th className="px-2.5 py-1.5 text-right">{t(locale, 'goldPrice')}</th>
                    <th className="px-2.5 py-1.5 text-right">{t(locale, 'goldDayChange')}</th>
                  </tr>
                </thead>
                <tbody>
                  {[...daily].reverse().map((row, index) => {
                    const previous = daily[daily.length - index - 2];
                    const pct = previous ? ((row.price - previous.price) / previous.price) * 100 : null;
                    return (
                      <tr key={row.day} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                        <td className="px-2.5 py-1.5 text-zinc-600 dark:text-zinc-300">{dateFormatter.format(new Date(row.time))}</td>
                        <td className="px-2.5 py-1.5 text-right tabular-nums text-zinc-600 dark:text-zinc-300">{priceFormatter.format(row.price)}</td>
                        <td className={`px-2.5 py-1.5 text-right tabular-nums ${pct === null ? 'text-zinc-500 dark:text-zinc-400' : pct > 0 ? 'text-emerald-600 dark:text-emerald-400' : pct < 0 ? 'text-red-600 dark:text-red-400' : 'text-zinc-700 dark:text-zinc-300'}`}>
                          {pct === null ? '—' : `${pct > 0 ? '+' : ''}${pctFormatter.format(pct)}%`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-zinc-500 dark:text-zinc-400">{emptyText}</p>
          )}

          <p className="text-xs text-zinc-400 dark:text-zinc-600">{t(locale, 'goldSourceNote')}</p>
        </div>
      )}
    </div>
  );
}
