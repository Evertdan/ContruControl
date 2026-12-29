'use client';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { placeOf } from '@/components/navigation/places';
import { Screen } from '@/components/navigation/screen';
import { TextField } from '@/components/ui/field';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useSettled } from '@/components/use-list';
import { useLoad } from '@/components/use-load';
import { formatPhone } from '@/core/shared/contact';
import { type QuoteStatus, StatusBadge as QuoteBadge } from '../cotizaciones/quote-status';
import { type EstimateStatus, statuses } from '../estimaciones/estimate';
import { money } from '../finanzas/movement-status';
import { OrderBadge, type OrderStatus } from '../pedidos/order-status';
import { type ProjectStatus, StatusBadge as ProjectBadge } from '../proyectos/project-status';
import { Badge } from '@/components/ui/badge';

type Group<Row> = { data: (Row & { id: string })[]; has_more: boolean };
type Found = {
  projects: Group<{ name: string; client_name: string; status: ProjectStatus }>; clients: Group<{ name: string; phone: string }>; suppliers: Group<{ name: string; phone: string | null; city: string | null }>;
  quotes: Group<{ folio: string | null; project_name: string; status: QuoteStatus; total_cents: number }>; estimates: Group<{ folio: string | null; project_name: string; status: EstimateStatus; is_overdue: boolean; total_cents?: number }>;
  orders: Group<{ folio: string | null; supplier: string; place_name: string; status: OrderStatus; total_cents: number }>;
};
type Line = { type: string; id: string; name: string; detail: string; badge?: ReactNode; cents?: number | undefined };
type Section = { title: string; lines: Line[]; isMore: boolean };
const isAny = (...groups: { has_more: boolean }[]) => groups.some(({ has_more }) => has_more);

/** The documents go together: a folio does not say which of them it is. */
const sectionsOf = ({ projects, clients, suppliers, quotes, estimates, orders }: Found): Section[] => [
  { title: 'Obras', isMore: isAny(projects), lines: projects.data.map(({ id, name, client_name, status }) => ({ type: 'project', id, name, detail: client_name, badge: <ProjectBadge status={status} /> })) },
  { title: 'Clientes', isMore: isAny(clients), lines: clients.data.map(({ id, name, phone }) => ({ type: 'client', id, name, detail: formatPhone(phone) })) },
  {
    title: 'Documentos', isMore: isAny(quotes, estimates, orders), lines: [
      ...quotes.data.map(({ id, folio, project_name, status, total_cents }) => ({ type: 'quote', id, name: folio ?? 'Cotización sin folio', detail: `Cotización · ${project_name}`, badge: <QuoteBadge status={status} />, cents: total_cents })),
      ...estimates.data.map(({ id, folio, project_name, status, total_cents }) => ({ type: 'estimate', id, name: folio ?? 'Estimación sin folio', detail: `Estimación · ${project_name}`, badge: <Badge tone={statuses[status].tone} icon={statuses[status].icon}>{statuses[status].label}</Badge>, cents: total_cents })),
      ...orders.data.map(({ id, folio, supplier, place_name, status, total_cents }) => ({ type: 'purchase_order', id, name: folio ?? 'Pedido sin folio', detail: `Pedido · ${supplier} · ${place_name}`, badge: <OrderBadge status={status} />, cents: total_cents })),
    ],
  },
  { title: 'Proveedores', isMore: isAny(suppliers), lines: suppliers.data.map(({ id, name, phone, city }) => ({ type: 'supplier', id, name, detail: [phone && formatPhone(phone), city].filter(Boolean).join(' · ') })) },
];

export function Search() {
  const [text, setText] = useState('');
  const q = useSettled(text.trim());
  return (
    <Screen title="Buscar" back="/menu">
      <TextField label="Buscar en todo" type="search" autoComplete="off" autoFocus value={text} maxLength={100} hint="Nombre, folio o teléfono." onChange={(event) => setText(event.target.value)} />
      {q.length > 1 && <Results q={q} />}
    </Screen>
  );
}

function Results({ q }: { q: string }) {
  const { status, data, reload } = useLoad<Found>(`/api/search?${new URLSearchParams({ q })}`);
  const [only, setOnly] = useState('');
  if (status === undefined && !data) return <LoadingList label="Buscando" />;
  if (!data) return <LoadProblem status={status ?? 0} title="No pudimos buscar" onRetry={reload} />;
  const found = sectionsOf(data).filter(({ lines }) => lines.length > 0);
  if (found.length === 0) return <div role="status"><Message title="Sin resultados" detail="Revisa cómo está escrito o busca por folio." /></div>;
  // What was chosen may not be among what another search finds.
  const chosen = found.some(({ title }) => title === only) ? only : '';
  // With more left in a group, what came is not how many there are.
  const total = found.some(({ isMore }) => isMore) ? undefined : found.reduce((sum, { lines }) => sum + lines.length, 0);
  return (
    <>
      <div className="cc-only-desktop">
        <h2>Resultados de “{q}”</h2>
        {total !== undefined && <p className="cc-note">{total === 1 ? '1 resultado' : `${total} resultados`}</p>}
      </div>
      <div className="cc-pills" role="group" aria-label="Tipo">
        {['', ...found.map(({ title }) => title)].map((title) => <button key={title} type="button" className="cc-pill" aria-pressed={title === chosen} onClick={() => setOnly(title)}>{title || 'Todo'}</button>)}
      </div>
      {found.filter(({ title }) => !chosen || title === chosen).map(({ title, lines, isMore }) => (
        <section key={title} className="cc-section" aria-label={title}>
          <h2>{title}</h2>
          <ul className="cc-links">
            {lines.map(({ type, id, name, detail, badge, cents }) => (
              <li key={id}>
                <Link href={placeOf(type, id)!}>
                  <span><strong>{name}</strong><span className="cc-note cc-block">{detail}</span>{badge}</span>
                  {cents !== undefined && <strong className="cc-amount">{money(cents)}</strong>}
                </Link>
              </li>
            ))}
          </ul>
          {isMore && <p className="cc-note">Hay más. Escribe algo más preciso para encontrarlo.</p>}
        </section>
      ))}
    </>
  );
}
