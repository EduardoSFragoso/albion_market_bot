import type { Locale } from '../i18n';
import HistoryPanel from './HistoryPanel';
import FlipPanel from './FlipPanel';

// Aba Preços: histórico de 14 dias em cima e, abaixo, a tabela única de
// rotas (comprar → vender com preços, lucro e frescor do scan) — sem
// tabela por cidade nem seletor de qualidade (rotas usam quality 1).
export default function PricesPanel({ itemId, locale, premium }: { itemId: string; locale: Locale; premium: boolean }) {
  return (
    <div className="space-y-4">
      <HistoryPanel itemId={itemId} locale={locale} />
      <FlipPanel itemId={itemId} locale={locale} premium={premium} />
    </div>
  );
}
