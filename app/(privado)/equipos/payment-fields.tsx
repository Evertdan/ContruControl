import { SelectField } from '@/components/ui/field';
import { type PaymentMethod, paymentMethods } from '@/core/finance/domain/expense';

/** How something of a machine was paid. The form reads `payment_method` and `has_invoice`. */
export function PaymentFields({ error }: { error?: string | undefined }) {
  return (
    <>
      <SelectField label="Forma de pago" name="payment_method" defaultValue="cash" error={error}>
        {(Object.keys(paymentMethods) as PaymentMethod[]).map((one) => <option key={one} value={one}>{paymentMethods[one]}</option>)}
      </SelectField>
      <label className="cc-check"><input type="checkbox" name="has_invoice" />Tengo factura</label>
    </>
  );
}
