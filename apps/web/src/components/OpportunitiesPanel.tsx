import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { iconUrl, displayItemName } from '@albion/core/presentation';
import type { ItemIndexEntry, RankEntry } from '@albion/core';
import { RANK_GROUPS, rankComparator, rankGroupPredicate } from '@albion/core';
import { api } from '../api';
import { usePersistedState } from '../usePersistedState';
import type { Locale } from '../i18n';
import { t, QUALITY_LABELS } from '../i18n';
import { fmt, ageFromMs } from '../format';
import HistoryPanel from './HistoryPanel';

interface Props {
  locale: Locale;
  premium: boolean;
}

interface Filters {
  tierMin: number;
  tierMax: number;
  ench: string; // '' = all
  quality: number | 'all'; // qualidade exibida — filtrada NO CLIENTE sobre o scan (que cobre 1-5)
  scope: 'safe' | 'all' | 'risky'; // cidades candidatas: seguras / todas / só Caerleon+BM na venda
  groupKey: string; // chave de RANK_GROUPS; '' = todas (filtro no cliente)
  sort: 'profitPct' | 'profit'; // ordem do ranking (lucro absoluto ou margem %) — no cliente
}

const EMPTY: Filters = { tierMin: 4, tierMax: 8, ench: '', quality: 1, scope: 'safe', groupKey: '', sort: 'profit' };

// O scan (caro: varre o universo) depende só destes parâmetros — o resultado
// fica em cache e qualidade/categoria/ordenação são aplicados no cliente sem
// nova busca. Tier fora do intervalo escaneado exige scan novo.
const scanKey = (f: Filters) => `${f.tierMin}-${f.tierMax}-${f.ench}-${f.scope}`;
const DISPLAY_CAP = 250; // linhas renderizadas (o scan traz até 2000 ordenadas)

// Label de cada grupo (chave explícita — sem montar chave dinamicamente).
const GROUP_LABELS: Record<string, Parameters<typeof t>[1]> = {
  weapons: 'rankCatWeapons',
  armor: 'rankCatArmor',
  accessory: 'rankCatAccessory',
  resource: 'rankCatResource',
  tool: 'rankCatTools',
  consumable: 'rankCatConsumable',
  artefact: 'rankCatArtefact',
  mount: 'rankCatMount',
  magical: 'rankCatMagical',
  other: 'rankCatOther',
};

const TH = 6 * 3_600_000; // >6h desde o scan do preço = amarelo

export default function OpportunitiesPanel({ locale, premium }: Props) {
  const [filters, setFilters] = usePersistedState<Filters>('rank.filters', EMPTY);
  // migração: filtros persistidos de antes do escopo tinham sellCity ('Black
  // Market'|'best') + risky — 'best'+risky vira 'all', o resto vira 'safe'
  const legacy = filters as unknown as { sellCity?: string; risky?: boolean };
  const current: Filters = {
    ...EMPTY,
    ...filters,
    quality: filters.quality ?? 1,
    scope: filters.scope ?? (legacy.risky && legacy.sellCity === 'best' ? 'all' : 'safe'),
  };
  const [applied, setApplied] = useState<Filters>(EMPTY); // filtros do último scan exibido
  const [entries, setEntries] = useState<RankEntry[] | null>(null); // resultado bruto do scan (todas as qualidades)
  const cacheRef = useRef(new Map<string, RankEntry[]>()); // scanKey → entries (só em memória)
  const [universe, setUniverse] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [openItem, setOpenItem] = useState<string | null>(null); // linha com o card de histórico aberto

  const tax = premium ? 4 : 8;
  const fee = premium ? 1.5 : 2.5;

  const scan = useCallback((f: Filters) => {
    const key = scanKey(f);
    const cached = cacheRef.current.get(key);
    if (cached) {
      // já escaneado nesta sessão: troca o conteúdo na hora, sem re-scan
      setEntries(cached);
      setApplied(f);
      setOpenItem(null);
      setErr('');
      return;
    }
    let alive = true;
    setBusy(true);
    setErr('');
    api.rank({
      // quality 'all' sempre: um scan cobre as 5 qualidades e qualidade/
      // categoria/ordenação são filtradas NO CLIENTE (por isso topN alto)
      tierMin: f.tierMin, tierMax: f.tierMax, enchants: f.ench, quality: 'all',
      sellCity: 'best', sellScope: f.scope, salesTax: tax, setupFee: fee, topN: 2000, sort: f.sort,
    })
      .then((d) => {
        if (!alive) return;
        cacheRef.current.set(key, d.entries);
        setEntries(d.entries);
        setUniverse(d.universeSize);
        setApplied(f);
        setOpenItem(null);
      })
      .catch((e) => alive && setErr(String(e.message ?? e)))
      .finally(() => alive && setBusy(false));
    return () => { alive = false; };
  }, [tax, fee]);

  // primeiro scan uma vez na montagem, com os filtros restaurados do localStorage;
  // depois, o botão e o rescan automático (abaixo) disparam busca
  useEffect(() => { const clean = scan(current); return clean; /* current: valor da 1ª renderização */ /* eslint-disable-line react-hooks/exhaustive-deps */ }, [scan]);

  // rescan automático quando encantamento ou escopo de cidades mudam (com o
  // cache, revisitar é instantâneo); qualidade/categoria/ordenação nem scan
  // precisam — tier continua no botão
  const autoKey = `${current.ench}|${current.scope}`;
  const appliedAutoKey = `${applied.ench}|${applied.scope}`;
  const firstAuto = useRef(true);
  useEffect(() => {
    if (firstAuto.current) { firstAuto.current = false; return; }
    if (autoKey !== appliedAutoKey) return scan(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoKey]);

  const dirty = scanKey(current) !== scanKey(applied);

  // conteúdo exibido: sempre derivado do scan aplicado — qualidade, categoria e
  // ordenação mudam na hora, sem tocar na rede
  const view = useMemo(() => {
    if (!entries) return null;
    let rows = current.quality === 'all' ? entries : entries.filter((e) => e.quality === current.quality);
    rows = [...rows].sort(rankComparator(current.sort));
    if (current.quality === 'all') {
      // 'todas' = melhor flip por item (a lista já vem em ordem de lucro)
      const seen = new Set<string>();
      rows = rows.filter((e) => (seen.has(e.itemId) ? false : (seen.add(e.itemId), true)));
    }
    if (current.groupKey) {
      const pred = rankGroupPredicate([current.groupKey]);
      if (pred) {
        rows = rows.filter((e) => pred({ id: e.itemId, en: e.en, pt: e.pt, tier: e.tier, ench: e.ench, cat: e.cat } as ItemIndexEntry));
      }
    }
    return rows.slice(0, DISPLAY_CAP);
  }, [entries, current.quality, current.sort, current.groupKey]);

  const selCls = 'rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 bg-white p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900">
        <span className="font-medium text-zinc-500 dark:text-zinc-400">{t(locale, 'rankTier')}</span>
        <select className={selCls} value={current.tierMin} onChange={(e) => setFilters((f) => ({ ...f, tierMin: Number(e.target.value) }))}>
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>T{n}</option>)}
        </select>
        <span className="text-zinc-400">–</span>
        <select className={selCls} value={current.tierMax} onChange={(e) => setFilters((f) => ({ ...f, tierMax: Math.max(Number(e.target.value), f.tierMin) }))}>
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>T{n}</option>)}
        </select>
        <span className="ml-2 font-medium text-zinc-500 dark:text-zinc-400">{t(locale, 'rankEnch')}</span>
        <select className={selCls} value={current.ench} onChange={(e) => setFilters((f) => ({ ...f, ench: e.target.value }))}>
          <option value="">{t(locale, 'rankEnchAll')}</option>
          {[0, 1, 2, 3].map((n) => <option key={n} value={String(n)}>.{n}</option>)}
        </select>
        <span className="ml-2 font-medium text-zinc-500 dark:text-zinc-400">{t(locale, 'quality')}</span>
        <select className={selCls} value={String(current.quality)} onChange={(e) => setFilters((f) => ({ ...f, quality: e.target.value === 'all' ? 'all' : Number(e.target.value) }))}>
          <option value="all">{t(locale, 'qualityAll')}</option>
          {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{`${t(locale, QUALITY_LABELS[n - 1])} (${n})`}</option>)}
        </select>
        <span className="ml-2 font-medium text-zinc-500 dark:text-zinc-400">{t(locale, 'rankSellCity')}</span>
        <select className={selCls} value={current.scope} onChange={(e) => setFilters((f) => ({ ...f, scope: e.target.value as Filters['scope'] }))}>
          <option value="safe">{t(locale, 'sellScopeSafe')}</option>
          <option value="all">{t(locale, 'sellScopeAll')}</option>
          <option value="risky">{t(locale, 'sellScopeRisky')}</option>
        </select>
        <span className="ml-2 font-medium text-zinc-500 dark:text-zinc-400">{t(locale, 'rankSortBy')}</span>
        <select className={selCls} value={current.sort} onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value as Filters['sort'] }))}>
          <option value="profit">{t(locale, 'rankSortProfit')}</option>
          <option value="profitPct">{t(locale, 'rankSortPct')}</option>
        </select>
        <div className="ml-2 flex flex-wrap items-center gap-1">
          <span className="mr-1 font-medium text-zinc-500 dark:text-zinc-400">{t(locale, 'rankCategory')}</span>
          {RANK_GROUPS.map((group) => {
            const active = current.groupKey === group.key;
            return (
              <button
                key={group.key}
                onClick={() => setFilters((f) => ({ ...f, groupKey: active ? '' : group.key }))}
                aria-pressed={active}
                className={`rounded-full px-2.5 py-1 text-xs font-medium ring-1 transition ${
                  active
                    ? 'bg-amber-500 text-white ring-amber-500'
                    : 'bg-white text-zinc-500 ring-zinc-300 hover:bg-zinc-100 dark:bg-zinc-800 dark:text-zinc-400 dark:ring-zinc-700 dark:hover:bg-zinc-700'
                }`}
              >
                {t(locale, GROUP_LABELS[group.key])}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-end">
        <button
          onClick={() => scan(current)}
          disabled={busy}
          title={dirty ? t(locale, 'rankScanDirty') : undefined}
          className={`rounded-md px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 ${
            dirty ? 'bg-amber-500' : 'bg-zinc-800 dark:bg-amber-500 dark:text-zinc-950'
          }`}
        >
          {busy ? t(locale, 'rankScanning') : t(locale, 'rankScan')}
        </button>
      </div>

      {err && <p className="py-4 text-center text-sm text-red-600">{t(locale, 'error')}: {err}</p>}

      {view && view.length === 0 && !busy && (
        <p className="py-8 text-center text-sm text-zinc-500 dark:text-zinc-400">{t(locale, 'rankNone')}</p>
      )}

      {view && view.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
          {/* table-fixed: a coluna do item não pode empurrar as demais —
              a última (ATUALIZADO) saía da viewport. Percentuais fixos + truncate. */}
          <table className="w-full table-fixed text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
                <th className="w-[30%] px-3 py-2.5">#{t(locale, 'item')}</th>
                <th className="w-[17%] px-3 py-2.5 text-right">{t(locale, 'rankBuyIn')}</th>
                <th className="w-[17%] px-3 py-2.5 text-right">{t(locale, 'rankSellIn')}</th>
                <th className="w-[18%] px-3 py-2.5 text-right">{t(locale, 'profit')}</th>
                <th className="w-[18%] px-3 py-2.5 text-right">{t(locale, 'rankUpdated')}</th>
              </tr>
            </thead>
            <tbody>
              {view.map((r, i) => {
                const stale = r.scannedAt !== null && Date.now() - r.scannedAt > TH;
                const open = openItem === r.itemId;
                return (
                  <tr
                    key={r.itemId}
                    onClick={() => setOpenItem(open ? null : r.itemId)}
                    className="cursor-pointer border-b border-zinc-100 last:border-0 hover:bg-zinc-50 dark:border-zinc-800/60 dark:hover:bg-zinc-800/40"
                  >
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2.5">
                        <span className="w-6 shrink-0 text-right text-xs tabular-nums text-zinc-400">{i + 1}</span>
                        <img src={iconUrl(r.itemId, 64)} alt="" className="h-8 w-8 shrink-0" />
                        <div className="min-w-0">
                          <div className="truncate font-medium text-zinc-800 dark:text-zinc-200">{displayItemName(r, locale)}</div>
                          <div className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                            T{r.tier}{r.ench ? `.${r.ench}` : ''}{r.quality > 1 ? ` · ${t(locale, 'quality')} ${r.quality}` : ''} · {t(locale, 'rankHistoryHint')}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="overflow-hidden px-3 py-2 text-right">
                      <span className="block truncate text-xs text-zinc-500 dark:text-zinc-400">{r.buyCity}</span>
                      <span className="block truncate tabular-nums font-medium text-zinc-800 dark:text-zinc-200">{r.buyPrice > 0 ? fmt(r.buyPrice) : '—'}</span>
                    </td>
                    <td className="overflow-hidden px-3 py-2 text-right">
                      <span className="block truncate text-xs text-zinc-500 dark:text-zinc-400">{r.sellCity}</span>
                      <span className="block truncate tabular-nums font-medium text-zinc-800 dark:text-zinc-200">{r.salePrice > 0 ? fmt(r.salePrice) : '—'}</span>
                    </td>
                    <td className={`overflow-hidden text-ellipsis whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums ${r.profit > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                      {r.profit > 0 ? '+' : ''}{fmt(r.profit)} <span className="font-normal text-xs">({(r.profitPct * 100).toFixed(0)}%)</span>
                    </td>
                    <td
                      className={`overflow-hidden px-3 py-2 text-right text-xs tabular-nums ${stale ? 'text-amber-600 dark:text-amber-400' : 'text-zinc-500 dark:text-zinc-400'}`}
                      title={r.scannedAt !== null ? new Date(r.scannedAt).toLocaleString(locale === 'pt' ? 'pt-BR' : 'en-US') : undefined}
                    >
                      {ageFromMs(r.scannedAt === null ? null : Date.now() - r.scannedAt)}
                    </td>
                  </tr>
                );
              }).flatMap((row, i) => {
                const r = view[i];
                if (openItem !== r.itemId) return [row];
                // card expansível: histórico de 14 dias + gráfico (função da aba Preços)
                return [
                  row,
                  <tr key={`${r.itemId}-history`} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60">
                    <td colSpan={5} className="bg-zinc-50/60 p-4 dark:bg-zinc-900/40" onClick={(e) => e.stopPropagation()}>
                      <HistoryPanel itemId={r.itemId} locale={locale} quality={r.quality} />
                    </td>
                  </tr>,
                ];
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-center text-xs text-zinc-400 dark:text-zinc-600">
        {t(locale, 'rankUniverse').replace('{n}', String(universe))} · {t(locale, 'rankFlipHint')} · {t(locale, 'perUnit')}
      </p>
    </div>
  );
}
