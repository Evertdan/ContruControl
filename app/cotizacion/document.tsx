import { Alert } from '@/components/ui/alert';
import { DataTable } from '@/components/ui/table';
import type { PublicQuote } from '@/core/quotes/domain/public-quote';
import { formatPhone } from '@/core/shared/contact';
import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import { toPercent } from '@/core/shared/percent';
import { taxLabel } from '@/core/shared/tax-kind';

type Item = PublicQuote['items'][number];
const money = (cents: number) => formatMxn(BigInt(cents));
const columns = [
  { key: 'name', header: 'Concepto', cell: (item: Item) => <strong>{item.name}</strong> },
  { key: 'unit', header: 'Unidad', cell: (item: Item) => item.unit },
  { key: 'quantity', header: 'Cantidad', numeric: true, cell: (item: Item) => item.quantity },
  { key: 'price', header: 'Precio unitario', numeric: true, cell: (item: Item) => money(item.unit_price_cents) },
  { key: 'total', header: 'Importe', numeric: true, cell: (item: Item) => money(item.total_cents) },
];

/** A draft has no folio nor dates until it is shared. */
export type ShownQuote = Omit<PublicQuote, 'folio' | 'issued_on' | 'expires_on' | 'status'> & Partial<Pick<PublicQuote, 'status'>> & Record<'folio' | 'issued_on' | 'expires_on', string | null>;

/** The quote as the client reads it, in the link and in the preview of whoever makes it. */
export function QuoteDocument({ quote, isPreview = false }: { quote: ShownQuote; /** The screen around it already has the title. */ isPreview?: boolean }) {
  const { company } = quote;
  return (
    <>
      {quote.status === 'accepted' && <Alert tone="success">Aceptaste esta cotización. {company.name} te contactará para iniciar.</Alert>}
      {quote.status === 'rejected' && <Alert tone="info">{company.name} ya recibió tu respuesta.</Alert>}
      <article className="cc-quote">
        <header>
          {/* eslint-disable-next-line @next/next/no-img-element -- its address ends in 5 minutes, so nothing can keep it */}
          {company.logo_url && <img src={company.logo_url} alt="" className="cc-quote__logo" />}
          <div>
            <p className="cc-quote__company">{company.name}</p>
            {company.phone && <p><a href={`tel:${company.phone}`}>{formatPhone(company.phone)}</a></p>}
          </div>
          <div>
            <p><strong>{quote.folio ?? 'Borrador'}</strong></p>
            {quote.issued_on && <p>Emitida el {formatDay(quote.issued_on)}</p>}
            {quote.expires_on && <p>Válida hasta el {formatDay(quote.expires_on)}</p>}
          </div>
        </header>
        <div className="cc-quote__title">{isPreview ? <h2>{quote.project_name}</h2> : <h1>{quote.project_name}</h1>}<p>Preparada para {quote.client_name}</p></div>
        <DataTable caption="Conceptos" columns={columns} rows={quote.items} rowKey={(item) => `${quote.items.indexOf(item)}`} empty={null} />
        <dl>
          {quote.rounding_cents !== 0 && <><dt>Ajuste por redondeo</dt><dd>{money(quote.rounding_cents)}</dd></>}
          <dt>Subtotal</dt><dd>{money(quote.subtotal_cents)}</dd>
          <dt>{taxLabel(quote)}</dt><dd>{money(quote.tax_cents)}</dd>
          <dt>Total</dt><dd>{money(quote.total_cents)}</dd>
        </dl>
        <footer>
          <p><strong>Forma de pago:</strong> {(quote.payment_terms ?? 'Por acordar').replace(/\.+$/, '')}. Importes en MXN.</p>
          {Number(quote.advance_rate) > 0 && <p><strong>Anticipo:</strong> {toPercent(quote.advance_rate)} % del total, al iniciar la obra.</p>}
          {quote.notes && <p className="cc-quote__notes"><strong>Notas:</strong> {quote.notes}</p>}
        </footer>
      </article>
    </>
  );
}
