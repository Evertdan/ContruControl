'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList } from '@/components/use-list';
import { permissions } from '@/core/shared/permissions';
import { ChoosePeriod } from './choose-period';
import { money, type Period, spanOf, statuses, whereOf } from './payroll';

type Listed = Period & { /** A draft has no total yet. */ people: number | null; net_cents: number | null };
const filters = [['', 'Todas'], ['draft', 'Por cerrar'], ['closed', 'Por pagar'], ['paid', 'Pagadas']] as const;

export function Periods() {
  const router = useRouter();
  const canWrite = Boolean(permissions['payroll.write'][useMember().organization.role]);
  const [state, setState] = useState('');
  const [isOpening, setIsOpening] = useState(false);
  const { status, rows, reload, next } = useList<Listed>('/api/payroll-periods', { status: state });
  const open = canWrite && <Button onClick={() => setIsOpening(true)}>Nueva prenómina</Button>;
  return (
    <Screen title="Prenómina" back="/personal" needs="payroll.read" footer={open || undefined} action={open}>
      <div className="cc-pills" role="group" aria-label="Estado">
        {filters.map(([value, label]) => <button key={value} type="button" className="cc-pill" aria-pressed={value === state} onClick={() => setState(value)}>{label}</button>)}
      </div>
      {status === undefined && <LoadingList label="Cargando las prenóminas" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar las prenóminas" onRetry={reload} />}
      {rows?.length === 0 && (state ? <Message title="No hay prenóminas en este estado" detail="Elige otro para ver las demás." /> : <Message title="Aún no hay prenóminas" detail={canWrite ? 'Elige las fechas y calculamos el pago con el pase de lista.' : 'Aquí verás las de tus obras.'} />)}
      {rows && rows.length > 0 && (
        <section className="cc-card">
          <DataTable
            caption="Periodos" rows={rows} rowKey={(one) => one.id} empty={null}
            columns={[
              { key: 'span', header: 'Periodo', cell: (one) => <Link href={`/personal/nomina/${one.id}`}>{spanOf(one)}</Link> },
              { key: 'where', header: 'Obra', cell: whereOf },
              { key: 'people', header: 'Personas', numeric: true, cell: (one) => one.people ?? '–' },
              { key: 'net', header: 'Total', numeric: true, cell: (one) => (one.net_cents === null ? '–' : money(one.net_cents)) },
              { key: 'status', header: 'Estado', cell: ({ status: own }) => <Badge {...statuses[own]}>{statuses[own].label}</Badge> },
            ]}
          />
        </section>
      )}
      <LoadMore {...next} />
      <p className="cc-note">Es un control interno. No sustituye el recibo fiscal CFDI de nómina.</p>
      {isOpening && <ChoosePeriod onClose={() => setIsOpening(false)} onDone={({ id }) => router.push(`/personal/nomina/${id}`)} />}
    </Screen>
  );
}
