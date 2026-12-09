import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type { Locale } from '../i18n';
import { t } from '../i18n';

const COLORS = ['#d97706', '#0ea5e9', '#10b981', '#ec4899', '#8b5cf6', '#f43f5e', '#eab308', '#64748b'];

const W = 720, H = 220, PAD = 44;
const DAYS = 14;

/** Passo "redondo" (1/2/2,5/5 × 10^k) mais próximo de maxV/4 — 50k pra faixas ~200k, menor pra itens baratos. */
function niceStep(maxV: number): number {
  const raw = maxV / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) {
    if (m * magnitude >= raw) return m * magnitude;
  }
  return 10 * magnitude;
}

export default function HistoryPanel({ itemId, locale, quality = 1 }: { itemId: string; locale: Locale; quality?: number }) {
  const [hist, setHist] = useState<Awaited<ReturnType<typeof api.history>>['history'] | null>(null);
  const [err, setErr] = useState('');
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [hoverT, setHoverT] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    let alive = true;
    setHist(null); setErr(''); setHidden(new Set()); setHoverT(null);
    api.history(itemId, DAYS, quality)
      .then((d) => alive && setHist(d.history))
      .catch((e) => alive && setErr(String(e.message ?? e)));
    return () => { alive = false; };
  }, [itemId, quality]);

  const series = useMemo(() => {
    if (!hist) return [];
    return hist
      .filter((h) => h.data?.some((d) => d.avg_price > 0))
      .map((h) => ({
        location: h.location,
        points: h.data
          .map((d) => ({ t: Date.parse(d.timestamp), v: d.avg_price, volume: d.item_count }))
          .filter((p) => Number.isFinite(p.t))
          .sort((a, b) => a.t - b.t),
      }));
  }, [hist]);

  if (err) return <p className="py-6 text-center text-sm text-red-600">{t(locale, 'error')}: {err}</p>;
  if (!hist) return <p className="py-6 text-center text-sm text-zinc-500">{t(locale, 'loading')}</p>;
  if (!series.length) return <p className="py-6 text-center text-sm text-zinc-500">{t(locale, 'noData')}</p>;

  const now = Date.now(), ago = now - DAYS * 86_400_000;
  const visible = series.filter((s) => !hidden.has(s.location));
  // Itens raros/caros podem ter o histórico inteiro FORA da janela de 14 dias
  // (último scan antigo). Não descarta esses pontos: a janela se estica até o
  // dado existir — maxV=1 de fallback + polyline vazia era o gráfico "morto".
  const windowStart = ago - 86_400_000;
  const all = visible.flatMap((s) => s.points);
  const tMin = all.length ? Math.min(windowStart, ...all.map((p) => p.t)) : windowStart;
  const tMax = all.length ? Math.max(now, ...all.map((p) => p.t)) : now;
  const newestPoint = all.length ? Math.max(...all.map((p) => p.t)) : null;
  const maxV = all.length ? Math.max(...all.map((p) => p.v)) : 1;
  const step = niceStep(maxV);
  const niceMax = Math.max(Math.ceil(maxV / step) * step, step);
  const ticks: number[] = [];
  for (let v = 0; v <= niceMax + step / 2; v += step) ticks.push(v);

  const x = (t: number) => PAD + ((t - tMin) / (tMax - tMin)) * (W - PAD - 12);
  const y = (v: number) => H - 24 - (v / niceMax) * (H - PAD - 28);

  // rótulos compactos no eixo Y (ex.: 50k / 150k) e cheios no tooltip
  const compactFormatter = new Intl.NumberFormat(locale === 'pt' ? 'pt-BR' : 'en-US', { notation: 'compact', maximumFractionDigits: 1 });
  const fullFormatter = new Intl.NumberFormat(locale === 'pt' ? 'pt-BR' : 'en-US', { maximumFractionDigits: 0 });
  const dateFormatter = new Intl.DateTimeFormat(locale === 'pt' ? 'pt-BR' : 'en-US', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

  const onMove = (event: React.MouseEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const svgX = ((event.clientX - rect.left) / rect.width) * W;
    let best: number | null = null;
    let bestDist = Infinity;
    for (const s of visible) {
      for (const p of s.points) {
        const dist = Math.abs(x(p.t) - svgX);
        if (dist < bestDist) { bestDist = dist; best = p.t; }
      }
    }
    setHoverT(best);
  };

  const hoverRows = hoverT === null ? [] : visible.map((s) => ({ s, p: s.points.find((pt) => pt.t === hoverT) })).filter((r): r is typeof r & { p: NonNullable<typeof r.p> } => !!r.p);
  const hoverX = hoverT === null ? 0 : x(hoverT);

  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
          {t(locale, 'historyAvg')} {DAYS} {t(locale, 'days')})
        </span>
        {newestPoint !== null && now - newestPoint > 2 * 86_400_000 && (
          <span className="text-xs text-amber-600 dark:text-amber-400">
            ⚠️ {t(locale, 'historyStale').replace('{date}', dateFormatter.format(newestPoint))}
          </span>
        )}
        {series.map((s, i) => {
          const off = hidden.has(s.location);
          return (
            <button
              key={s.location}
              onClick={() => setHidden((h) => {
                const next = new Set(h);
                if (next.has(s.location)) next.delete(s.location); else next.add(s.location);
                // não deixa desligar tudo: mantém pelo menos uma série visível
                if (next.size === series.length) return h;
                return next;
              })}
              className={`flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs ring-1 transition ${
                off
                  ? 'text-zinc-400 line-through ring-transparent opacity-50 dark:text-zinc-600'
                  : 'text-zinc-600 ring-zinc-200 hover:bg-zinc-100 dark:text-zinc-300 dark:ring-zinc-700 dark:hover:bg-zinc-800'
              }`}
            >
              <span className="h-2 w-2 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
              {s.location}
            </button>
          );
        })}
      </div>
      <div className="relative">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="w-full"
          onMouseMove={onMove}
          onMouseLeave={() => setHoverT(null)}
        >
          {ticks.map((v) => (
            <g key={v}>
              <line x1={PAD} x2={W - 12} y1={y(v)} y2={y(v)} stroke="currentColor" className="text-zinc-200 dark:text-zinc-800" strokeWidth="1" />
              <text x={PAD - 4} y={y(v) + 3.5} textAnchor="end" className="fill-zinc-400 text-[10px] tabular-nums dark:fill-zinc-500">
                {compactFormatter.format(v)}
              </text>
            </g>
          ))}
          <text x={PAD} y={H - 8} className="fill-zinc-400 text-[10px] dark:fill-zinc-500">
            {tMin < ago ? dateFormatter.format(tMin) : t(locale, 'daysAgo').replace('{n}', String(DAYS))}
          </text>
          <text x={W - 12} y={H - 8} textAnchor="end" className="fill-zinc-400 text-[10px] dark:fill-zinc-500">{t(locale, 'today')}</text>
          {visible.map((s) => {
            const i = series.indexOf(s);
            const pts = s.points.map((p) => `${x(p.t)},${y(p.v)}`).join(' ');
            return <polyline key={s.location} points={pts} fill="none" stroke={COLORS[i % COLORS.length]} strokeWidth="2" strokeLinejoin="round" />;
          })}
          {hoverT !== null && (
            <g>
              <line x1={hoverX} x2={hoverX} y1={y(0)} y2={y(niceMax)} stroke="currentColor" className="text-zinc-300 dark:text-zinc-600" strokeWidth="1" strokeDasharray="3 3" />
              {hoverRows.map(({ s, p }) => (
                <circle key={s.location} cx={x(p.t)} cy={y(p.v)} r="3.5" fill={COLORS[series.indexOf(s) % COLORS.length]} />
              ))}
            </g>
          )}
        </svg>
        {hoverT !== null && hoverRows.length > 0 && (
          <div
            className="pointer-events-none absolute top-1 z-10 min-w-[140px] rounded-md border border-zinc-200 bg-white/95 p-2 text-xs shadow-md dark:border-zinc-700 dark:bg-zinc-900/95"
            style={{ left: `min(max(${((hoverX / W) * 100).toFixed(2)}% - 70px, 0px), calc(100% - 150px))` }}
          >
            <p className="mb-1 text-zinc-500 dark:text-zinc-400">{dateFormatter.format(hoverT)}</p>
            {hoverRows.map(({ s, p }) => (
              <p key={s.location} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-300">
                  <span className="h-2 w-2 rounded-full" style={{ background: COLORS[series.indexOf(s) % COLORS.length] }} />
                  {s.location}
                </span>
                <span className="tabular-nums font-semibold text-zinc-800 dark:text-zinc-100">{fullFormatter.format(p.v)}</span>
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
