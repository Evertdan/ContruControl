'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useClosing } from '@/components/navigation/closing';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useSend } from '@/components/use-send';

/** Leads to the closing, or takes it back while there is time. */
export function ClosingStatus() {
  const { closesAt, tell } = useClosing();
  const { busy, problem, send } = useSend();
  const [isKept, setIsKept] = useState(false);
  async function keep() {
    if (!(await send('POST', '/api/account/close/cancel'))) return;
    setIsKept(true);
    tell(null);
  }
  return (
    <section className="cc-card cc-section" aria-labelledby="closing">
      <h2 id="closing">Cerrar la cuenta</h2>
      {isKept && !closesAt && <Alert tone="success">Cancelaste el cierre. La cuenta y sus datos siguen igual.</Alert>}
      {problem && <Alert tone="error">{problem.message}</Alert>}
      {closesAt ? (
        <>
          <p>Mientras tanto todo sigue funcionando. Si cambiaste de opinión, cancela el cierre y no se borra nada.</p>
          <Button busy={busy} onClick={() => void keep()}>Cancelar el cierre</Button>
        </>
      ) : (
        <>
          <p>Se borra todo lo que capturó la empresa. Tienes 30 días para arrepentirte.</p>
          <Link className="cc-btn cc-btn--secondary" href="/ajustes/cuenta/cerrar">Cerrar la cuenta</Link>
        </>
      )}
    </section>
  );
}
