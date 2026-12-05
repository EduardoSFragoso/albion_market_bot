import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { Locale } from '../i18n';
import { t } from '../i18n';

const DAY_MS = 86_400_000;

/** Variação vs. o fechamento mais próximo antes de `windowDays` atrás do último ponto. */
function changeOver(points: { time: number; price: number }[], windowDays: number) {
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

function ChangeCard({ label, change, locale }: { label: string; change: { pct: number; reference: number } | null; locale: Locale }) {
  const pctFormatter = new Intl.NumberFormat(locale === 'pt' ? 'pt-BR' : 'en-US', { maximumFractionDigits: 2 });
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900" aria-live="polite">
      <p className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{label}</p>
      {change === null ? (
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{t(locale, 'goldNoWindow')}</p>
      ) : (
        <p className={`mt-1 text-lg font-bold tabular-nums ${change.pct > 0 ? 'text-emerald-600 dark:text-emerald-400' : change.pct < 0 ? 'text-red-600 dark:text-red-400' : 'text-zinc-700 dark:text-zinc-300'}`}>
          {change.pct > 0 ? '+' : ''}{pctFormatter.format(change.pct)}%
        </p>
      )}
    </div>
  );
}

export default function GoldTab({ locale }: { locale: Locale }) {
  const [points, setPoints] = useState<{ time: number; price: number }[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    api.gold(8)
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

  const daily = useMemo(() => {
    if (!points?.length) return [];
    // último preço de cada dia (fechamento diário)
    const byDay = new Map<string, { time: number; price: number }>();
    for (const entry of points) {
      const day = new Date(entry.time).toISOString().slice(0, 10);
      byDay.set(day, entry);
    }
    return [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, entry]) => ({ day, ...entry }));
  }, [points]);

  const priceFormatter = new Intl.NumberFormat(locale === 'pt' ? 'pt-BR' : 'en-US', { maximumFractionDigits: 0 });
  const pctFormatter = new Intl.NumberFormat(locale === 'pt' ? 'pt-BR' : 'en-US', { maximumFractionDigits: 2 });
  const dateFormatter = new Intl.DateTimeFormat(locale === 'pt' ? 'pt-BR' : 'en-US', { day: '2-digit', month: 'short' });
  const latest = points?.at(-1);
  const change24h = points ? changeOver(points, 1) : null;
  const change7d = points ? changeOver(points, 7) : null;
  const emptyText = failed ? t(locale, 'error') : points === null ? t(locale, 'loading') : t(locale, 'goldUnavailable');

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <p className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{t(locale, 'goldPrice')}</p>
        <p className="mt-1 text-2xl font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
          {latest ? `${priceFormatter.format(latest.price)} ${t(locale, 'silver')}` : emptyText}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <ChangeCard label={t(locale, 'goldChange24h')} change={change24h} locale={locale} />
        <ChangeCard label={t(locale, 'goldChange7d')} change={change7d} locale={locale} />
      </div>

      {daily.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
          <table className="w-full table-fixed text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
                <th className="w-[34%] px-3 py-2">{t(locale, 'goldDay')}</th>
                <th className="w-[33%] px-3 py-2 text-right">{t(locale, 'goldPrice')}</th>
                <th className="w-[33%] px-3 py-2 text-right">{t(locale, 'goldDayChange')}</th>
              </tr>
            </thead>
            <tbody>
              {[...daily].reverse().map((row, index) => {
                const previous = daily[daily.length - index - 2];
                const pct = previous ? ((row.price - previous.price) / previous.price) * 100 : null;
                return (
                  <tr key={row.day} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                    <td className="px-3 py-2 text-zinc-600 dark:text-zinc-300">{dateFormatter.format(new Date(row.time))}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-zinc-600 dark:text-zinc-300">{priceFormatter.format(row.price)}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${pct === null ? 'text-zinc-500 dark:text-zinc-400' : pct > 0 ? 'text-emerald-600 dark:text-emerald-400' : pct < 0 ? 'text-red-600 dark:text-red-400' : 'text-zinc-700 dark:text-zinc-300'}`}>
                      {pct === null ? '—' : `${pct > 0 ? '+' : ''}${pctFormatter.format(pct)}%`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-center text-xs text-zinc-400 dark:text-zinc-600">{t(locale, 'goldSourceNote')}</p>
    </div>
  );
}
