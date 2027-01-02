'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Icon, type IconName } from '@/components/ui/icon';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import type { useLoad } from '@/components/use-load';
import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import { toPercent } from '@/core/shared/percent';
import { type QuoteStatus, StatusBadge as QuoteBadge } from '../../cotizaciones/quote-status';
import { type ProjectStatus, StatusBadge } from '../../proyectos/project-status';

export type Money = {
  client_since: string; contract_cents: number; collected_cents: number; withheld_cents: number; pending_cents: number; overdue_cents: number; next_due_date: string | null;
  projects: { id: string; name: string; status: ProjectStatus; physical_progress: string | null; financial_progress: string; is_out_of_step: boolean }[];
  quotes: { id: string; folio: string | null; project_name: string; issued_on: string | null; status: QuoteStatus; total_cents: number }[];
  payments: { occurred_on: string; description: string; total_cents: number }[];
};
const latest = 20;
const money = (cents: number) => formatMxn(BigInt(cents));
const percent = (value: string) => `${Math.round(Number(toPercent(value)))}%`;
const executed = (value: string | null) => (value === null ? 'Sin presupuesto' : percent(value));

/** `accounts` opens what is owed. `children` goes beside the lists on a desktop and after them on a phone, also when they cannot be loaded.
 * The contract has no VAT and what is owed has the one of its project, so each amount says it. */
export function ClientSummary({ summary: { status, data, reload }, accounts, children }: { summary: ReturnType<typeof useLoad<Money>>; accounts: ReactNode; children: ReactNode }) {
  const beside = (lists: ReactNode) => <div className="cc-followed"><div>{lists}</div><div>{children}</div></div>;
  if (status === undefined && !data) return beside(<LoadingList label="Cargando sus obras y pagos" />);
  if (!data) return beside(<LoadProblem status={status ?? 0} title="No pudimos cargar sus obras y pagos" onRetry={reload} />);
  const { contract_cents, collected_cents, withheld_cents, pending_cents, overdue_cents, next_due_date, projects, quotes, payments } = data;
  const share = contract_cents > 0 ? `${Math.floor(((collected_cents + withheld_cents) / contract_cents) * 100)}% del contrato, sin IVA` : 'Sin IVA';
  const due = next_due_date ? `Con el IVA de cada obra, ${overdue_cents > 0 ? 'venció' : 'vence'} el ${formatDay(next_due_date)}` : 'Con el IVA de cada obra';
  const overdue = overdue_cents > 0 && <Badge tone="error" icon="warning">{money(overdue_cents)} vencidos</Badge>;
  return (
    <>
      <section className="cc-card" aria-label="Importes">
        <dl className="cc-facts cc-money">
          <div><dt>Contratado</dt><dd>{money(contract_cents)}<small className="cc-note cc-only-desktop">Sin IVA</small></dd></div>
          <div><dt>Cobrado</dt><dd>{money(collected_cents)}<small className="cc-note cc-only-desktop">{share}</small></dd></div>
          <div><dt>Por cobrar hoy</dt><dd>{money(pending_cents)}<small className="cc-note cc-only-desktop">{overdue || due}</small></dd></div>
        </dl>
        {withheld_cents > 0 && <p className="cc-note">ISR retenido: {money(withheld_cents)}. No es dinero recibido ni falta por cobrar.</p>}
        <div className="cc-only-phone">
          <p className="cc-note">Contrato y cobrado sin IVA. Por cobrar {due.replace('Con', 'con')}.</p>
          {overdue && <p>{overdue}</p>}
        </div>
      </section>
      {beside(
        <>
          {accounts}
          <List
            id="works" title="Obras" empty="Aún no tiene obras."
            rows={projects.map((one) => ({ key: one.id, href: `/proyectos/${one.id}`, icon: 'building', name: one.name, detail: one.physical_progress === null ? 'Sin presupuesto' : `${percent(one.physical_progress)} ejecutado`, badge: <StatusBadge status={one.status} isOutOfStep={one.is_out_of_step} /> }))}
          >
            <DataTable
              caption="Obras del cliente" rows={projects} rowKey={(one) => one.id} empty={null}
              columns={[
                { key: 'name', header: 'Obra', cell: (one) => <Link className="cc-breaks" href={`/proyectos/${one.id}`}>{one.name}</Link> },
                { key: 'done', header: 'Ejecutado', numeric: true, cell: (one) => executed(one.physical_progress) },
                { key: 'collected', header: 'Cobrado', numeric: true, cell: (one) => percent(one.financial_progress) },
                { key: 'status', header: 'Estado', cell: (one) => <StatusBadge status={one.status} isOutOfStep={one.is_out_of_step} /> },
              ]}
            />
          </List>
          <List
            id="quotes" title="Cotizaciones" empty="Aún no tiene cotizaciones." more={quotes.length === latest && 'Aparecen las 20 más recientes.'}
            rows={quotes.map((one) => ({ key: one.id, href: `/cotizaciones/${one.id}`, icon: 'file', name: one.folio ?? 'Borrador', detail: one.issued_on ? formatDay(one.issued_on) : 'Sin enviar', badge: <QuoteBadge status={one.status} />, amount: money(one.total_cents) }))}
          >
            <DataTable
              caption="Cotizaciones del cliente" rows={quotes} rowKey={(one) => one.id} empty={null}
              columns={[
                { key: 'folio', header: 'Folio', cell: (one) => <Link href={`/cotizaciones/${one.id}`}>{one.folio ?? 'Borrador'}</Link> },
                { key: 'name', header: 'Concepto', cell: (one) => <span className="cc-breaks">{one.project_name}</span> },
                { key: 'total', header: 'Total', numeric: true, cell: (one) => money(one.total_cents) },
                { key: 'status', header: 'Estado', cell: (one) => <QuoteBadge status={one.status} /> },
              ]}
            />
          </List>
          <List
            id="payments" title="Pagos" empty="Aún no hay pagos." more={payments.length === latest && 'Aparecen los 20 más recientes.'}
            rows={payments.map((one, place) => ({ key: String(place), icon: 'wallet', name: one.description, detail: formatDay(one.occurred_on), amount: money(one.total_cents) }))}
          >
            <DataTable
              caption="Pagos del cliente" rows={payments.map((one, place) => ({ ...one, place }))} rowKey={(one) => String(one.place)} empty={null}
              columns={[
                { key: 'day', header: 'Fecha', cell: (one) => formatDay(one.occurred_on) },
                { key: 'what', header: 'Concepto', cell: (one) => <span className="cc-breaks">{one.description}</span> },
                { key: 'total', header: 'Importe', numeric: true, cell: (one) => money(one.total_cents) },
              ]}
            />
          </List>
        </>,
      )}
    </>
  );
}

type Row = { key: string; href?: string; icon: IconName; name: string; detail: string; badge?: ReactNode; amount?: string };
/** One card: rows on a phone, the table of `children` on a desktop. */
export function List({ id, title, rows, empty, more, children }: { id: string; title: string; rows: Row[]; empty: string; more?: ReactNode; children: ReactNode }) {
  return (
    <section className="cc-card cc-list cc-work" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {rows.length === 0 && <p className="cc-note cc-list__empty">{empty}</p>}
      {rows.length > 0 && (
        <>
          <div className="cc-only-phone">
            <ul className="cc-links">
              {rows.map(({ key, href, icon, name, detail, badge, amount }) => {
                const inside = (
                  <>
                    <span className="cc-list__icon cc-tone--neutral"><Icon name={icon} size={24} /></span>
                    <span className="cc-breaks"><strong>{name}</strong><span className="cc-note">{detail}</span>{amount && badge}</span>
                    {amount ? <strong>{amount}</strong> : badge}
                  </>
                );
                return <li key={key}>{href ? <Link href={href} prefetch={false}>{inside}<Icon name="chevron" /></Link> : <div className="cc-links__still">{inside}</div>}</li>;
              })}
            </ul>
          </div>
          <div className="cc-only-desktop">{children}</div>
        </>
      )}
      {more && <p className="cc-note cc-list__empty">{more}</p>}
    </section>
  );
}
