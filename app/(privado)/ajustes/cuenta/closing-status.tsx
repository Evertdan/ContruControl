'use client';
import Link from 'next/link';
import { useState } from 'react';
import { type Closing, hasStarted, useClosing } from '@/components/navigation/closing';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useSend } from '@/components/use-send';
import { usePlanInClosing } from './plan-in-closing';

/** Leads to the closing, or takes it back while there is time. */
export function ClosingStatus() {
  const { closing, status, reload, tell } = useClosing();
  const { busy, problem, send } = useSend();
  const [isKept, setIsKept] = useState(false);
  const plan = usePlanInClosing();
  if (!closing) return status === undefined ? <LoadingList label="Cargando el cierre" /> : <LoadProblem status={status} title="No pudimos cargar el cierre" onRetry={reload} />;
  async function keep() {
    const answer = await send<Closing>('POST', '/api/account/close/cancel');
    if (!answer) return;
    plan.reload();
    setIsKept(true);
    tell(answer);
  }
  const { closes_at, can_cancel, must_ask_again, is_erasing, has_started } = closing;
  return (
    <section className="cc-card cc-section" aria-labelledby="closing">
      <h2 id="closing">Cerrar la cuenta</h2>
      {isKept && !closes_at && <Alert tone="success" action={plan.kept && <Link href="/ajustes/plan">Ver mi plan</Link>}>{plan.kept ? `Cancelaste el cierre y conservas tus datos. ${plan.kept}` : 'Cancelaste el cierre. La cuenta y sus datos siguen igual.'}</Alert>}
      {problem && <Alert tone="error">{problem.message}</Alert>}
      {closes_at && !can_cancel && <p>{has_started ? hasStarted : 'Ya no se puede cancelar el cierre.'}</p>}
      {closes_at && can_cancel && (
        <>
          <p>{plan.isLoading ? '' : `${plan.after ?? 'Mientras tanto todo sigue funcionando.'} `}Si cambiaste de opinión, cancela el cierre y no se borra nada.</p>
          <Button busy={busy} onClick={() => void keep()}>Cancelar el cierre</Button>
        </>
      )}
      {!closes_at && <p>{is_erasing ? 'Se borra todo lo que capturó la empresa. Tienes 30 días para arrepentirte.' : 'La cuenta queda en proceso de cierre. Por ahora no se borra nada y puedes cancelarlo cuando quieras.'}</p>}
      {(!closes_at || must_ask_again) && <Link className="cc-btn cc-btn--secondary" href="/ajustes/cuenta/cerrar">{closes_at ? 'Pedir el cierre de nuevo' : 'Cerrar la cuenta'}</Link>}
    </section>
  );
}
