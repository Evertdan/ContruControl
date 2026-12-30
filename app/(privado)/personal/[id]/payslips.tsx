'use client';
import Link from 'next/link';
import { useMember } from '@/components/navigation/member';
import { Badge } from '@/components/ui/badge';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList } from '@/components/use-list';
import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import { spanOf } from '../nomina/payroll';

type Payslip = { id: string; starts_on: string; ends_on: string; net_cents: number; paid_on: string | null; is_signed: boolean };

/** What each closed period pays this worker. Only for who sees the payroll. */
export function Payslips({ id }: { id: string }) {
  const { organization: { role } } = useMember();
  const { rows, status, reload, next } = useList<Payslip>(`/api/employees/${id}/payslips`, {});
  if (!rows) return status === undefined ? <LoadingList label="Cargando sus recibos" /> : <LoadProblem status={status} title="No pudimos cargar sus recibos" onRetry={reload} />;
  return (
    <section className="cc-card cc-section" aria-label="Recibos">
      <DataTable
        caption="Recibos" rows={rows} rowKey={(one) => one.id} empty={<><h2>Recibos</h2><p className="cc-note">{role === 'manager' ? 'No hay recibos de tus obras.' : 'Aún no tiene recibos.'}</p></>}
        columns={[
          { key: 'span', header: 'Periodo', cell: (one) => <Link href={`/personal/nomina/recibo/${one.id}`}>{spanOf(one)}</Link> },
          { key: 'net', header: 'Importe', numeric: true, cell: (one) => formatMxn(BigInt(one.net_cents)) },
          { key: 'paid', header: 'Pagado', cell: (one) => (one.paid_on ? formatDay(one.paid_on) : 'Pendiente') },
          { key: 'signed', header: 'Firma', cell: (one) => (one.is_signed ? <Badge tone="success" icon="check">Firmado</Badge> : <Badge tone="warning" icon="clock">Por firmar</Badge>) },
        ]}
      />
      <LoadMore {...next} />
    </section>
  );
}
