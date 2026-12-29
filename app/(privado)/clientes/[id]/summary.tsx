'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useLoad } from '@/components/use-load';
import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import { type QuoteStatus, StatusBadge as QuoteBadge } from '../../cotizaciones/quote-status';
import { type ProjectStatus, StatusBadge } from '../../proyectos/project-status';

type Money = {
  client_since: string; contract_cents: number; collected_cents: number; pending_cents: number; overdue_cents: number; next_due_date: string | null;
  projects: { id: string; name: string; status: ProjectStatus; physical_progress: string | null; financial_progress: string; is_out_of_step: boolean }[];
  quotes: { id: string; folio: string | null; project_name: string; issued_on: string | null; status: QuoteStatus; total_cents: number }[];
  payments: { occurred_on: string; description: string; total_cents: number }[];
};
const latest = 20;
const money = (cents: number) => formatMxn(BigInt(cents));

/** `children` goes beside the lists on a desktop and after them on a phone, also when they cannot be loaded.
 * Their works, quotes and payments. The contract has no VAT and what is owed does, so each amount says it. */
export function ClientSummary({ id, children }: { id: string; children: ReactNode }) {
  const { status, data, reload } = useLoad<Money>(`/api/clients/${id}/summary`);
  if (status === undefined && !data) return <><LoadingList label="Cargando sus obras y pagos" />{children}</>;
  if (!data) return <><LoadProblem status={status ?? 0} title="No pudimos cargar sus obras y pagos" onRetry={reload} />{children}</>;
  const { contract_cents, collected_cents, pending_cents, overdue_cents, next_due_date, projects, quotes, payments } = data;
  const share = contract_cents > 0 ? `${Math.floor((collected_cents / contract_cents) * 100)}% del contrato, sin IVA` : 'Sin IVA';
  const due = overdue_cents > 0 ? <Badge tone="error" icon="warning">{money(overdue_cents)} vencidos</Badge> : next_due_date ? `Con IVA, vence el ${formatDay(next_due_date)}` : 'Con IVA';
  return (
    <>
      <p className="cc-note">Cliente desde el {formatDay(data.client_since)}</p>
      <dl className="cc-figures">
        <div className="cc-card"><dt>Contratado</dt><dd>{money(contract_cents)}<small className="cc-note cc-block">Sin IVA</small></dd></div>
        <div className="cc-card"><dt>Cobrado</dt><dd>{money(collected_cents)}<small className="cc-note cc-block">{share}</small></dd></div>
        <div className="cc-card"><dt>Por cobrar hoy</dt><dd>{money(pending_cents)}<small className="cc-note cc-block">{due}</small></dd></div>
      </dl>
      <div className="cc-company">
        <div className="cc-company__main">
          <section className="cc-section" aria-labelledby="works">
            <h2 id="works">Obras</h2>
            <DataTable
              caption="Obras del cliente" rows={projects} rowKey={(one) => one.id} empty={<p className="cc-note">Aún no tiene obras.</p>}
              columns={[
                { key: 'name', header: 'Obra', cell: (one) => <Link href={`/proyectos/${one.id}`}>{one.name}</Link> },
                { key: 'done', header: 'Ejecutado', cell: (one) => <Progress label={`Ejecutado de ${one.name}`} tone="done" value={one.physical_progress} isLabelHidden /> },
                { key: 'collected', header: 'Cobrado', cell: (one) => <Progress label={`Cobrado de ${one.name}`} tone="collected" value={one.financial_progress} isLabelHidden /> },
                { key: 'status', header: 'Estado', cell: (one) => <StatusBadge status={one.status} isOutOfStep={one.is_out_of_step} /> },
              ]}
            />
          </section>
          <section className="cc-section" aria-labelledby="quotes">
            <h2 id="quotes">Cotizaciones</h2>
            <DataTable
              caption="Cotizaciones del cliente" rows={quotes} rowKey={(one) => one.id} empty={<p className="cc-note">Aún no tiene cotizaciones.</p>}
              columns={[
                { key: 'folio', header: 'Folio', cell: (one) => <Link href={`/cotizaciones/${one.id}`}>{one.folio ?? 'Borrador'}</Link> },
                { key: 'name', header: 'Concepto', cell: (one) => one.project_name },
                { key: 'day', header: 'Emitida', cell: (one) => (one.issued_on ? formatDay(one.issued_on) : 'Sin enviar') },
                { key: 'total', header: 'Total con IVA', numeric: true, cell: (one) => money(one.total_cents) },
                { key: 'status', header: 'Estado', cell: (one) => <QuoteBadge status={one.status} /> },
              ]}
            />
            {quotes.length === latest && <p className="cc-note">Aparecen las 20 más recientes.</p>}
          </section>
          <section className="cc-section" aria-labelledby="payments">
            <h2 id="payments">Pagos</h2>
            <DataTable
              caption="Pagos del cliente" rows={payments.map((one, place) => ({ ...one, place }))} rowKey={(one) => String(one.place)} empty={<p className="cc-note">Aún no hay pagos.</p>}
              columns={[
                { key: 'day', header: 'Fecha', cell: (one) => formatDay(one.occurred_on) },
                { key: 'what', header: 'Concepto', cell: (one) => one.description },
                { key: 'total', header: 'Importe con IVA', numeric: true, cell: (one) => money(one.total_cents) },
              ]}
            />
            {payments.length === latest && <p className="cc-note">Aparecen los 20 más recientes.</p>}
          </section>
        </div>
        {children}
      </div>
    </>
  );
}
