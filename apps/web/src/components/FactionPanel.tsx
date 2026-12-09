import { useState } from 'react';
import { calcFaction, factionPriceIds, type FactionCategory, type FactionResult } from '@albion/core';
import { iconUrl } from '@albion/core/presentation';
import { api } from '../api';
import { usePersistedState } from '../usePersistedState';
import type { Locale } from '../i18n';
import { t } from '../i18n';
import { displayName } from '@albion/core';
import { fmt } from '../format';

// Lojas de facção das cidades: a métrica é prata por 1 Favor. A Energia Sugada
// (150 Favor = 1 SE, mesma conversão da Fundição) não entra na tabela — aparece
// como nota de referência acima dela; itens que pagam mais que ela valem mais
// revender do que comprar SE.
const CATEGORIES: { key: FactionCategory | 'all'; label: 'factionAll' | 'factionCapa' | 'factionToken' | 'factionMount' | 'factionBau' | 'factionVanity' }[] = [
  { key: 'all', label: 'factionAll' },
  { key: 'capa', label: 'factionCapa' },
  { key: 'token', label: 'factionToken' },
  { key: 'mount', label: 'factionMount' },
  { key: 'bau', label: 'factionBau' },
  { key: 'vanity', label: 'factionVanity' },
];
const FACTION_LABELS: Record<string, 'factionSwamp' | 'factionMountain' | 'factionSteppe' | 'factionForest' | 'factionHighland' | 'factionCaerleon'> = {
  SWAMP: 'factionSwamp',
  MOUNTAIN: 'factionMountain',
  STEPPE: 'factionSteppe',
  FOREST: 'factionForest',
  HIGHLAND: 'factionHighland',
  CAERLEON: 'factionCaerleon',
};

export default function FactionPanel({ locale, premium }: { locale: Locale; premium: boolean }) {
  const [category, setCategory] = usePersistedState<FactionCategory | 'all'>('faction.category', 'all');
  const [sellMode, setSellMode] = usePersistedState<'instant' | 'order'>('faction.sellMode', 'instant');
  const [riskyCities, setRiskyCities] = usePersistedState('sell.riskyCities', false);
  const [data, setData] = useState<FactionResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function calculate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError('');
    setData(null);
    try {
      const { prices } = await api.prices(factionPriceIds().join(','));
      setData(calcFaction({
        prices, sellMode,
        salesTaxPct: premium ? 4 : 8, setupFeePct: premium ? 1.5 : 2.5,
        includeRisky: riskyCities,
      }));
    } catch (cause) {
      setError(String((cause as Error)?.message ?? cause));
    } finally {
      setLoading(false);
    }
  }

  const selectClass = 'h-10 w-full min-w-0 rounded-md border border-zinc-300 bg-white px-2.5 text-sm dark:border-zinc-700 dark:bg-zinc-900';
  const labelClass = 'mb-1 block text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400';
  const seRow = data?.rows.find((row) => row.category === 'se');
  const rows = data?.rows.filter((row) => row.category !== 'se' && (category === 'all' || row.category === category)) ?? [];
  const missing = data?.rows.filter((row) => row.missingPrice && row.category !== 'se').length ?? 0;

  return (
    <div className="space-y-4">
      <form onSubmit={calculate} className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3">
          <label><span className={labelClass}>{t(locale, 'factionCategory')}</span>
            <select className={selectClass} value={category} onChange={(event) => setCategory(event.target.value as FactionCategory | 'all')}>
              {CATEGORIES.map((entry) => <option key={entry.key} value={entry.key}>{t(locale, entry.label)}</option>)}
            </select>
          </label>
          <label><span className={labelClass}>{t(locale, 'transmuteSellMode')}</span>
            <select className={selectClass} value={sellMode} onChange={(event) => setSellMode(event.target.value as 'instant' | 'order')}>
              <option value="instant">{t(locale, 'journalSellInstant')}</option>
              <option value="order">{t(locale, 'journalSellOrder')}</option>
            </select>
          </label>
          <label className="flex items-end">
            <span className="flex h-10 items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
              <input type="checkbox" checked={riskyCities} onChange={(event) => setRiskyCities(event.target.checked)} className="accent-amber-500" />
              {t(locale, 'sellBestRisky')}
            </span>
          </label>
        </div>
        <div className="mt-3 flex justify-end">
          <button type="submit" disabled={loading} className="rounded-md bg-amber-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
            {loading ? t(locale, 'loading') : t(locale, 'calculate')}
          </button>
        </div>
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">{t(locale, 'factionNote')}</p>
      </form>

      {error && <p className="text-sm text-red-600">{t(locale, 'error')}: {error}</p>}

      {data && !data.ok && (
        <p className="text-sm text-amber-700 dark:text-amber-400">{t(locale, 'factionNoData')}</p>
      )}

      {data && data.ok && seRow && seRow.silverPerFavor !== null && (
        <div className="flex items-center gap-2.5 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs text-zinc-700 dark:border-amber-500/30 dark:bg-amber-500/5 dark:text-zinc-300">
          <img src={iconUrl(seRow.id, 64)} alt="" className="h-8 w-8 shrink-0" loading="lazy" />
          <p className="min-w-0">
            {t(locale, 'factionSeNote').replace('{silver}', fmt(seRow.silverPerFavor * 1000))}
          </p>
        </div>
      )}

      {data && data.ok && (
        <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          {/* table-fixed: colunas com largura % — nada na célula infla a largura
              mínima da tabela e empurra o card além da página. */}
          <table className="w-full min-w-[560px] table-fixed text-sm">
            <thead>
              <tr className="border-b border-zinc-200 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                <th className="w-[38%] px-3 py-2 font-medium">{t(locale, 'factionItem')}</th>
                <th className="w-[14%] px-3 py-2 font-medium">{t(locale, 'factionCost')}</th>
                <th className="w-[16%] px-3 py-2 font-medium">{t(locale, 'factionSellIn')}</th>
                <th className="w-[14%] px-3 py-2 text-right font-medium">{t(locale, 'factionNet')}</th>
                <th className="w-[18%] px-3 py-2 text-right font-medium">{t(locale, 'factionPerThousand')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <img src={iconUrl(row.id, 64)} alt="" className="h-6 w-6 shrink-0" loading="lazy" />
                      <div className="min-w-0">
                        <p className="truncate font-medium">{displayName(row.id, locale)}</p>
                        <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                          {row.factions.map((f) => t(locale, FACTION_LABELS[f] ?? 'factionCaerleon')).join(' · ')}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="overflow-hidden text-ellipsis whitespace-nowrap px-3 py-2 tabular-nums">{row.favor.toLocaleString('pt-BR')}</td>
                  <td className="overflow-hidden text-ellipsis whitespace-nowrap px-3 py-2">{row.missingPrice ? <span className="text-zinc-400">—</span> : row.sellCity}</td>
                  <td className="overflow-hidden text-ellipsis whitespace-nowrap px-3 py-2 text-right tabular-nums">{row.missingPrice ? <span className="text-zinc-400">—</span> : fmt(row.net ?? 0)}</td>
                  <td className={`overflow-hidden text-ellipsis whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums ${row.silverPerFavor !== null && data.seSilverPerFavor !== null && row.silverPerFavor > data.seSilverPerFavor ? 'text-emerald-600 dark:text-emerald-400' : ''}`}>
                    {row.missingPrice || row.silverPerFavor === null ? <span className="text-zinc-400">—</span> : fmt(row.silverPerFavor * 1000)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && data.ok && missing > 0 && (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          {t(locale, 'factionMissing').replace('{n}', String(missing))}
        </p>
      )}
    </div>
  );
}
