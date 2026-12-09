export function fmt(n: number): string {
  if (!n) return '—';
  return Math.round(n).toLocaleString('pt-BR');
}

/** Idade compacta em minutos/horas/dias — colunas de frescor do scan (Preços, Oportunidades, rotas). */
export function ageFromMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '—';
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${Math.max(1, min)} min`;
  const h = Math.floor(ms / 3_600_000);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}
