'use client';
import { useCallback, useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, StatePanel } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import type { PublicQuote } from '@/core/quotes/domain/public-quote';
import { formatPhone } from '@/core/shared/contact';
import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';

type Result = PublicQuote | { problem: 'gone' | 'busy' | 'offline' | 'error' };
type Item = PublicQuote['items'][number];
const money = (cents: number) => formatMxn(BigInt(cents));
const columns = [
  { key: 'name', header: 'Concepto', cell: (item: Item) => <strong>{item.name}</strong> },
  { key: 'unit', header: 'Unidad', cell: (item: Item) => item.unit },
  { key: 'quantity', header: 'Cantidad', numeric: true, cell: (item: Item) => item.quantity },
  { key: 'price', header: 'Precio unitario', numeric: true, cell: (item: Item) => money(item.unit_price_cents) },
  { key: 'total', header: 'Importe', numeric: true, cell: (item: Item) => money(item.total_cents) },
];
const problems = {
  gone: { icon: 'file', title: 'Este enlace ya no funciona', detail: 'Venció o la empresa lo cambió. Pide uno nuevo a quien te lo envió.' },
  busy: { icon: 'clock', title: 'Espera unos minutos', detail: 'Hubo muchos intentos desde tu conexión.' },
  offline: { icon: 'cloud', title: 'Sin conexión', detail: 'Conéctate a internet para ver la cotización.' },
  error: { icon: 'warning', title: 'No pudimos mostrar la cotización', detail: 'Intenta de nuevo en unos minutos.' },
} as const;

async function load(token: string): Promise<Result> {
  try {
    const answer = await fetch(`/api/public/quotes/${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(15_000) });
    if (answer.ok) return await answer.json();
    return { problem: answer.status === 404 ? 'gone' : answer.status === 429 ? 'busy' : 'error' };
  } catch {
    return { problem: navigator.onLine ? 'error' : 'offline' };
  }
}

export function QuoteView({ token }: { token: string }) {
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(true);
  const show = useCallback((next: Result) => { setResult(next); setBusy(false); }, []);
  useEffect(() => void load(token).then(show), [token, show]);

  if (!result) return <><h1>Cotización</h1><LoadingList label="Abriendo la cotización" /></>;
  if ('problem' in result) {
    const { icon, title, detail } = problems[result.problem];
    return (
      <>
        <h1>Cotización</h1>
        <StatePanel icon={icon} tone={result.problem === 'error' ? 'error' : 'primary'} title={title} detail={detail}>
          {result.problem !== 'gone' && <Button busy={busy} onClick={() => { setBusy(true); void load(token).then(show); }}>Intentar de nuevo</Button>}
        </StatePanel>
      </>
    );
  }
  return <QuoteDocument quote={result} />;
}

function QuoteDocument({ quote }: { quote: PublicQuote }) {
  const { company } = quote;
  return (
    <>
      {quote.status === 'accepted' && <Alert tone="success">Aceptaste esta cotización. {company.name} te contactará para iniciar.</Alert>}
      {quote.status === 'rejected' && <Alert tone="info">{company.name} ya recibió tu respuesta.</Alert>}
      <article className="cc-quote">
        <header>
          <div>
            <p className="cc-quote__company">{company.name}</p>
            {company.phone && <p><a href={`tel:${company.phone}`}>{formatPhone(company.phone)}</a></p>}
          </div>
          <div>
            <p><strong>{quote.folio}</strong></p>
            <p>Emitida el {formatDay(quote.issued_on)}</p>
            <p>Válida hasta el {formatDay(quote.expires_on)}</p>
          </div>
        </header>
        <div className="cc-quote__title"><h1>{quote.project_name}</h1><p>Preparada para {quote.client_name}</p></div>
        <DataTable caption="Conceptos" columns={columns} rows={quote.items} rowKey={(item) => `${quote.items.indexOf(item)}`} empty={null} />
        <dl>
          {quote.rounding_cents !== 0 && <><dt>Ajuste por redondeo</dt><dd>{money(quote.rounding_cents)}</dd></>}
          <dt>Subtotal</dt><dd>{money(quote.subtotal_cents)}</dd>
          <dt>IVA {Number((Number(quote.tax_rate) * 100).toFixed(4))} %</dt><dd>{money(quote.tax_cents)}</dd>
          <dt>Total</dt><dd>{money(quote.total_cents)}</dd>
        </dl>
        <footer>
          <p><strong>Forma de pago:</strong> {quote.payment_terms ?? 'Por acordar'}. Importes en MXN.</p>
          {quote.notes && <p className="cc-quote__notes"><strong>Notas:</strong> {quote.notes}</p>}
        </footer>
      </article>
      {/* eslint-disable-next-line @next/next/no-img-element -- a fixed vector needs no optimization */}
      <p className="cc-quote__made">Hecho con <img src="/brand/logo-horizontal.svg" alt="ContruControl" width={109} height={28} /></p>
    </>
  );
}
