'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList, useSettled } from '@/components/use-list';
import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import { type QuoteStatus, StatusBadge } from './quote-status';

type Listed = { id: string; folio: string | null; client_name: string | null; project_name: string; status: QuoteStatus; issued_on: string | null; total_cents: number };
type Totals = Record<'waiting' | 'accepted_this_month' | 'draft', { count: number; total_cents: number }>;

const filters = [['', 'Todas'], ['draft', 'Borrador'], ['sent', 'Enviadas'], ['accepted', 'Aceptadas'], ['rejected', 'Rechazadas'], ['expired', 'Vencidas'], ['cancelled', 'Canceladas']] as const;
const groups = [['waiting', 'Esperan respuesta'], ['accepted_this_month', 'Aceptado este mes'], ['draft', 'En borrador']] as const;
const money = (cents: number) => formatMxn(BigInt(cents));
const folio = (one: Listed) => one.folio ?? 'Sin folio';
const client = (one: Listed) => one.client_name ?? 'Sin cliente';

export function Quotes() {
  const { organization } = useMember();
  const [search, setSearch] = useState('');
  const q = useSettled(search.trim());
  const [state, setState] = useState('');
  const { status, rows, totals, reload, next } = useList<Listed, Totals>('/api/quotes', { q, status: state });
  const canCreate = Boolean(permissions['quote.create'][organization.role]);
  const add = canCreate && <Link className="cc-btn cc-btn--primary" href="/cotizaciones/nueva"><Icon name="add" />Nueva cotización</Link>;
  const catalog = <Link className="cc-btn cc-btn--secondary" href="/cotizaciones/catalogo"><Icon name="file" />Catálogo de conceptos</Link>;
  return (
    <Screen title="Cotizaciones" needs="quote.read" action={<>{catalog}{add}</>}>
      {totals && (
        <dl className="cc-figures">
          {groups.map(([key, label]) => (
            <div key={key} className={`cc-card ${key === 'waiting' ? 'cc-figures__main' : 'cc-only-desktop'}`}><dt>{label}</dt><dd><strong>{money(totals[key].total_cents)}</strong><span className="cc-note cc-block">{totals[key].count === 1 ? '1 cotización' : `${totals[key].count} cotizaciones`}</span></dd></div>
          ))}
        </dl>
      )}
      <TextField label="Buscar por folio, cliente u obra" type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
      <div className="cc-pills" role="group" aria-label="Estado">
        {filters.map(([value, label]) => <button key={value} type="button" className="cc-pill" aria-pressed={value === state} onClick={() => setState(value)}>{label}</button>)}
      </div>
      {status === undefined && <LoadingList label="Cargando tus cotizaciones" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar tus cotizaciones" onRetry={reload} />}
      {rows?.length === 0 && (q || state ? <Message title="Ninguna cotización coincide" detail="Prueba con otra búsqueda o elige otro estado." /> : <Message title="Aún no tienes cotizaciones" detail="Crea la primera: puedes partir de una plantilla." />)}
      {rows && rows.length > 0 && (
        <>
          <ul className="cc-links cc-only-phone" aria-label="Cotizaciones">
            {rows.map((one) => (
              <li key={one.id}>
                <Link href={`/cotizaciones/${one.id}`}>
                  <span><strong>{folio(one)}</strong><span className="cc-note cc-block">{client(one)} · {one.project_name}</span><StatusBadge status={one.status} /></span>
                  <strong>{money(one.total_cents)}</strong>
                  <Icon name="chevron" />
                </Link>
              </li>
            ))}
          </ul>
          <section className="cc-card cc-only-desktop">
            <DataTable
              caption="Lista" rows={rows} rowKey={(one) => one.id} empty={null}
              columns={[
                { key: 'folio', header: 'Folio', cell: (one) => <Link href={`/cotizaciones/${one.id}`}>{folio(one)}</Link> },
                { key: 'client', header: 'Cliente', cell: client },
                { key: 'work', header: 'Obra', cell: (one) => one.project_name },
                { key: 'issued', header: 'Emitida', cell: (one) => (one.issued_on ? formatDay(one.issued_on) : 'Sin enviar') },
                { key: 'total', header: 'Total con IVA', numeric: true, cell: (one) => money(one.total_cents) },
                { key: 'status', header: 'Estado', cell: (one) => <StatusBadge status={one.status} /> },
              ]}
            />
          </section>
          <LoadMore {...next} />
        </>
      )}
      <div className="cc-only-phone">{add}{catalog}</div>
    </Screen>
  );
}
