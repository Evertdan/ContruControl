'use client';
import { Badge } from '@/components/ui/badge';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { type Column, DataTable } from '@/components/ui/table';
import { useLoad } from '@/components/use-load';
import { money } from '../../finanzas/movement-status';
import { useDay } from './subscription';

export type Payment = { id: string; subtotal_cents: number; tax_cents: number; total_cents: number; paid_at: string; period_starts_at: string; period_ends_at: string };

/** What was charged. The server only keeps what the provider confirmed, so all of them are paid. */
export function Payments() {
  const { status, data, reload } = useLoad<{ items: Payment[] }>('/api/settings/subscription/payments');
  const dayOf = useDay();
  const columns: Column<Payment>[] = [
    { key: 'paid', header: 'Fecha', cell: ({ paid_at }) => <strong>{dayOf(paid_at)}</strong> },
    { key: 'period', header: 'Periodo', cell: ({ period_starts_at, period_ends_at }) => `${dayOf(period_starts_at)} al ${dayOf(period_ends_at)}` },
    { key: 'subtotal', header: 'Sin IVA', numeric: true, cell: ({ subtotal_cents }) => money(subtotal_cents) },
    { key: 'tax', header: 'IVA', numeric: true, cell: ({ tax_cents }) => money(tax_cents) },
    { key: 'total', header: 'Total', numeric: true, cell: ({ total_cents }) => money(total_cents) },
    { key: 'state', header: 'Estado', cell: () => <Badge tone="success" icon="check">Pagado</Badge> },
  ];
  return (
    <section className="cc-card cc-section" aria-labelledby="payments">
      <h2 id="payments">Pagos</h2>
      {status === undefined && !data && <LoadingList label="Cargando tus pagos" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar tus pagos" onRetry={reload} />}
      {data && <DataTable caption="Pagos de tu plan" columns={columns} rows={data.items} rowKey={({ id }) => id} empty={<p className="cc-note">Aún no hay pagos. Aquí verás cada cobro confirmado.</p>} />}
    </section>
  );
}
