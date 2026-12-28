import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/table';
import { formatDay } from '@/core/shared/dates';
import { money, type Payroll, type Payslip } from '../payroll';

function StateOf({ slip: { missing_days, signed_at, paid_at }, status }: { slip: Payslip; status: Payroll['status'] }) {
  if (missing_days.length > 0) return <><Badge tone="error" icon="warning">Incompleta</Badge><span className="cc-note cc-block">Falta la lista del {missing_days.map(formatDay).join(', ')}</span></>;
  if (status === 'draft') return <Badge tone="info" icon="check">Calculada</Badge>;
  if (status === 'cancelled') return <Badge tone="neutral" icon="close">Cancelada</Badge>;
  if (paid_at) return <Badge tone="success" icon="check">Pagada</Badge>;
  return signed_at ? <Badge tone="info" icon="check">Firmada, por pagar</Badge> : <Badge tone="warning" icon="clock">Por firmar</Badge>;
}

/** What each person is paid, in the order of their names. */
type Props = { payroll: Payroll; canDeduct: (slip: Payslip) => boolean; onDeduct: (slip: Payslip) => void };
export function Payslips({ payroll, canDeduct, onDeduct }: Props) {
  const count = (value?: number | string) => value ?? '–';
  return (
    <section className="cc-card">
      <DataTable
        caption="Cálculo" rows={payroll.employees} rowKey={(one) => one.employee_id} empty={null}
        columns={[
          { key: 'name', header: 'Nombre', cell: (one) => <>{one.id ? <Link href={`/personal/nomina/recibo/${one.id}`}>{one.name}</Link> : one.name}<span className="cc-note cc-block">{one.category}</span></> },
          { key: 'days', header: 'Días', numeric: true, cell: ({ pay }) => count(pay?.full_days) },
          { key: 'half', header: 'Medios', numeric: true, cell: ({ pay }) => count(pay?.half_days) },
          { key: 'extra', header: 'H. extra', numeric: true, cell: ({ pay }) => count(pay?.overtime_hours) },
          { key: 'advances', header: 'Adelantos', numeric: true, cell: (one) => { const amount = one.pay ? money(one.pay.deductions_cents) : '–'; return canDeduct(one) ? <Button variant="tertiary" aria-label={`Descontar ${amount} a ${one.name}. Cambiar`} onClick={() => onDeduct(one)}>{amount}</Button> : amount; } },
          { key: 'net', header: 'A pagar', numeric: true, total: money(payroll.net_cents), cell: ({ pay }) => (pay ? <strong>{money(pay.net_cents)}</strong> : 'Sin calcular') },
          { key: 'state', header: 'Estado', cell: (one) => <StateOf slip={one} status={payroll.status} /> },
        ]}
      />
    </section>
  );
}
