import { Fragment, useEffect, useState } from 'react';
import { iconUrl } from '@albion/core/presentation';
import type { EnchantRow } from '@albion/core';
import { api } from '../api';
import { usePersistedState } from '../usePersistedState';
import type { Locale } from '../i18n';
import { t } from '../i18n';
import { fmt } from '../format';

interface Props { itemId: string; locale: Locale }
// premium não entra: a comparação é só de custo (comprar pronto vs. craftar) — não há venda.

export default function EnchantPanel({ itemId, locale }: Props) {
  const [rrr, setRrr] = usePersistedState('enchant.rrr', 0.152);
  const [buyMode, setBuyMode] = usePersistedState<'instant' | 'order'>('enchant.buyMode', 'instant');
  // Bônus diário de cidade (rotação do jogo): soma pontos percentuais na RRR.
  const [daily20, setDaily20] = usePersistedState('rrr.daily20', false);
  const [daily10, setDaily10] = usePersistedState('rrr.daily10', false);
  const [rows, setRows] = useState<EnchantRow[] | null>(null);
  const [err, setErr] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const effectiveRrr = rrr + (daily20 ? 0.2 : 0) + (daily10 ? 0.1 : 0);

  useEffect(() => {
    let alive = true;
    setRows(null); setErr('');
    api.enchant({ item: itemId, rrr: effectiveRrr, buyMode })
      .then((d) => alive && setRows(d.rows))
      .catch((e) => alive && setErr(String(e.message ?? e)));
    return () => { alive = false; };
  }, [itemId, effectiveRrr, buyMode]);

  const selCls = 'rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200';
  const nf = new Intl.NumberFormat(locale === 'pt' ? 'pt-BR' : 'en-US', { maximumFractionDigits: 2 });

  if (err) return <p className="py-6 text-center text-sm text-red-600">{t(locale, 'error')}: {err}</p>;
  if (!rows) return <p className="py-6 text-center text-sm text-zinc-500">{t(locale, 'loading')}</p>;
  if (!rows.some((r) => r.buyPrice !== null || r.craftCost !== null)) {
    return <p className="py-8 text-center text-sm text-zinc-500 dark:text-zinc-400">{t(locale, 'enchantNoData')}</p>;
  }

  const verdict = (r: EnchantRow) => {
    if (r.cheaper === 'buy') return <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400">🛒 {t(locale, 'enchantChBuy')}</span>;
    if (r.cheaper === 'craft') return <span className="rounded-md bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-700 dark:bg-sky-900/40 dark:text-sky-400">⚒ {t(locale, 'enchantChCraft')}</span>;
    if (r.buyPrice !== null && r.craftCost !== null) return <span className="text-xs text-zinc-500">{t(locale, 'enchantTie')}</span>;
    return <span className="text-xs text-zinc-400">—</span>;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 bg-white p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900">
        <span className="font-medium text-zinc-500 dark:text-zinc-400">{t(locale, 'returnRate')}</span>
        <select className={selCls} value={String(rrr)} onChange={(e) => setRrr(Number(e.target.value))}>
          <option value="0.152">{t(locale, 'rrrBase')}</option>
          <option value="0.248">{t(locale, 'rrrBonus')}</option>
          <option value="0.435">{t(locale, 'rrrCaerleon')}</option>
        </select>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={daily20} onChange={(e) => setDaily20(e.target.checked)} className="accent-amber-500" />
          {t(locale, 'rrrDaily20')}
        </label>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={daily10} onChange={(e) => setDaily10(e.target.checked)} className="accent-amber-500" />
          {t(locale, 'rrrDaily10')}
        </label>
        <span className="ml-2 font-medium text-zinc-500 dark:text-zinc-400">{t(locale, 'buyMode')}</span>
        <select className={selCls} value={buyMode} onChange={(e) => setBuyMode(e.target.value as 'instant' | 'order')}>
          <option value="instant">{t(locale, 'instantBuy')}</option>
          <option value="order">{t(locale, 'buyOrders')}</option>
        </select>
        <span className="ml-auto text-zinc-400">{t(locale, 'perUnit')}</span>
      </div>

      <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
        <table className="w-full min-w-[520px] text-sm">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
              <th className="px-3 py-2.5">{t(locale, 'item')}</th>              <th className="px-3 py-2.5 text-right">{t(locale, 'enchantBuyReady')}</th>
              <th className="px-3 py-2.5 text-right">{t(locale, 'enchantCraftIt')}</th>
              <th className="px-3 py-2.5 text-right">{t(locale, 'enchantVerdict')}</th>
              <th className="px-3 py-2.5 text-right">{t(locale, 'cheapestIn')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <Fragment key={r.outputId}>
              <tr className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2.5">
                    <img src={iconUrl(r.outputId, 64)} alt="" className="h-8 w-8 shrink-0" />
                    <div>
                      <div className="font-medium text-zinc-800 dark:text-zinc-200">{r.ench === 0 ? t(locale, 'enchantBase') : `.${r.ench}`}</div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">{locale === 'pt' ? r.pt || r.en : r.en || r.pt}</div>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-zinc-700 dark:text-zinc-200">
                  {r.buyPrice !== null ? fmt(r.buyPrice) : <span className="text-zinc-400">—</span>}
                  {r.buyPrice !== null && <div className="text-xs text-zinc-400">{r.buyCity}</div>}
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-zinc-700 dark:text-zinc-200">
                  {r.craftCost !== null
                    ? fmt(r.craftCost)
                    : (
                      <span className="text-zinc-400" title={r.missing.join(', ') || undefined}>
                        {r.hasRecipe ? '⚠️' : '—'}
                      </span>
                    )}
                </td>
                <td className="px-3 py-2 text-right">
                  {verdict(r)}
                  {r.savings !== null && r.savings !== 0 && (
                    <div className={`text-xs tabular-nums ${r.savings > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                      {r.savings > 0 ? '−' : '+'}{fmt(Math.abs(r.savings))} ({((r.savingsPct ?? 0) * 100).toFixed(0)}%)
                    </div>
                  )}
                </td>
                <td className="px-3 py-2 text-right text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                  {r.craftCost !== null && r.buyPlan.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setOpenId(openId === r.outputId ? null : r.outputId)}
                      className="underline decoration-dotted underline-offset-2 hover:text-amber-600 dark:hover:text-amber-400"
                      title={t(locale, 'enchantPlanTitle')}
                    >
                      {r.craftCities} {openId === r.outputId ? '▴' : '▾'}
                    </button>
                  ) : r.craftCost !== null ? r.craftCities : ''}
                </td>
              </tr>
              {openId === r.outputId && r.buyPlan.length > 0 && (
                <tr className="border-b border-zinc-100 dark:border-zinc-800/60">
                  <td colSpan={5} className="bg-zinc-50/70 px-4 py-3 dark:bg-zinc-800/40">
                    <div className="mb-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200">{t(locale, 'enchantPlanTitle')}</div>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {r.buyPlan.map((city) => (
                        <div key={city.city} className="rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900">
                          <div className="font-semibold text-zinc-800 dark:text-zinc-200">{city.city}</div>
                          <ul className="mt-1 space-y-1 text-zinc-600 dark:text-zinc-300">
                            {city.items.map((entry) => (
                              <li key={entry.id} className="flex items-center gap-1.5">
                                <img src={iconUrl(entry.id, 64)} alt="" className="h-[22px] w-[22px] shrink-0" loading="lazy" />
                                <span className="min-w-0 flex-1 truncate">
                                  {nf.format(entry.count)} × {locale === 'pt' ? entry.pt || entry.en : entry.en || entry.pt}
                                </span>
                                <span className="tabular-nums text-zinc-400">@ {fmt(entry.unitPrice)}</span>
                              </li>
                            ))}
                          </ul>
                          <div className="mt-1 border-t border-zinc-100 pt-1 text-right tabular-nums text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                            {t(locale, 'enchantPlanTotal')}: {fmt(city.total)}
                          </div>
                        </div>
                      ))}
                    </div>
                    <p className="mt-2 text-[11px] text-zinc-400 dark:text-zinc-500">{t(locale, 'enchantPlanHelp')}</p>
                  </td>
                </tr>
              )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <section className="space-y-2 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h3 className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">{t(locale, 'enchantMaterials')}</h3>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">{t(locale, 'enchantMaterialsHelp')}</p>
        <ul className="grid gap-2 pt-1 sm:grid-cols-2">
          {rows.filter((row) => row.hasRecipe).map((row) => (
            <li key={row.outputId} className="rounded-md bg-zinc-50 px-3 py-2 text-xs dark:bg-zinc-800/60">
              <div className="mb-1 font-semibold text-zinc-700 dark:text-zinc-200">
                {row.ench === 0 ? t(locale, 'enchantBase') : `.${row.ench}`}
              </div>
              <ul className="space-y-0.5 text-zinc-600 dark:text-zinc-300">
                {row.ingredients.map((ingredient) => (
                  <li key={ingredient.id} className="flex items-center gap-1.5">
                    <img src={iconUrl(ingredient.id, 64)} alt="" className="h-[30px] w-[30px] shrink-0" loading="lazy" />
                    <span>{ingredient.count} × {locale === 'pt' ? ingredient.pt || ingredient.en : ingredient.en || ingredient.pt}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
