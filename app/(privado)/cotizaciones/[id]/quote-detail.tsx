'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useLoad } from '@/components/use-load';
import type { SavedQuote } from '@/core/quotes/domain/draft';
import { formatDay } from '@/core/shared/dates';
import { formatMxn, mul } from '@/core/shared/money';
import { toPercent } from '@/core/shared/percent';
import { permissions } from '@/core/shared/permissions';
import { type QuoteStatus, StatusBadge } from '../quote-status';
import { Duplicate } from './duplicate';

type Quote = SavedQuote & { status: QuoteStatus; folio: string | null; expires_on: string | null; tax_rate: string; margin_bp: number | null } & Record<'cost_cents' | 'profit_cents' | 'rounding_cents' | 'subtotal_cents' | 'tax_cents' | 'total_cents', number>;
const money = (cents: number) => formatMxn(BigInt(cents));

export function QuoteDetail({ id }: { id: string }) {
  const { organization } = useMember();
  const { status, data: quote, reload } = useLoad<Quote>(`/api/quotes/${id}`);
  const client = useLoad<{ id: string; name: string }>(quote?.client_id ? `/api/clients/${quote.client_id}` : '/api/me');
  const clientName = quote?.client_id ? client.data?.name : 'Sin cliente';
  const [isCopying, setIsCopying] = useState(false);
  const canCreate = Boolean(permissions['quote.create'][organization.role]);
  return (
    <Screen title={quote ? (quote.folio ?? 'Borrador') : 'Cotización'} subtitle={quote && [clientName, quote.project_name].filter(Boolean).join(' · ')} back="/cotizaciones" needs="quote.read">
      {status === undefined && <LoadingList label="Cargando la cotización" />}
      {status === 404 && <Message title="No encontramos esta cotización" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !quote && <LoadProblem status={status} title="No pudimos cargar la cotización" onRetry={reload} />}
      {quote && (
        <>
          <section className="cc-card cc-hero" aria-label="Total con IVA">
            <h2>{quote.project_name}</h2>
            <p>Total con IVA</p>
            <p><strong className="cc-amount">{money(quote.total_cents)}</strong></p>
            {quote.expires_on && <p className="cc-note">Válida hasta el {formatDay(quote.expires_on)}</p>}
            <StatusBadge status={quote.status} />
          </section>
          <div className="cc-company">
            <section className="cc-card" aria-labelledby="only-you">
              <h2 id="only-you">Tu cliente no ve esto</h2>
              <dl className="cc-totals">
                <dt>Costo</dt><dd>{money(quote.cost_cents)}</dd>
                <dt>Utilidad, {toPercent(quote.markup_rate)} % sobre costo</dt><dd>{money(quote.profit_cents)}</dd>
                <dt>Margen sobre venta</dt><dd>{quote.margin_bp === null ? '—' : `${quote.margin_bp / 100} %`}</dd>
                {quote.rounding_cents !== 0 && <><dt>Ajuste por redondeo</dt><dd>{money(quote.rounding_cents)}</dd></>}
                <dt>Subtotal</dt><dd>{money(quote.subtotal_cents)}</dd>
                <dt>IVA {toPercent(quote.tax_rate)} %</dt><dd>{money(quote.tax_cents)}</dd>
              </dl>
            </section>
            <section className="cc-card cc-company__main">
              <DataTable
                caption="Conceptos" rows={quote.items} rowKey={(one) => one.id} empty={<Message title="Aún no tiene conceptos" />}
                columns={[
                  { key: 'name', header: 'Concepto', cell: (one) => <strong>{one.name}</strong> },
                  { key: 'quantity', header: 'Cantidad', numeric: true, cell: (one) => `${one.quantity} ${one.unit}` },
                  { key: 'cost', header: 'Costo', numeric: true, cell: (one) => formatMxn(mul(BigInt(one.unit_cost_cents), one.quantity)) },
                  { key: 'price', header: 'Precio al cliente', numeric: true, cell: (one) => money(one.total_cents) },
                ]}
              />
            </section>
          </div>
          <div className="cc-row">
            {canCreate && (quote.status === 'draft' || quote.status === 'sent') && <Link className="cc-btn cc-btn--primary" href={`/cotizaciones/${id}/enviar`}>{quote.status === 'draft' ? 'Enviar al cliente' : 'Volver a enviar'}</Link>}
            <Link className="cc-btn cc-btn--secondary" href={`/cotizaciones/${id}/cliente`}>Ver como cliente</Link>
            {canCreate && quote.status === 'draft' && <Link className="cc-btn cc-btn--secondary" href={`/cotizaciones/${id}/editar`}>Editar borrador</Link>}
            {canCreate && <Button variant="secondary" onClick={() => setIsCopying(true)}>Duplicar</Button>}
          </div>
          {isCopying && <Duplicate id={id} client={quote.client_id && client.data ? client.data : undefined} onClose={() => setIsCopying(false)} />}
        </>
      )}
    </Screen>
  );
}
