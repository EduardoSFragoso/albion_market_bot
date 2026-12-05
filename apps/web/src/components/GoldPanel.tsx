import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Locale } from '../i18n';
import { t } from '../i18n';

const DAY_MS = 86_400_000;

export default function GoldPanel({ locale }: { locale: Locale }) {
  const [prices, setPrices] = useState<Awaited<ReturnType<typeof api.gold>>['prices'] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    api.gold()
      .then((result) => { if (active) setPrices(result.prices); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

  const formatter = new Intl.NumberFormat(locale === 'pt' ? 'pt-BR' : 'en-US', { maximumFractionDigits: 0 });
  const points = (prices ?? [])
    .map((entry) => ({ time: Date.parse(entry.timestamp), price: entry.price }))
    .filter((entry) => Number.isFinite(entry.time) && entry.price > 0)
    .sort((a, b) => a.time - b.time);
  const latest = points.at(-1);
  const cutoff = latest ? latest.time - DAY_MS : 0;
  const reference = points.filter((entry) => entry.time <= cutoff).at(-1);
  const ageHours = latest && reference ? (cutoff - reference.time) / 3_600_000 : Infinity;
  const hasChange = !!latest && !!reference && ageHours <= 24;
  const change = hasChange ? ((latest.price - reference.price) / reference.price) * 100 : null;
  const failedText = failed
    ? t(locale, 'error')
    : prices === null
      ? t(locale, 'loading')
      : t(locale, 'goldUnavailable');

  return (
    <section className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-lg border border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900" aria-live="polite">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{t(locale, 'goldPrice')}</p>
        <p className="mt-0.5 text-lg font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
          {latest ? `${formatter.format(latest.price)} ${t(locale, 'silver')}` : failedText}
        </p>
      </div>
      <div className="text-right">
        <p className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{t(locale, 'goldChange24h')}</p>
        {change === null ? (
          <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">{latest ? t(locale, 'goldNoChange') : '—'}</p>
        ) : (
          <p className={`mt-0.5 text-lg font-bold tabular-nums ${change > 0 ? 'text-emerald-600 dark:text-emerald-400' : change < 0 ? 'text-red-600 dark:text-red-400' : 'text-zinc-700 dark:text-zinc-300'}`}>
            {change > 0 ? '+' : ''}{new Intl.NumberFormat(locale === 'pt' ? 'pt-BR' : 'en-US', { maximumFractionDigits: 2 }).format(change)}%
          </p>
        )}
      </div>
    </section>
  );
}
