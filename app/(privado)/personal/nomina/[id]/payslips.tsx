import Link from 'next/link';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { DataTable } from '@/components/ui/table';
import { workedHolidays } from '@/core/people/domain/attendance';
import { differenceName } from '@/core/people/domain/receipt';
import { formatDay } from '@/core/shared/dates';
import { initials } from '../../worker';
import { money, type Payroll, type Payslip } from '../payroll';

function StateOf({ slip: { missing_days, signed_at, paid_at }, status }: { slip: Payslip; status: Payroll['status'] }) {
  if (missing_days.length > 0) return <><Badge tone="error" icon="warning">Incompleta</Badge><span className="cc-note cc-block">Falta la lista del {missing_days.map(formatDay).join(', ')}</span></>;
  if (status === 'draft') return <Badge tone="info" icon="check">Calculada</Badge>;
  if (status === 'cancelled') return <Badge tone="neutral" icon="close">Cancelada</Badge>;
  if (paid_at) return <Badge tone="success" icon="check">Pagada</Badge>;
  return signed_at ? <Badge tone="info" icon="check">Firmada, por pagar</Badge> : <Badge tone="warning" icon="clock">Por firmar</Badge>;
}

/** `1 festivo, 1 festivo trabajado`. */
const holidaysOf = ({ holidays }: Payslip) => {
  const [unworked, worked] = [Number(holidays?.unworked ?? 0), Number(holidays?.worked ?? 0)];
  return [unworked > 0 && (unworked === 1 ? '1 festivo' : `${unworked} festivos`), worked > 0 && workedHolidays(String(worked)).toLowerCase()].filter((part) => part !== false);
};

/** `12 días, 1 medio, 1 festivo, 6 h extra`. */
function workedOf(slip: Payslip, { full_days, half_days, overtime_hours }: NonNullable<Payslip['pay']>) {
  const parts = [full_days === 1 ? '1 día' : `${full_days} días`];
  if (half_days > 0) parts.push(half_days === 1 ? '1 medio' : `${half_days} medios`);
  parts.push(...holidaysOf(slip));
  if (Number(overtime_hours) > 0) parts.push(`${overtime_hours} h extra`);
  return parts.join(', ');
}

/** The Sundays worked and, only in a draft, what it adds to days that were already paid and what stays of the advances for the next pay. */
const notesOf = ({ differences = [], sundays, pay }: Payslip) => (
  <>
    {differences.map((one) => <span key={differenceName(one)} className="cc-note cc-block">{differenceName(one)}: {money(one.amount_cents)}</span>)}
    {sundays && <span className="cc-note cc-block">Trabajó en domingo: {sundays.map(formatDay).join(', ')}</span>}
    {pay && pay.pending_advances_cents > 0 && <span className="cc-note cc-block">Le quedan {money(pay.pending_advances_cents)} de adelantos por descontar</span>}
  </>
);

/** What each person is paid, in the order of their names. */
type Props = { payroll: Payroll; canDeduct: (slip: Payslip) => boolean; onDeduct: (slip: Payslip) => void };
export function Payslips({ payroll, canDeduct, onDeduct }: Props) {
  // Without a day in a list there is nothing to count: «Falta» only where a list is missing.
  const count = ({ pay, missing_days }: Payslip, what: 'full_days' | 'half_days' | 'overtime_hours') => pay?.[what] ?? (missing_days.length > 0 ? 'Falta' : '–');
  const advanceOf = (one: Payslip) => {
    const amount = one.pay ? money(one.pay.deductions_cents) : '–';
    return canDeduct(one) ? <Button variant="tertiary" aria-label={`Descontar ${amount} a ${one.name}. Cambiar`} onClick={() => onDeduct(one)}>{amount}</Button> : amount;
  };
  const line = (one: Payslip, more?: ReactNode) => (
    <>
      <span className="cc-avatar" aria-hidden="true">{initials(one.name)}</span>
      <span className="cc-grow">
        <strong className="cc-block">{one.name}</strong>
        <span className="cc-note cc-block">{one.pay ? workedOf(one, one.pay) : one.category}</span>
        {notesOf(one)}
        <StateOf slip={one} status={payroll.status} />
        {more}
      </span>
      <strong>{one.pay ? money(one.pay.net_cents) : 'Sin calcular'}</strong>
    </>
  );
  const hasHolidays = payroll.employees.some(({ holidays }) => holidays);
  // Once closed, each person has a receipt to open. A draft has none yet.
  const hasReceipts = payroll.employees.every(({ id }) => id);
  return (
    <>
    <div className="cc-only-phone">
      {hasReceipts ? (
        <ul className="cc-links" aria-label="Personas">
          {payroll.employees.map((one) => <li key={one.employee_id}><Link href={`/personal/nomina/recibo/${one.id}`}>{line(one)}<Icon name="chevron" /></Link></li>)}
        </ul>
      ) : (
        <section className="cc-card cc-list">
          <ul aria-label="Personas">
            {payroll.employees.map((one) => (
              <li key={one.employee_id}>
                {line(one, (canDeduct(one) || (one.pay?.deductions_cents ?? 0) > 0) && <span className="cc-note cc-block">Adelantos {advanceOf(one)}</span>)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
    <div className="cc-only-desktop">
      <section className="cc-card">
        <DataTable
          caption="Cálculo" rows={payroll.employees} rowKey={(one) => one.employee_id} empty={null}
          columns={[
            { key: 'name', header: 'Nombre', cell: (one) => <>{one.id ? <Link href={`/personal/nomina/recibo/${one.id}`}>{one.name}</Link> : one.name}<span className="cc-note cc-block">{one.category}</span>{notesOf(one)}</> },
            { key: 'days', header: 'Días', numeric: true, cell: (one) => count(one, 'full_days') },
            { key: 'half', header: 'Medios', numeric: true, cell: (one) => count(one, 'half_days') },
            ...(hasHolidays ? [{ key: 'holidays', header: 'Festivos', cell: (one: Payslip) => holidaysOf(one).join(', ').replace(/^m/, 'M') || '–' }] : []),
            { key: 'extra', header: 'H. extra', numeric: true, cell: (one) => count(one, 'overtime_hours') },
            { key: 'advances', header: 'Adelantos', numeric: true, cell: advanceOf },
            { key: 'net', header: 'A pagar', numeric: true, total: money(payroll.net_cents), cell: ({ pay }) => (pay ? <strong>{money(pay.net_cents)}</strong> : 'Sin calcular') },
            { key: 'state', header: 'Estado', cell: (one) => <StateOf slip={one} status={payroll.status} /> },
          ]}
        />
      </section>
    </div>
    </>
  );
}
