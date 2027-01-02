'use client';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList } from '@/components/use-list';
import { formatDay } from '@/core/shared/dates';
import { type ListedAccount, stateOf } from '../../finanzas/cobro/account';
import { money } from '../../finanzas/movement-status';
import { List } from './summary';

/** What makes up the `pending` of a client. The list of accounts is searched by name, so those of another one are left out here. */
export function ClientAccounts({ client: { id, name }, pending }: { client: { id: string; name: string }; pending: number }) {
  const { status, rows: found, reload, next } = useList<ListedAccount>('/api/receivables', { q: name.slice(0, 100), view: 'pending' });
  if (status === undefined && !found) return <LoadingList label="Cargando sus cuentas" />;
  if (!found) return <LoadProblem status={status ?? 0} title="No pudimos cargar sus cuentas" onRetry={reload} />;
  const rows = found.filter(({ client_id }) => client_id === id);
  // An account keeps the name that the client had when it was made, so an old one may not be found.
  const isShort = !next.isLeft && rows.reduce((sum, one) => sum + one.pending_cents, 0) < pending;
  const open = ({ id: account }: ListedAccount) => `/finanzas/cobro/${account}`;
  const badge = (one: ListedAccount) => <Badge {...stateOf(one)}>{stateOf(one).label}</Badge>;
  return (
    <>
      <List
        id="accounts" title="Cuentas por cobrar" empty="No encontramos sus cuentas con su nombre actual."
        more={isShort && <>Falta alguna cuenta en esta lista. <Link href="/finanzas/cobro">Ver todas las cuentas</Link></>}
        rows={rows.map((one) => ({ key: one.id, href: open(one), icon: 'receipt', name: one.description, detail: [one.project_name, `${one.due === 'overdue' ? 'venció' : 'vence'} el ${formatDay(one.due_date)}`].filter(Boolean).join(' · '), badge: badge(one), amount: money(one.pending_cents) }))}
      >
        <DataTable
          caption="Cuentas por cobrar del cliente" rows={rows} rowKey={(one) => one.id} empty={null}
          columns={[
            { key: 'account', header: 'Cuenta', cell: (one) => <><Link className="cc-breaks" href={open(one)}>{one.description}</Link>{one.project_name && <span className="cc-note cc-block">{one.project_name}</span>}</> },
            { key: 'due', header: 'Vence', cell: (one) => formatDay(one.due_date) },
            { key: 'pending', header: 'Saldo', numeric: true, cell: (one) => money(one.pending_cents) },
            { key: 'status', header: 'Estado', cell: badge },
          ]}
        />
      </List>
      <LoadMore {...next} />
    </>
  );
}
