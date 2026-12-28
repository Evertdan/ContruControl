'use client';
import { useState } from 'react';
import { useUpload } from '@/components/files/use-upload';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SignaturePad } from '@/components/ui/signature-pad';
import { useSend } from '@/components/use-send';
import { paymentMethods } from '@/core/finance/domain/expense';
import { money } from '../../payroll';
import type { Receipt } from './receipt-detail';

/** The worker signs on the phone of who pays, and the money goes out. If only the signature arrives, the pay is what is left. */
export function SignAndPay({ receipt: { id, name, net_cents, signed_at }, onChange }: { receipt: Receipt; onChange: () => void }) {
  const { isUploading, uploadProblem, upload } = useUpload();
  const { busy, problem, send } = useSend();
  const [method, setMethod] = useState<'cash' | 'transfer'>('cash');
  /** Each drawing is another file; the same one keeps its id between tries. */
  const [drawn, setDrawn] = useState<{ id: string; image: File }>();
  const [sheet, setSheet] = useState(0); // another number is a clean one
  const [isMissing, setIsMissing] = useState(false);
  const isBusy = busy || isUploading;
  async function pay() {
    if (!signed_at) {
      if (!drawn) return setIsMissing(true);
      if (!(await upload(drawn.id, drawn.image)) || !(await send('POST', `/api/payroll-items/${id}/sign`, { signature_file_id: drawn.id }))) return;
    }
    await send('POST', `/api/payroll-items/${id}/pay`, { payment_method: method });
    // Also when it fails: the signature may already be there.
    onChange();
  }
  const failure = uploadProblem ?? problem?.fields.signature_file_id ?? problem?.message;
  return (
    <section className="cc-card cc-form" aria-labelledby="sign">
      <h2 id="sign">{signed_at ? 'Registrar pago' : 'Firma del trabajador'}</h2>
      {failure && <Alert tone="error">{failure}</Alert>}
      {!signed_at && (
        <>
          <p>{name}, firma para confirmar que recibes {money(net_cents)}.</p>
          <SignaturePad key={sheet} label="Área de firma" hint="Firma con el dedo." disabled={isBusy} onDraw={(image) => { setDrawn({ id: crypto.randomUUID(), image }); setIsMissing(false); }} />
          {isMissing && <p className="cc-field__error" role="alert">Falta la firma de {name}.</p>}
          <Button variant="tertiary" disabled={!drawn || isBusy} onClick={() => { setDrawn(undefined); setSheet(sheet + 1); }}>Limpiar</Button>
        </>
      )}
      {net_cents > 0 && (
        <fieldset className="cc-choices">
          <legend>Forma de pago</legend>
          <div className="cc-options">{(['cash', 'transfer'] as const).map((one) => <label key={one} className="cc-choice"><input type="radio" name="payment_method" checked={method === one} disabled={isBusy} onChange={() => setMethod(one)} />{paymentMethods[one]}</label>)}</div>
        </fieldset>
      )}
      <Button busy={isBusy} onClick={() => void pay()}>{signed_at ? `Registrar pago de ${money(net_cents)}` : 'Pagar y guardar firma'}</Button>
    </section>
  );
}
