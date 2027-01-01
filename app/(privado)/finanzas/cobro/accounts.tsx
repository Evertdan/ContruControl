'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { ExportList } from '@/components/files/export-list';
import { Screen } from '@/components/navigation/screen';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList, useSettled } from '@/components/use-list';
import { formatDay } from '@/core/shared/dates';
import { money } from '../movement-status';
import { permissions } from '@/core/shared/permissions';
import { type ListedAccount, stateOf } from './account';
import { RemindListed } from './remind';

type Totals = Record<'pending' | 'overdue' | 'soon', { count: number; cents: number }>;
const views = [['pending', 'Todas'], ['overdue', 'Vencidas'], ['upcoming', 'Próximas'], ['paid', 'Pagadas'], ['cancelled', 'Canceladas']] as const;
const accounts = (count: number) => (count === 1 ? '1 cuenta' : `${count} cuentas`);
const isOwed = ({ status }: ListedAccount) => status === 'open' || status === 'partial';
const dueText = (one: ListedAccount) => (isOwed(one) ? `${one.due === 'overdue' ? 'venció' : 'vence'} el ${formatDay(one.due_date)}` : formatDay(one.due_date));
/** What is left while it is owed; afterwards, what it was. */
const amount = (one: ListedAccount) => money(isOwed(one) ? one.pending_cents : one.total_cents);
/** What opens a row of a phone: its state, and a paper for what can still wait. */
const mark = (one: ListedAccount) => ({ ...stateOf(one), ...(isOwed(one) && one.due === 'later' && { icon: 'file' as const }) });

/** What the clients owe, the first to be due on top. */
export function Accounts({ project }: { project: string }) {
  const canCollect = Boolean(permissions['income.create'][useMember().organization.role]);
  const [search, setSearch] = useState('');
  const q = useSettled(search.trim());
  const [view, setView] = useState<string>('pending');
  const { status, rows, totals, reload, next } = useList<ListedAccount, Totals>('/api/receivables', { q, view, project_id: project });
  const [reminding, setReminding] = useState<string>();
  const firstOwed = rows?.find(isOwed);
  // Of the whole list: what is here once all of it is, or what the server adds up, which knows no search.
  const whole = !rows ? undefined
    : !next.isLeft ? { count: rows.length, cents: rows.reduce((sum, one) => sum + one.pending_cents, 0) }
    : q ? undefined : view === 'pending' ? totals?.pending : view === 'overdue' ? totals?.overdue : undefined;
  const total = view === 'paid' || view === 'cancelled' ? undefined : whole?.cents;
  const summary = whole && `${accounts(whole.count)} por cobrar${total === undefined ? '' : `, ${money(total)}`}.`;
  return (
    <Screen title="Por cobrar" subtitle={totals && accounts(totals.pending.count)} back="/finanzas" needs="income.read">
      <div className="cc-row">
        {canCollect && <Link className="cc-btn cc-btn--secondary" href="/finanzas/cobro/nueva">Nueva cuenta</Link>}
        {rows && rows.length > 0 && <ExportList type="receivables" title="Cuentas por cobrar" filters={{ q, view, project_id: project }} all={{ view: 'all' }} summary={summary} />}
      </div>
      {totals && (
        <>
          <section className="cc-card cc-hero cc-only-phone" aria-label="Te deben">
            <div>
              <span className="cc-note cc-block">Te deben</span>
              <strong className="cc-flow__total cc-block">{money(totals.pending.cents)}</strong>
              {totals.overdue.cents > 0 && <span className="cc-note cc-block">{money(totals.overdue.cents)} ya vencidos</span>}
            </div>
          </section>
          <div className="cc-only-desktop">
            <dl className="cc-figures">
              {([['Total', totals.pending], ['Vencido', totals.overdue], ['Vence en 7 días', totals.soon]] as const).map(([label, { count, cents }]) => (
                <div key={label} className="cc-card">
                  <dt>{label}</dt>
                  <dd><strong>{money(cents)}</strong><span className="cc-note cc-block">{accounts(count)}</span></dd>
                </div>
              ))}
            </dl>
          </div>
        </>
      )}
      {project && <p>{rows?.[0]?.project_name ? `Solo de ${rows[0].project_name}.` : 'Solo de una obra.'} <Link href="/finanzas/cobro">Ver todas las obras</Link></p>}
      <TextField label="Buscar por cuenta, cliente u obra" type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
      <div className="cc-pills" role="group" aria-label="Cuentas">
        {views.map(([value, label]) => <button key={value} type="button" className="cc-pill" aria-pressed={value === view} onClick={() => setView(value)}>{label}</button>)}
      </div>
      {status === undefined && <LoadingList label="Cargando las cuentas" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar las cuentas" onRetry={reload} />}
      {rows?.length === 0 && (q || project || view !== 'pending' ? <Message title="Ninguna cuenta coincide" detail="Prueba con otra búsqueda o elige otras cuentas." /> : <Message title="Nadie te debe" detail="Una estimación aprobada o un anticipo aparecen aquí." />)}
      {rows && rows.length > 0 && (
        <>
          <div className="cc-only-phone">
            <ul className="cc-links" aria-label="Cuentas por cobrar">
              {rows.map((one) => (
                <li key={one.id}>
                  <Link href={`/finanzas/cobro/${one.id}`}>
                    <span className={`cc-list__icon cc-tone--${mark(one).tone}`}><Icon name={mark(one).icon} size={24} /><span className="cc-hidden">{mark(one).label}</span></span>
                    <span><strong>{one.description}</strong><span className="cc-note cc-block">{one.project_name ?? one.debtor_name} · {dueText(one)}</span></span>
                    <strong>{amount(one)}</strong>
                    <Icon name="chevron" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <section className="cc-card cc-only-desktop">
            <DataTable
              caption="Cuentas" rows={rows} rowKey={(one) => one.id} empty={null}
              columns={[
                { key: 'account', header: 'Cuenta', total: total === undefined ? undefined : 'Total', cell: (one) => <><Link href={`/finanzas/cobro/${one.id}`}>{one.description}</Link>{one.project_name && <span className="cc-note cc-block">{one.project_name}</span>}</> },
                { key: 'debtor', header: 'Cliente', cell: (one) => one.debtor_name },
                { key: 'due', header: 'Vence', cell: (one) => formatDay(one.due_date) },
                { key: 'pending', header: 'Saldo', numeric: true, total: total === undefined ? undefined : money(total), cell: amount },
                { key: 'status', header: 'Estado', cell: (one) => <Badge {...stateOf(one)}>{stateOf(one).label}</Badge> },
                { key: 'action', header: 'Acción', cell: (one) => canCollect && isOwed(one) && <Link href={`/finanzas/cobro/${one.id}/registrar`} aria-label={`Registrar cobro de ${one.description}`}>Registrar cobro</Link> },
              ]}
            />
          </section>
          <LoadMore {...next} />
          {firstOwed && <div className="cc-only-phone"><Button variant="secondary" onClick={() => setReminding(firstOwed.id)}><Icon name="upload" />Recordar por WhatsApp</Button></div>}
          {reminding && <RemindListed id={reminding} onClose={() => setReminding(undefined)} />}
        </>
      )}
    </Screen>
  );
}
