'use client';
import { useState } from 'react';
import { PdfSheet } from '@/components/files/pdf-sheet';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { momentName } from '@/components/offline/describe';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useLoad } from '@/components/use-load';
import { paymentMethods } from '@/core/finance/domain/expense';
import type { Pay } from '@/core/people/domain/payroll';
import { holidays } from '@/core/people/domain/attendance';
import { differenceName, type ReceiptDay, type ReceiptLine } from '@/core/people/domain/receipt';
import { formatDay } from '@/core/shared/dates';
import { beforeTaxes } from '@/core/shared/legends';
import { permissions } from '@/core/shared/permissions';
import { money, type Period, type PeriodStatus, spanOf } from '../../payroll';
import { SignAndPay } from './sign-and-pay';

export type Receipt = Pay & Pick<Period, 'starts_on' | 'ends_on' | 'project_name'> & {
  id: string; period_id: string; period_status: PeriodStatus; name: string; category: string; signed_at: string | null; paid_at: string | null;
  payment: { folio: string; payment_method: 'cash' | 'transfer' } | null; days: ReceiptDay[]; lines: ReceiptLine[];
};
const lineName = (line: ReceiptLine) => {
  const { kind, quantity, rate_cents } = line;
  const rate = money(rate_cents);
  if (kind === 'rest') return 'Descanso semanal';
  if (kind === 'overtime_difference') return differenceName(line);
  if (kind === 'overtime') return `${quantity} h extra × ${rate}`;
  if (kind === 'overtime_double') return `${quantity} h extra al doble × ${rate}`;
  if (kind === 'overtime_triple') return `${quantity} h extra al triple × ${rate}`;
  if (kind === 'holiday') return `${quantity === '1' ? '1 festivo' : `${quantity} festivos`} × ${rate}`;
  if (kind === 'holiday_worked') return `${quantity === '1' ? '1 festivo trabajado' : `${quantity} festivos trabajados`}, el doble × ${rate}`;
  if (kind === 'half') return `${quantity === '1' ? '1 medio día' : `${quantity} medios días`} de ${rate}`;
  return `${quantity === '1' ? '1 día' : `${quantity} días`} × ${rate}`;
};
const fractions = { '1': 'Completo', '0.5': 'Medio', '0': 'Falta' };

/** What a worker is paid for a period. Signed or paid, it only reads. */
export function ReceiptDetail({ id }: { id: string }) {
  const { status, data: receipt, reload } = useLoad<Receipt>(`/api/payroll-items/${id}`);
  const canPay = Boolean(permissions['payroll.write'][useMember().organization.role]);
  const [isPrinting, setIsPrinting] = useState(false);
  return (
    <Screen title={receipt ? `Recibo de ${receipt.name}` : 'Recibo'} subtitle={receipt && spanOf(receipt)} back={receipt ? `/personal/nomina/${receipt.period_id}` : '/personal/nomina'} needs="payroll.read">
      {status === undefined && <LoadingList label="Cargando el recibo" />}
      {status === 404 && <Message title="No encontramos este recibo" detail="Vuelve a la prenómina para elegir otro." />}
      {status !== undefined && status !== 404 && !receipt && <LoadProblem status={status} title="No pudimos cargar el recibo" onRetry={reload} />}
      {receipt && (
        <>
          <State receipt={receipt} />
          <section className="cc-card" aria-labelledby="pay">
            <h2 id="pay">Pago</h2>
            <dl className="cc-facts cc-facts--amounts">
              {receipt.lines.map((line) => <div key={lineName(line)}><dt>{lineName(line)}</dt><dd>{money(line.amount_cents)}</dd></div>)}
              <div><dt>Adelantos</dt><dd>{receipt.deductions_cents > 0 ? `−${money(receipt.deductions_cents)}` : money(0)}</dd></div>
              <div className="cc-facts__total"><dt>Recibe</dt><dd>{money(receipt.net_cents)}</dd></div>
            </dl>
            {receipt.pending_advances_cents > 0 && <p className="cc-note">Le quedan {money(receipt.pending_advances_cents)} de adelantos por descontar.</p>}
          </section>
          {canPay && !receipt.paid_at && receipt.period_status !== 'cancelled' && <SignAndPay receipt={receipt} onChange={reload} />}
          <div className="cc-row"><Button variant="secondary" onClick={() => setIsPrinting(true)}>Recibo en PDF</Button></div>
          {receipt.days.length > 0 && (
            <section className="cc-card">
              <DataTable
                caption="Asistencia" rows={receipt.days} rowKey={(one) => `${one.date} ${one.project_name}`} empty={null}
                columns={[
                  { key: 'date', header: 'Fecha', cell: (one) => formatDay(one.date) },
                  { key: 'project', header: 'Obra', cell: (one) => one.project_name },
                  { key: 'day', header: 'Día', cell: (one) => (one.is_holiday ? holidays : fractions)[one.day_fraction] },
                  { key: 'extra', header: 'H. extra', numeric: true, cell: (one) => (Number(one.overtime_hours) > 0 ? one.overtime_hours : '–') },
                ]}
              />
            </section>
          )}
          <p className="cc-note">{beforeTaxes}</p>
          {isPrinting && <PdfSheet title="Recibo en PDF" address={`/api/payroll-items/${id}/pdf`} gone="No encontramos este recibo." name={`Recibo ${receipt.name} ${receipt.ends_on}`} onClose={() => setIsPrinting(false)} />}
        </>
      )}
    </Screen>
  );
}

function State({ receipt: { period_status, signed_at, paid_at, payment, name } }: { receipt: Receipt }) {
  const [now] = useState(() => new Date());
  if (period_status === 'cancelled') return <Alert tone="neutral">Este periodo se canceló. El recibo ya no es válido.</Alert>;
  if (paid_at) return <Alert tone="success">Pagado, {momentName(paid_at, now)}{payment && `, por ${paymentMethods[payment.payment_method].toLowerCase()}. Salida ${payment.folio}`}.</Alert>;
  if (signed_at) return <Alert tone="info">{name} ya firmó, {momentName(signed_at, now)}. Falta registrar el pago.</Alert>;
  return null;
}
