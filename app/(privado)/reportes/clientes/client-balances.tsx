'use client';
import Link from 'next/link';
import { useState } from 'react';
import { ExportList } from '@/components/files/export-list';
import { Screen } from '@/components/navigation/screen';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useLoad } from '@/components/use-load';
import { money } from '../../finanzas/movement-status';
import { Statement } from './statement';

type Balance = { id: string; name: string; projects: number; contract_cents: number; collected_cents: number; withheld_cents: number; pending_cents: number };

/** What each client agreed, paid and owes, and their account to send it. */
export function ClientBalances() {
  const { status, data, reload } = useLoad<{ data: Balance[] }>('/api/reports/clients');
  const [chosen, setChosen] = useState<Balance>();
  const send = (one: Balance) => <Button variant="tertiary" aria-label={`Enviar estado de cuenta de ${one.name}`} onClick={() => setChosen(one)}>Enviar</Button>;
  const summary = data && `${data.data.length === 1 ? '1 cliente' : `${data.data.length} clientes`}, ${money(data.data.reduce((sum, one) => sum + one.pending_cents, 0))} por cobrar.`;
  const isWithheld = data?.data.some(({ withheld_cents }) => withheld_cents > 0);
  return (
    <Screen title="Por cliente" subtitle="Con el IVA de cada obra" back="/reportes" needs="project.read_costs">
      {status === undefined && !data && <LoadingList label="Cargando el reporte" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar el reporte" onRetry={reload} />}
      {data && data.data.length > 0 && <div className="cc-row"><ExportList type="client_balances" title="Saldos por cliente" summary={summary} /></div>}
      {data && data.data.length > 0 && (
        <div className="cc-only-phone">
          <section className="cc-card cc-list cc-list--plain">
            <ul aria-label="Saldos por cliente">
              {data.data.map((one) => (
                <li key={one.id}>
                  <Icon name="user" size={24} />
                  <span>
                    <Link href={`/clientes/${one.id}`}><strong>{one.name}</strong></Link>
                    <small>Contratado {money(one.contract_cents)}</small>
                    <small>Cobrado {money(one.collected_cents)}</small>
                    {one.withheld_cents > 0 && <small>ISR retenido {money(one.withheld_cents)}</small>}
                    <strong>Por cobrar {money(one.pending_cents)}</strong>
                  </span>
                  {send(one)}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
      {data && data.data.length > 0 && (
        <section className="cc-card cc-only-desktop">
          <DataTable
            caption="Contratado, cobrado y saldo de cada cliente" rows={data.data} rowKey={({ id }) => id} empty={null}
            columns={[
              { key: 'name', header: 'Cliente', cell: ({ id, name }) => <Link href={`/clientes/${id}`}>{name}</Link> },
              { key: 'projects', header: 'Obras', numeric: true, cell: (one) => one.projects },
              { key: 'contract', header: 'Contratado', numeric: true, cell: (one) => money(one.contract_cents) },
              { key: 'collected', header: 'Cobrado', numeric: true, cell: (one) => money(one.collected_cents) },
              ...(isWithheld ? [{ key: 'withheld', header: 'ISR retenido', numeric: true, cell: (one: Balance) => money(one.withheld_cents) }] : []),
              { key: 'pending', header: 'Por cobrar', numeric: true, cell: (one) => money(one.pending_cents) },
              { key: 'action', header: 'Estado de cuenta', cell: send },
            ]}
          />
        </section>
      )}
      {data && data.data.length === 0 && <Message title="Aún no hay clientes con obras o cobros" detail="Aquí verás cuánto contrató, pagó y debe cada uno." />}
      {data && data.data.length > 0 && <p className="cc-note">«Por cobrar» es lo que ya tiene una cuenta, no lo que falta por estimar.</p>}
      {chosen && <Statement client={chosen} onClose={() => setChosen(undefined)} />}
    </Screen>
  );
}
