'use client';
import { TextAreaField, TextField } from '@/components/ui/field';
import { type Draft, hasShare, priceOf } from '@/core/quotes/domain/draft';
import { formatMxn, marginBp } from '@/core/shared/money';
import { numberText } from '@/core/shared/number';
import { taxLabel } from '@/core/shared/tax-kind';

const terms = ['50 % de anticipo y 50 % al finalizar', 'Quincenal', 'Por avance'];
type Props = { draft: Draft; taxRate: string; errors: Record<string, string>; onChange: (change: Partial<Draft>) => void };

/** The price for the client. It is a preview: the server calculates it again when it is saved. */
export function ProfitStep({ draft, taxRate, errors, onChange }: Props) {
  const price = priceOf(draft, taxRate);
  const isExempt = draft.tax_kind === 'exempt';
  const markup = Number(numberText(draft.markup));
  return (
    <>
      <section className="cc-form" aria-label="Solo tú ves esto">
        <h2>Tu utilidad</h2>
        <TextField label="Utilidad sobre costo %" inputMode="decimal" autoComplete="off" hint="Solo tú ves esto. El cliente recibe el precio ya calculado." value={draft.markup} error={errors.markup_rate} onChange={(event) => onChange({ markup: event.target.value })} />
        <input className="cc-range" type="range" min="0" max="60" step="1" aria-label="Ajustar la utilidad" value={Number.isFinite(markup) ? Math.min(60, markup) : 0} onChange={(event) => onChange({ markup: event.target.value })} />
        {price && (
          <dl className="cc-totals">
            <dt>Costo</dt><dd>{formatMxn(price.cost)}</dd>
            {isExempt && <><dt>Incluye IVA de los materiales</dt><dd>{formatMxn(price.materialTax)}</dd></>}
            <dt>Utilidad</dt><dd>{formatMxn(price.profit)}</dd>
            <dt>Margen sobre venta</dt><dd>{price.subtotal > 0n ? `${Number(marginBp(price.subtotal, price.cost)) / 100} %` : '—'}</dd>
          </dl>
        )}
      </section>
      <section className="cc-form cc-quoter__price" aria-label="Precio para el cliente">
        <h2>Precio para el cliente</h2>
        {price ? (
          <dl className="cc-totals" aria-live="polite">
            <dt>Subtotal</dt><dd>{formatMxn(price.subtotal)}</dd>
            <dt>{taxLabel({ ...draft, tax_rate: taxRate })}</dt><dd>{formatMxn(price.tax)}</dd>
            <dt><strong>Total</strong></dt><dd><strong>{formatMxn(price.total)}</strong></dd>
          </dl>
        ) : <p className="cc-note">Escribe tu utilidad y revisa las cantidades para ver el precio.{isExempt && !hasShare(draft.material_share) && ' Revisa la parte del costo que es material, de 0 a 100: está en los datos de la obra.'}</p>}
      </section>
      <section className="cc-form" aria-label="Condiciones">
        <h2>Condiciones</h2>
        <TextField label="Forma de pago" maxLength={500} list="payment-terms" placeholder="Por acordar" value={draft.payment_terms} error={errors.payment_terms} onChange={(event) => onChange({ payment_terms: event.target.value })} />
        <datalist id="payment-terms">{terms.map((one) => <option key={one} value={one} />)}</datalist>
        <TextField label="Anticipo %" inputMode="decimal" autoComplete="off" hint="Deja en blanco si no pides anticipo." value={draft.advance} error={errors.advance_rate} onChange={(event) => onChange({ advance: event.target.value })} />
        <TextField label="Vigencia en días" inputMode="numeric" autoComplete="off" value={draft.validity_days} error={errors.validity_days} onChange={(event) => onChange({ validity_days: event.target.value })} />
        <TextAreaField label="Notas para el cliente (opcional)" rows={3} maxLength={2000} value={draft.notes} error={errors.notes} onChange={(event) => onChange({ notes: event.target.value })} />
      </section>
    </>
  );
}
